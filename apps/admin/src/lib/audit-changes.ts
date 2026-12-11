/**
 * The `changes` of an audit row as lines a person reads (RAPP-1003).
 *
 * The Detalls cell never shows a database key or a bare id. A key becomes a
 * line only when it has a label and its value reads for a person: a profile
 * field with its label from the row, or a key of the catalog below with a
 * value of the kind the catalog expects (text, number, yes or no, a date, a
 * code with a label). Everything else (ids, unknown keys, nested objects,
 * lists) goes only to `rest`, the raw view behind "Dades completes".
 *
 * Rules, in order, for each key:
 * 1. A key that ends in `_encrypted` is dropped: ciphertext shows nowhere.
 * 2. The whole object is exactly `{ from, to }` (a role change): one diff line.
 * 3. An object with `old` and `new`: a diff line, when both values read.
 * 4. `{ changed: true }` on a labelled key: a protected line (the value was never stored).
 * 5. A value that reads: a value line.
 * 6. Anything else goes to `rest`.
 */
import { isSupportedLanguage, type LocalizedContent } from '@ramassa/shared/i18n';
import { CUSTOM_QUESTION_TYPES } from '@ramassa/shared/intake-builder';
import type { NotificationAudienceKind } from '@ramassa/shared/notifications';

/** How a value of a catalog key reads; `codes` maps each known code to its label key. */
type AuditValueFormat =
  'text' | 'number' | 'yesNo' | 'date' | { readonly codes: Readonly<Record<string, string>> };

interface AuditFieldEntry {
  /** A full translation key, namespace included. */
  readonly labelKey: string;
  readonly format: AuditValueFormat;
}

/** A value as it shows: each kind is rendered by the component in the reader's language. */
export type AuditShownValue =
  | { readonly kind: 'empty' }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'localized'; readonly text: LocalizedContent }
  | { readonly kind: 'number'; readonly value: number }
  | { readonly kind: 'yesNo'; readonly value: boolean }
  | { readonly kind: 'date'; readonly value: string }
  | { readonly kind: 'code'; readonly labelKey: string }
  // A role code of a role change, shown as stored (as the team page shows it).
  | { readonly kind: 'raw'; readonly text: string };

/** Who a line is about: a profile field by its label in the row, or a catalog key. */
export type AuditLineLabel =
  | { readonly kind: 'field'; readonly key: string }
  | { readonly kind: 'catalog'; readonly labelKey: string }
  | { readonly kind: 'none' };

type AuditChangeLine =
  | {
      readonly kind: 'diff';
      readonly key: string;
      readonly label: AuditLineLabel;
      readonly old: AuditShownValue;
      readonly new: AuditShownValue;
    }
  | { readonly kind: 'protected'; readonly key: string; readonly label: AuditLineLabel }
  | {
      readonly kind: 'value';
      readonly key: string;
      readonly label: AuditLineLabel;
      readonly value: AuditShownValue;
    };

export interface AuditChanges {
  readonly lines: readonly AuditChangeLine[];
  readonly rest: Record<string, unknown>;
}

const codesOf = (codes: readonly string[], labelKey: (code: string) => string) =>
  Object.fromEntries(codes.map((code) => [code, labelKey(code)]));

/** The labels the notification screen uses for its audiences, so the log uses its words. */
const NOTIFICATION_AUDIENCE_LABELS: Readonly<Record<NotificationAudienceKind, string>> = {
  all: 'notifications:audienceAll',
  interest: 'notifications:audienceInterest',
  signup: 'notifications:audienceSignup',
  entity: 'notifications:audienceEntity',
  custom_group: 'notifications:audienceCustomGroup',
};

/** A form's recipients: chosen players one by one, or a notification audience (RAPP-929). */
const AUDIENCE_KIND_CODES = {
  ...NOTIFICATION_AUDIENCE_LABELS,
  players: 'notifications:audiencePlayers',
};

/** A form's kind and a form block's kind share the key `kind`. */
const KIND_CODES = {
  legal: 'settings:customForms.kindOption.legal',
  other: 'settings:customForms.kindOption.other',
  survey: 'admin:auditTargetTypes.survey',
  signature: 'settings:questions.types.signature',
  text: 'settings:questions.types.text_block',
  points: 'settings:questions.types.points_block',
};

const RECIPIENTS: AuditFieldEntry = {
  labelKey: 'admin:auditFields.recipient_count',
  format: 'number',
};

/** Every key that reads for a person, with its label and how its value reads. */
const AUDIT_FIELDS: Readonly<Record<string, AuditFieldEntry>> = {
  first_name: { labelKey: 'admin:auditFields.first_name', format: 'text' },
  last_name: { labelKey: 'admin:auditFields.last_name', format: 'text' },
  preferred_language: { labelKey: 'admin:auditFields.preferred_language', format: 'text' },
  season_number: { labelKey: 'admin:auditFields.season_number', format: 'number' },
  is_active: { labelKey: 'admin:auditFields.is_active', format: 'yesNo' },
  is_test_account: { labelKey: 'admin:auditFields.is_test_account', format: 'yesNo' },
  consent: { labelKey: 'admin:auditFields.consent', format: 'text' },
  granted: { labelKey: 'admin:auditFields.granted', format: 'yesNo' },
  dataset: {
    labelKey: 'admin:auditFields.dataset',
    format: {
      codes: {
        participants: 'admin:exportParticipants',
        custom_answers: 'admin:exportCustomAnswers',
        consents: 'admin:exportConsents',
        attendance: 'admin:exportAttendance',
        attendance_list: 'admin:exportAttendanceList',
        events: 'admin:exportEvents',
      },
    },
  },
  format: { labelKey: 'admin:auditFields.format', format: 'text' },
  scope: { labelKey: 'admin:auditFields.scope', format: 'text' },
  reason: { labelKey: 'admin:auditFields.reason', format: 'text' },
  start_date: { labelKey: 'admin:auditFields.start_date', format: 'date' },
  end_date: { labelKey: 'admin:auditFields.end_date', format: 'date' },
  recipient_count: RECIPIENTS,
  // A form's recipients (`custom_form.recipients`) and the players a publish asked.
  count: RECIPIENTS,
  asked: RECIPIENTS,
  hidden: { labelKey: 'admin:auditFields.hidden', format: 'yesNo' },
  archived: { labelKey: 'settings:customForms.status.archived', format: 'yesNo' },
  created: { labelKey: 'admin:auditFields.created', format: 'yesNo' },
  version: { labelKey: 'admin:auditFields.version', format: 'number' },
  is_correction: { labelKey: 'admin:auditFields.is_correction', format: 'yesNo' },
  title: { labelKey: 'settings:builtinScreens.field.title', format: 'text' },
  intro: { labelKey: 'settings:builtinScreens.field.intro', format: 'text' },
  body: { labelKey: 'admin:auditFields.body', format: 'text' },
  name: { labelKey: 'settings:customForms.name', format: 'text' },
  deadline: { labelKey: 'settings:customForms.deadline', format: 'date' },
  repeats_each_season: {
    labelKey: 'settings:customForms.repeatsEverySeason',
    format: 'yesNo',
  },
  mandatory: {
    labelKey: 'settings:customForms.whenToAnswer',
    format: {
      codes: codesOf(
        ['optional', 'required_to_use_app', 'required_from_date'],
        (level) => `settings:customForms.level.${level}`,
      ),
    },
  },
  audience: {
    labelKey: 'settings:customForms.audience',
    format: {
      codes: codesOf(
        ['all', 'chosen'],
        (audience) => `settings:customForms.audienceOption.${audience}`,
      ),
    },
  },
  audience_kind: {
    labelKey: 'notifications:audienceTitle',
    format: { codes: AUDIENCE_KIND_CODES },
  },
  filled_by: {
    labelKey: 'settings:customForms.filledBy',
    format: {
      codes: codesOf(['player', 'entity'], (filler) => `settings:customForms.filler.${filler}`),
    },
  },
  kind: { labelKey: 'settings:customForms.kind', format: { codes: KIND_CODES } },
  type: {
    labelKey: 'settings:customForms.kind',
    format: { codes: codesOf(CUSTOM_QUESTION_TYPES, (type) => `settings:questions.types.${type}`) },
  },
  surface: {
    labelKey: 'admin:auditFields.surface',
    format: {
      codes: {
        onboarding: 'nav:staff.onboarding',
        custom_form: 'admin:auditTargetTypes.custom_form',
      },
    },
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Text in several languages, as forms and consents store it. */
const isLocalizedText = (value: unknown): value is LocalizedContent =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.entries(value).every(
    ([language, text]) => isSupportedLanguage(language) && typeof text === 'string',
  );

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+(?:Z|[+-]\d{2}(?::?\d{2})?)?)?$/;

const isEncryptedKey = (key: string) => key.endsWith('_encrypted');

/** A value as it reads in a format, or undefined when it does not read (it goes to the raw view). */
function shownValue(value: unknown, format: AuditValueFormat): AuditShownValue | undefined {
  if (value === null || value === undefined || value === '') return { kind: 'empty' };
  if (format === 'text') {
    if (typeof value === 'string')
      return UUID.test(value) ? undefined : { kind: 'text', text: value };
    if (typeof value === 'number') return { kind: 'text', text: String(value) };
    return isLocalizedText(value) ? { kind: 'localized', text: value } : undefined;
  }
  if (format === 'number') return typeof value === 'number' ? { kind: 'number', value } : undefined;
  if (format === 'yesNo') return typeof value === 'boolean' ? { kind: 'yesNo', value } : undefined;
  if (format === 'date')
    return typeof value === 'string' && DATE.test(value) && !Number.isNaN(Date.parse(value))
      ? { kind: 'date', value }
      : undefined;
  const labelKey = typeof value === 'string' ? format.codes[value] : undefined;
  return labelKey === undefined ? undefined : { kind: 'code', labelKey };
}

/** A profile field's value: anything plain reads, ids and nested objects do not. */
function shownFieldValue(value: unknown): AuditShownValue | undefined {
  if (typeof value === 'boolean') return { kind: 'yesNo', value };
  if (typeof value === 'number') return { kind: 'number', value };
  if (typeof value === 'string' && DATE.test(value) && /^\d{4}-\d{2}-\d{2}$/.test(value))
    return { kind: 'date', value };
  return shownValue(value, 'text');
}

/**
 * The lines of a row's changes. `fieldKeys` are the keys the row labels as
 * profile fields (`field_labels`); every other key reads only through the catalog.
 */
export function describeAuditChanges(
  changes: Record<string, unknown> | null,
  fieldKeys: ReadonlySet<string> = new Set(),
): AuditChanges {
  if (changes === null) return { lines: [], rest: {} };
  const keys = Object.keys(changes).filter((key) => !isEncryptedKey(key));
  if (
    keys.length === 2 &&
    keys.includes('from') &&
    keys.includes('to') &&
    typeof changes.from === 'string' &&
    typeof changes.to === 'string'
  )
    return {
      lines: [
        {
          kind: 'diff',
          key: '',
          label: { kind: 'none' },
          old: { kind: 'raw', text: changes.from },
          new: { kind: 'raw', text: changes.to },
        },
      ],
      rest: {},
    };

  const lines: AuditChangeLine[] = [];
  const rest: Record<string, unknown> = {};
  for (const key of keys) {
    const value = changes[key];
    const line = lineOf(key, value, fieldKeys);
    if (line !== undefined) lines.push(line);
    else rest[key] = isRecord(value) ? withoutEncrypted(value) : value;
  }
  return { lines, rest };
}

function lineOf(
  key: string,
  value: unknown,
  fieldKeys: ReadonlySet<string>,
): AuditChangeLine | undefined {
  const entry = Object.hasOwn(AUDIT_FIELDS, key) ? AUDIT_FIELDS[key] : undefined;
  const isField = fieldKeys.has(key);
  if (entry === undefined && !isField) return undefined;
  const label: AuditLineLabel = isField
    ? { kind: 'field', key }
    : { kind: 'catalog', labelKey: entry?.labelKey ?? '' };
  const read = (inner: unknown) =>
    isField || entry === undefined ? shownFieldValue(inner) : shownValue(inner, entry.format);

  if (isRecord(value) && 'old' in value && 'new' in value) {
    const old = read(value.old);
    const next = read(value.new);
    return old === undefined || next === undefined
      ? undefined
      : { kind: 'diff', key, label, old, new: next };
  }
  if (isRecord(value) && Object.keys(value).length === 1 && value.changed === true)
    return { kind: 'protected', key, label };
  const shown = read(value);
  return shown === undefined ? undefined : { kind: 'value', key, label, value: shown };
}

/** Nested objects in the raw view lose their encrypted keys too. */
function withoutEncrypted(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !isEncryptedKey(key))
      .map(([key, inner]) => [key, isRecord(inner) ? withoutEncrypted(inner) : inner]),
  );
}

/**
 * A name for the element of a row that carries none from the database: a
 * title or a name stored in its changes (a form screen, a test state).
 */
export function auditElementName(changes: Record<string, unknown> | null): AuditShownValue | null {
  if (changes === null) return null;
  for (const key of ['title', 'name', 'label']) {
    const shown = shownValue(changes[key], 'text');
    if (shown !== undefined && shown.kind !== 'empty') return shown;
  }
  return null;
}
