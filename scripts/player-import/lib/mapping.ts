/**
 * The mapping file (RAPP-1068): which column of the club's list is her first
 * name, her last name, her email, her entity, her season count, or her answer
 * to one question of her record. Every column of the file is named in it, the
 * ones not loaded as "ignore", so a column nobody looked at never slips by.
 *
 * A question is named by its stable key (`clothing_size`, `date_of_birth`) or,
 * for a question the club created, by its id (shown in the dry run's list of
 * questions). `values` turns the club's own words into a choice
 * ({"Talla M": "M"}); `separator` splits a cell holding several choices or list
 * items; `dateOrder` reads a date written with slashes.
 */

import { isSupportedLanguage, SUPPORTED_LANGUAGES } from '@ramassa/shared/i18n/languages';
import {
  type CustomQuestionType,
  type ProfileField,
  type ProfileLayout,
} from '@ramassa/shared/intake-builder';
import { withoutInvisibleCharacters } from './emails';

export const IDENTITY_TARGETS = ['first_name', 'last_name', 'email'] as const;
export const INVITATION_TARGETS = ['reference_entity', 'season_number'] as const;
export type IdentityTarget = (typeof IDENTITY_TARGETS)[number];
export type InvitationTarget = (typeof INVITATION_TARGETS)[number];

export const DATE_ORDERS = ['DMY', 'MDY', 'YMD'] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];

/** Her app language, which also picks the language of her download email. */
export const LANGUAGE_TARGET = 'preferred_language';

const SIMPLE_TARGETS = [
  ...IDENTITY_TARGETS,
  ...INVITATION_TARGETS,
  LANGUAGE_TARGET,
  'ignore',
] as const;
type SimpleTarget = (typeof SIMPLE_TARGETS)[number];

export interface FieldColumn {
  readonly field: string;
  readonly values?: Readonly<Record<string, string>>;
  readonly separator?: string;
  readonly dateOrder?: DateOrder;
}

/**
 * Her app language with settings: `values` turns the club's words into the
 * app's codes ({"SPA": "es"}), `empty` is the code an empty cell (or a file
 * without the column) gets. Without `empty`, an empty cell sends no language
 * and the database keeps the organization's default.
 */
export interface LanguageColumn {
  readonly target: typeof LANGUAGE_TARGET;
  readonly values?: Readonly<Record<string, string>>;
  readonly empty?: string;
}

export type ColumnTarget = SimpleTarget | FieldColumn | LanguageColumn;

export interface MappingFile {
  readonly columns: Readonly<Record<string, ColumnTarget>>;
}

const LANGUAGE_CODES = SUPPORTED_LANGUAGES.join(', ');

/** `{"target": "preferred_language", ...}`, checked: every code is one the app has. */
function parseLanguageColumn(where: string, raw: Record<string, unknown>): LanguageColumn {
  const unknownKeys = Object.keys(raw).filter(
    (key) => !['target', 'values', 'empty'].includes(key),
  );
  if (unknownKeys.length > 0)
    throw new Error(`${where}: unknown setting ${unknownKeys.join(', ')}`);
  const { values, empty } = raw;
  if (
    values !== undefined &&
    (!isRecord(values) ||
      Object.values(values).some((code) => typeof code !== 'string' || !isSupportedLanguage(code)))
  ) {
    throw new Error(`${where}: "values" maps text to a language code (${LANGUAGE_CODES})`);
  }
  if (empty !== undefined && (typeof empty !== 'string' || !isSupportedLanguage(empty))) {
    throw new Error(`${where}: "empty" is a language code (${LANGUAGE_CODES})`);
  }
  return {
    target: LANGUAGE_TARGET,
    ...(values === undefined ? {} : { values: values as Record<string, string> }),
    ...(empty === undefined ? {} : { empty: empty as string }),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseColumn(header: string, raw: unknown): ColumnTarget {
  const where = `column "${header}"`;
  if (typeof raw === 'string') {
    if ((SIMPLE_TARGETS as readonly string[]).includes(raw)) return raw as SimpleTarget;
    throw new Error(
      `${where}: "${raw}" is no target (${SIMPLE_TARGETS.join(', ')} or {"field": ...})`,
    );
  }
  if (!isRecord(raw)) throw new Error(`${where}: a target is a word or {"field": ...}`);
  if ('target' in raw) {
    if (raw.target !== LANGUAGE_TARGET) {
      throw new Error(`${where}: {"target": ...} takes "${LANGUAGE_TARGET}" only`);
    }
    return parseLanguageColumn(where, raw);
  }
  const unknownKeys = Object.keys(raw).filter(
    (key) => !['field', 'values', 'separator', 'dateOrder'].includes(key),
  );
  if (unknownKeys.length > 0)
    throw new Error(`${where}: unknown setting ${unknownKeys.join(', ')}`);
  const { field, values, separator, dateOrder } = raw;
  if (typeof field !== 'string' || field.trim() === '')
    throw new Error(`${where}: "field" names a question`);
  if (
    values !== undefined &&
    (!isRecord(values) || Object.values(values).some((value) => typeof value !== 'string'))
  ) {
    throw new Error(`${where}: "values" maps text to text`);
  }
  if (separator !== undefined && (typeof separator !== 'string' || separator === '')) {
    throw new Error(`${where}: "separator" is one or more characters`);
  }
  if (dateOrder !== undefined && !(DATE_ORDERS as readonly unknown[]).includes(dateOrder)) {
    throw new Error(`${where}: "dateOrder" is ${DATE_ORDERS.join(', ')}`);
  }
  return {
    field: field.trim(),
    ...(values === undefined ? {} : { values: values as Record<string, string> }),
    ...(separator === undefined ? {} : { separator: separator as string }),
    ...(dateOrder === undefined ? {} : { dateOrder: dateOrder as DateOrder }),
  };
}

/** One column as the loader uses it. */
export type ResolvedColumn =
  | { readonly kind: 'identity'; readonly header: string; readonly target: IdentityTarget }
  | { readonly kind: 'invitation'; readonly header: string; readonly target: InvitationTarget }
  | {
      readonly kind: 'language';
      readonly header: string;
      readonly target: typeof LANGUAGE_TARGET;
      /** The club's words to codes, keys trimmed and lowercased. */
      readonly values: ReadonlyMap<string, string>;
      /** The code an empty cell gets; null sends none. */
      readonly emptyLanguage: string | null;
      /** True when the file has no such column: every row gets `emptyLanguage`. */
      readonly absent: boolean;
    }
  | {
      readonly kind: 'field';
      readonly header: string;
      readonly field: ProfileField;
      readonly values: ReadonlyMap<string, string>;
      readonly separator: string;
      readonly dateOrder: DateOrder;
    };

/** A problem with the file or the mapping that stops the whole load. */
export interface MappingProblem {
  readonly code:
    | 'unknown-column'
    | 'missing-column'
    | 'missing-target'
    | 'repeated-target'
    | 'unknown-field'
    | 'field-not-loadable'
    | 'needs-permission'
    | 'needs-current-season';
  /** The column name or the field as the mapping names it; never a cell value. */
  readonly subject: string;
  readonly detail: string;
}

/**
 * A mapped column the file does not have, left out of this load: an answer,
 * her entity or her season count. A new file may carry only some columns.
 */
export interface SkippedColumn {
  /** The column as the mapping names it. */
  readonly header: string;
  /** Her language column only: the code every row gets instead (its `empty`). */
  readonly everyRowGets?: string;
}

/** What the signed-in team member may do, read once before the plan. */
export interface CallerPermissions {
  readonly invite: boolean;
  readonly viewPersonal: boolean;
  readonly viewSensitive: boolean;
  /** Extra read permissions some questions need (her health: `participants.view_health`). */
  readonly extra: ReadonlySet<string>;
}

/**
 * Types the team can answer for her. A file is hers to give, so it cannot be
 * loaded (`private.field_is_hers_only`), and a rating belongs to surveys.
 */
const LOADABLE_TYPES: ReadonlySet<CustomQuestionType> = new Set<CustomQuestionType>([
  'short_text',
  'long_text',
  'yes_no_maybe',
  'single_choice',
  'multiple_choice',
  'number',
  'date',
  'yes_no',
  'phone',
  'email',
  'search_choice',
  'item_list',
  'country',
  'municipality',
]);

/**
 * App fields that have their own column target: her names are the invitation's,
 * and her entity is written to the invitation and to the field together, as
 * the dashboard does.
 */
const FIELDS_WITH_OWN_TARGET: Readonly<Record<string, string>> = {
  first_name: 'first_name',
  last_name: 'last_name',
  reference_entity: 'reference_entity',
};

const COMBINING_MARKS = /[\u0300-\u036f]/g;

/**
 * A column name as matched: without invisible characters and accents, spaces
 * collapsed and trimmed, lowercased. So "Correo electrónico", "correo
 * electronico" and "Nacionalidad " (with its trailing space) all match the
 * mapping's "Correo electronico" and "Nacionalidad".
 */
export function headerKey(header: string): string {
  return withoutInvisibleCharacters(header)
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase('ca');
}

function isLanguageTarget(target: ColumnTarget): target is typeof LANGUAGE_TARGET | LanguageColumn {
  return target === LANGUAGE_TARGET || (typeof target === 'object' && 'target' in target);
}

/** Her language column as the loader uses it; the plain word form has no table and no default. */
function languageColumn(
  header: string,
  target: typeof LANGUAGE_TARGET | LanguageColumn,
  absent: boolean,
): Extract<ResolvedColumn, { kind: 'language' }> {
  const settings: LanguageColumn = typeof target === 'string' ? { target } : target;
  return {
    kind: 'language',
    header,
    target: LANGUAGE_TARGET,
    values: new Map(
      Object.entries(settings.values ?? {}).map(([from, to]) => [
        withoutInvisibleCharacters(from).trim().toLocaleLowerCase('ca'),
        to,
      ]),
    ),
    emptyLanguage: settings.empty ?? null,
    absent,
  };
}

/** The mapping file as JSON, checked: a mistake names the column it is in. */
export function parseMappingFile(raw: unknown): MappingFile {
  if (
    !isRecord(raw) ||
    !isRecord(raw.columns) ||
    Object.keys(raw).some((key) => key !== 'columns')
  ) {
    throw new Error('the mapping file is {"columns": {"<column name>": <target>, ...}}');
  }
  // Two names that match the same column once accents, case and spaces are set aside.
  const namesByKey = new Map<string, string>();
  for (const header of Object.keys(raw.columns)) {
    const earlier = namesByKey.get(headerKey(header));
    if (earlier !== undefined) {
      throw new Error(`columns "${earlier}" and "${header}" name the same column`);
    }
    namesByKey.set(headerKey(header), header);
  }
  return {
    columns: Object.fromEntries(
      Object.entries(raw.columns).map(([header, target]) => [header, parseColumn(header, target)]),
    ),
  };
}

/** A live field of her record (no survey question), by its key or id. */
export function findField(layout: ProfileLayout, name: string): ProfileField | undefined {
  return layout.fields.find(
    (field) =>
      !field.isArchived &&
      (field.surveyFormId ?? null) === null &&
      (field.id === name || field.systemKey === name),
  );
}

/**
 * The mapping checked against the file's columns, her record's questions and
 * what the signed-in member may do. Any problem stops the load: a dry run
 * lists them all.
 */
export function resolveMapping(
  mapping: MappingFile,
  headers: readonly string[],
  layout: ProfileLayout,
  permissions: CallerPermissions,
): {
  readonly columns: readonly ResolvedColumn[];
  readonly problems: readonly MappingProblem[];
  readonly skipped: readonly SkippedColumn[];
} {
  const problems: MappingProblem[] = [];
  const columns: ResolvedColumn[] = [];
  const skipped: SkippedColumn[] = [];
  const mappedByHeader = new Map(
    Object.entries(mapping.columns).map(([header, target]) => [
      headerKey(header),
      { header, target },
    ]),
  );
  const fileHeaders = new Set(headers.map(headerKey));

  for (const header of headers) {
    if (!mappedByHeader.has(headerKey(header))) {
      problems.push({
        code: 'unknown-column',
        subject: header,
        detail:
          'the file has this column and the mapping does not name it (map it or set "ignore")',
      });
    }
  }
  // A mapped column the file lacks: her address and names stop the load; an
  // answer, her entity or her season count is left out of this load (a new
  // file may carry only some columns); an ignored column changes nothing.
  const missingRequired = new Set<string>();
  const usedTargets = new Map<string, string>();
  for (const { header, target } of mappedByHeader.values()) {
    if (fileHeaders.has(headerKey(header)) || target === 'ignore') continue;
    if (typeof target === 'string' && (IDENTITY_TARGETS as readonly string[]).includes(target)) {
      missingRequired.add(target);
      problems.push({
        code: 'missing-column',
        subject: header,
        detail: `the file has no column "${header}", and every row needs ${target}`,
      });
    } else if (isLanguageTarget(target)) {
      // Her language still follows the mapping's `empty`: the file does not say, so every row gets it.
      const column = languageColumn(header, target, true);
      if (column.emptyLanguage === null) skipped.push({ header });
      else {
        columns.push(column);
        usedTargets.set(LANGUAGE_TARGET, header);
        skipped.push({ header, everyRowGets: column.emptyLanguage });
      }
    } else {
      skipped.push({ header });
    }
  }

  const useTarget = (target: string, header: string) => {
    const earlier = usedTargets.get(target);
    if (earlier !== undefined) {
      problems.push({
        code: 'repeated-target',
        subject: header,
        detail: `"${earlier}" already loads ${target}`,
      });
      return false;
    }
    usedTargets.set(target, header);
    return true;
  };

  for (const header of headers) {
    const entry = mappedByHeader.get(headerKey(header));
    if (entry === undefined || entry.target === 'ignore') continue;
    const { target } = entry;
    if (isLanguageTarget(target)) {
      if (useTarget(LANGUAGE_TARGET, header)) columns.push(languageColumn(header, target, false));
      continue;
    }
    if (typeof target === 'string') {
      if (!useTarget(target, header)) continue;
      columns.push(
        (IDENTITY_TARGETS as readonly string[]).includes(target)
          ? { kind: 'identity', header, target: target as IdentityTarget }
          : { kind: 'invitation', header, target: target as InvitationTarget },
      );
      continue;
    }
    const field = findField(layout, target.field);
    if (field === undefined) {
      problems.push({
        code: 'unknown-field',
        subject: header,
        detail: `no live question "${target.field}" on her record`,
      });
      continue;
    }
    const ownTarget = field.systemKey == null ? undefined : FIELDS_WITH_OWN_TARGET[field.systemKey];
    if (ownTarget !== undefined) {
      problems.push({
        code: 'field-not-loadable',
        subject: header,
        detail: `map this column as "${ownTarget}"`,
      });
      continue;
    }
    if (!LOADABLE_TYPES.has(field.type)) {
      problems.push({
        code: 'field-not-loadable',
        subject: header,
        detail: `a ${field.type} question cannot be answered by the team`,
      });
      continue;
    }
    if (!useTarget(field.id, header)) continue;
    const missing = missingPermission(field, permissions);
    if (missing !== null) {
      problems.push({
        code: 'needs-permission',
        subject: header,
        detail: `answering it needs ${missing}`,
      });
      continue;
    }
    columns.push({
      kind: 'field',
      header,
      field,
      values: new Map(
        Object.entries(target.values ?? {}).map(([from, to]) => [
          from.trim().toLocaleLowerCase('ca'),
          to,
        ]),
      ),
      separator: target.separator ?? ';',
      dateOrder: target.dateOrder ?? 'DMY',
    });
  }

  for (const target of IDENTITY_TARGETS) {
    // Already reported as its missing column.
    if (!usedTargets.has(target) && !missingRequired.has(target)) {
      problems.push({ code: 'missing-target', subject: target, detail: 'no column loads it' });
    }
  }
  if (!permissions.invite) {
    problems.push({
      code: 'needs-permission',
      subject: 'invitation',
      detail: 'inviting needs participants.invite',
    });
  }
  return { columns, problems, skipped };
}

/**
 * The permission the member lacks to answer this question, as her page asks
 * it: Personal and Sensitive levels, and a question's own read permission.
 */
function missingPermission(field: ProfileField, permissions: CallerPermissions): string | null {
  if (!permissions.viewPersonal) return 'participants.view_personal';
  if (field.privacy === 'sensitive' && !permissions.viewSensitive)
    return 'participants.view_sensitive';
  const extra = field.readPermission ?? null;
  if (extra !== null && !permissions.extra.has(extra)) return extra;
  return null;
}

/** The read permissions the catalog's questions ask for on top of their level. */
export function extraPermissionsOf(layout: ProfileLayout): readonly string[] {
  return [
    ...new Set(
      layout.fields.flatMap((field) => (field.readPermission ? [field.readPermission] : [])),
    ),
  ];
}

/** The file's column the mapping loads as `target` ("email"), matched as `resolveMapping` does. */
export function fileHeaderFor(
  mapping: MappingFile,
  headers: readonly string[],
  target: IdentityTarget,
): string | undefined {
  const mappedKeys = Object.entries(mapping.columns)
    .filter(([, mapped]) => mapped === target)
    .map(([name]) => headerKey(name));
  return headers.find((header) => mappedKeys.includes(headerKey(header)));
}

/** The file's columns the mapping sets to "ignore". */
export function ignoredHeaders(mapping: MappingFile, headers: readonly string[]): string[] {
  const ignoredKeys = new Set(
    Object.entries(mapping.columns)
      .filter(([, mapped]) => mapped === 'ignore')
      .map(([name]) => headerKey(name)),
  );
  return headers.filter((header) => ignoredKeys.has(headerKey(header)));
}
