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

import {
  type CustomQuestionType,
  type ProfileField,
  type ProfileLayout,
} from '@ramassa/shared/intake-builder';

export const IDENTITY_TARGETS = ['first_name', 'last_name', 'email'] as const;
export const INVITATION_TARGETS = ['reference_entity', 'season_number'] as const;
export type IdentityTarget = (typeof IDENTITY_TARGETS)[number];
export type InvitationTarget = (typeof INVITATION_TARGETS)[number];

export const DATE_ORDERS = ['DMY', 'MDY', 'YMD'] as const;
export type DateOrder = (typeof DATE_ORDERS)[number];

const SIMPLE_TARGETS = [...IDENTITY_TARGETS, ...INVITATION_TARGETS, 'ignore'] as const;
type SimpleTarget = (typeof SIMPLE_TARGETS)[number];

export interface FieldColumn {
  readonly field: string;
  readonly values?: Readonly<Record<string, string>>;
  readonly separator?: string;
  readonly dateOrder?: DateOrder;
}

export interface MappingFile {
  readonly columns: Readonly<Record<string, SimpleTarget | FieldColumn>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseColumn(header: string, raw: unknown): SimpleTarget | FieldColumn {
  const where = `column "${header}"`;
  if (typeof raw === 'string') {
    if ((SIMPLE_TARGETS as readonly string[]).includes(raw)) return raw as SimpleTarget;
    throw new Error(
      `${where}: "${raw}" is no target (${SIMPLE_TARGETS.join(', ')} or {"field": ...})`,
    );
  }
  if (!isRecord(raw)) throw new Error(`${where}: a target is a word or {"field": ...}`);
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

function normalizedHeader(header: string): string {
  return header.trim().toLocaleLowerCase('ca');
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
): { readonly columns: readonly ResolvedColumn[]; readonly problems: readonly MappingProblem[] } {
  const problems: MappingProblem[] = [];
  const columns: ResolvedColumn[] = [];
  const mappedByHeader = new Map(
    Object.entries(mapping.columns).map(([header, target]) => [
      normalizedHeader(header),
      { header, target },
    ]),
  );
  const fileHeaders = new Set(headers.map(normalizedHeader));

  for (const header of headers) {
    if (!mappedByHeader.has(normalizedHeader(header))) {
      problems.push({
        code: 'unknown-column',
        subject: header,
        detail:
          'the file has this column and the mapping does not name it (map it or set "ignore")',
      });
    }
  }
  for (const { header } of mappedByHeader.values()) {
    if (!fileHeaders.has(normalizedHeader(header))) {
      problems.push({
        code: 'missing-column',
        subject: header,
        detail: 'the mapping names a column the file does not have',
      });
    }
  }

  const usedTargets = new Map<string, string>();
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
    const entry = mappedByHeader.get(normalizedHeader(header));
    if (entry === undefined || entry.target === 'ignore') continue;
    const { target } = entry;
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
    if (!usedTargets.has(target)) {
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
  return { columns, problems };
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
