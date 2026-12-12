/**
 * Changing a field that has answers (RAPP-665, D8).
 *
 * Dades de les jugadores edits every field but her names: its answer type, its
 * options and its privacy level. Before a change to a field with answers is
 * saved, the page asks the database what it would do
 * (`public.preview_field_change`): how many answers convert to the new type
 * and how many leave the field for her history, how many get encrypted or
 * decrypted, how many team members gain or lose access, by role (RAPP-692),
 * and which features stop reading the field. Saving applies the same change
 * in one transaction.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AppError, databaseErrorCode } from '../errors';
import { BUILTIN_PRESET_KEYS, type BuiltinPresetKey } from '../permissions/catalog';
import type { Database, Json } from '../types/database';
import { FIELD_FEATURES, type FieldFeatureKey } from './field-features';
import { QUESTION_PRIVACY_LEVELS, type ProfileField, type QuestionPrivacy } from './profile-layout';
import { CUSTOM_QUESTION_TYPES, type CustomQuestionType } from './question-types';

type Client = SupabaseClient<Database>;

const privacySchema = z.enum(['normal', 'personal', 'sensitive']);
const count = z.number().int().nonnegative();
const roleReadersSchema = z.array(
  z.object({
    role_id: z.uuid().nullable(),
    builtin_key: z.enum(BUILTIN_PRESET_KEYS).nullable(),
    name: z.string().nullable(),
    people: count,
  }),
);

export const fieldChangePreviewSchema = z.object({
  type_from: z.enum(CUSTOM_QUESTION_TYPES),
  type_to: z.enum(CUSTOM_QUESTION_TYPES),
  privacy_from: privacySchema,
  privacy_to: privacySchema,
  // How her answers are stored before and after (RAPP-1028).
  encrypted_from: z.boolean().optional(),
  encrypted_to: z.boolean().optional(),
  answers: count,
  converted: count,
  not_converted: count,
  to_encrypt: count,
  to_decrypt: count,
  readers_gaining: count,
  readers_losing: count,
  roles_gaining: roleReadersSchema,
  roles_losing: roleReadersSchema,
  conditions_cleared: count,
  features: z.array(
    z.object({ feature: z.string(), fits_now: z.boolean(), fits_after: z.boolean() }),
  ),
});

/**
 * The people of one role whose access changes (RAPP-692). A built-in role
 * has its key and is named in the reader's language unless renamed; people
 * with no role come as one entry with no id, key or name.
 */
export interface RoleReaders {
  readonly roleId: string | null;
  readonly builtinKey: BuiltinPresetKey | null;
  readonly name: string | null;
  readonly people: number;
}

/** What saving a change would do to a field's answers. */
export interface FieldChangePreview {
  readonly answers: number;
  readonly converted: number;
  /** Answers that do not fit the new type: they leave the field for her history. */
  readonly notConverted: number;
  readonly isTypeChange: boolean;
  readonly isPrivacyChange: boolean;
  readonly privacyFrom: QuestionPrivacy;
  readonly privacyTo: QuestionPrivacy;
  /** Whether the change switches how her answers are stored (RAPP-1028). */
  readonly isStorageChange: boolean;
  readonly toEncrypt: number;
  readonly toDecrypt: number;
  /** Team members who will read these answers, or stop reading them. */
  readonly readersGaining: number;
  readonly readersLosing: number;
  /** The same people by role, for the warning that names them (RAPP-692). */
  readonly rolesGaining: readonly RoleReaders[];
  readonly rolesLosing: readonly RoleReaders[];
  /** Fields that opened on one of its options and will always show. */
  readonly conditionsCleared: number;
  /** The registry's features that read the field now and will not after. */
  readonly featuresLost: readonly FieldFeatureKey[];
  /** The ones that start reading it again. */
  readonly featuresRegained: readonly FieldFeatureKey[];
}

function isFeatureKey(key: string): key is FieldFeatureKey {
  return Object.prototype.hasOwnProperty.call(FIELD_FEATURES, key);
}

function roleReaders(row: z.infer<typeof roleReadersSchema>[number]): RoleReaders {
  return { roleId: row.role_id, builtinKey: row.builtin_key, name: row.name, people: row.people };
}

export function parseFieldChangePreview(raw: unknown): FieldChangePreview {
  const preview = fieldChangePreviewSchema.parse(raw);
  const features = preview.features.filter(
    (feature): feature is typeof feature & { feature: FieldFeatureKey } =>
      isFeatureKey(feature.feature),
  );
  return {
    answers: preview.answers,
    converted: preview.converted,
    notConverted: preview.not_converted,
    isTypeChange: preview.type_from !== preview.type_to,
    isPrivacyChange: preview.privacy_from !== preview.privacy_to,
    privacyFrom: preview.privacy_from,
    privacyTo: preview.privacy_to,
    isStorageChange: (preview.encrypted_from ?? false) !== (preview.encrypted_to ?? false),
    toEncrypt: preview.to_encrypt,
    toDecrypt: preview.to_decrypt,
    readersGaining: preview.readers_gaining,
    readersLosing: preview.readers_losing,
    rolesGaining: preview.roles_gaining.map(roleReaders),
    rolesLosing: preview.roles_losing.map(roleReaders),
    conditionsCleared: preview.conditions_cleared,
    featuresLost: features
      .filter((feature) => feature.fits_now && !feature.fits_after)
      .map((feature) => feature.feature),
    featuresRegained: features
      .filter((feature) => !feature.fits_now && feature.fits_after)
      .map((feature) => feature.feature),
  };
}

export interface FieldChange {
  readonly type: CustomQuestionType;
  readonly privacy: QuestionPrivacy;
  /** Whether her answers are stored encrypted (RAPP-1028). */
  readonly encrypted: boolean;
  readonly options: readonly { readonly id: string | null; readonly label: unknown }[];
  readonly settings: Readonly<Record<string, unknown>>;
}

/** Asks the database what saving the change would do. Designers only, like saving. */
export async function previewFieldChange(
  client: Client,
  fieldId: string,
  change: FieldChange,
): Promise<FieldChangePreview> {
  const { data, error } = await client.rpc('preview_field_change', {
    p_field_id: fieldId,
    p_type: change.type,
    p_privacy: change.privacy,
    p_options: change.options.map((option) =>
      option.id === null ? { label: option.label } : { id: option.id, label: option.label },
    ) as Json,
    p_settings: change.settings as Json,
    p_encrypted: change.encrypted,
  });
  if (error) {
    throw new AppError(databaseErrorCode(error.message, error.code), { message: error.message });
  }
  return parseFieldChangePreview(data);
}

/** Whether a field's answers are stored encrypted; an older field reads from its level. */
export function isStoredEncrypted(
  field: Pick<ProfileField, 'privacy' | 'storedEncrypted'>,
): boolean {
  return field.storedEncrypted ?? field.privacy === 'sensitive';
}

/**
 * Whether saving needs the confirmation: a new privacy level always asks,
 * since it changes who reads the field (RAPP-692); a new type or a new way of
 * storing asks when the field has answers (or the page cannot tell).
 */
export function needsChangeConfirmation(
  field: Pick<ProfileField, 'type' | 'privacy' | 'storedEncrypted' | 'hasAnswers'>,
  change: Pick<FieldChange, 'type' | 'privacy' | 'encrypted'>,
): boolean {
  return (
    field.privacy !== change.privacy ||
    (field.hasAnswers !== false &&
      (field.type !== change.type || isStoredEncrypted(field) !== change.encrypted))
  );
}

/**
 * Whether the change shows her answers to more of the team or stores them in
 * clear (RAPP-1028). The database lets an administrator do it with a recent
 * authenticator code, so the page asks for the code first.
 */
export function lowersProtection(
  field: Pick<ProfileField, 'privacy' | 'storedEncrypted'>,
  change: Pick<FieldChange, 'privacy' | 'encrypted'>,
): boolean {
  return (
    QUESTION_PRIVACY_LEVELS.indexOf(change.privacy) <
      QUESTION_PRIVACY_LEVELS.indexOf(field.privacy) ||
    (isStoredEncrypted(field) && !change.encrypted)
  );
}

/** Her names: never archived and never left empty (RAPP-693). */
export function isNameField(field: Pick<ProfileField, 'systemKey'>): boolean {
  return field.systemKey === 'first_name' || field.systemKey === 'last_name';
}
