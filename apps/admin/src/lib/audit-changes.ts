/**
 * The `changes` of an audit row as lines a person reads (RAPP-1003).
 *
 * Rules, in order, for each key:
 * 1. A key that ends in `_encrypted` is dropped: ciphertext shows nowhere.
 * 2. The whole object is exactly `{ from, to }` (a role change): one diff line.
 * 3. An object with `old` and `new`: a diff line.
 * 4. `{ changed: true }`: a protected line (a sensitive value was never stored).
 * 5. A string, number, boolean, null or localized text ({ ca, es, ... }): a value line.
 * 6. Anything else (arrays, nested objects) goes to `rest`, for the raw view.
 */
import { isSupportedLanguage, type LocalizedContent } from '@ramassa/shared/i18n';

export type AuditChangeValue = string | number | boolean | null | LocalizedContent;

export type AuditChangeLine =
  | { readonly kind: 'diff'; readonly key: string; readonly old: unknown; readonly new: unknown }
  | { readonly kind: 'protected'; readonly key: string }
  | {
      readonly kind: 'value';
      readonly key: string;
      readonly value: AuditChangeValue;
    };

export interface AuditChanges {
  readonly lines: readonly AuditChangeLine[];
  readonly rest: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

/** Text in several languages, as forms and consents store it. */
export const isLocalizedText = (value: unknown): value is LocalizedContent =>
  isRecord(value) &&
  Object.keys(value).length > 0 &&
  Object.entries(value).every(
    ([language, text]) => isSupportedLanguage(language) && typeof text === 'string',
  );

const isEncryptedKey = (key: string) => key.endsWith('_encrypted');

export function describeAuditChanges(changes: Record<string, unknown> | null): AuditChanges {
  if (changes === null) return { lines: [], rest: {} };
  const keys = Object.keys(changes).filter((key) => !isEncryptedKey(key));
  if (keys.length === 2 && keys.includes('from') && keys.includes('to'))
    return { lines: [{ kind: 'diff', key: '', old: changes.from, new: changes.to }], rest: {} };

  const lines: AuditChangeLine[] = [];
  const rest: Record<string, unknown> = {};
  for (const key of keys) {
    const value = changes[key];
    if (isRecord(value) && 'old' in value && 'new' in value)
      lines.push({ kind: 'diff', key, old: value.old, new: value.new });
    else if (isRecord(value) && Object.keys(value).length === 1 && value.changed === true)
      lines.push({ kind: 'protected', key });
    else if (
      value === null ||
      typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      isLocalizedText(value)
    )
      lines.push({ kind: 'value', key, value });
    else rest[key] = isRecord(value) ? withoutEncrypted(value) : value;
  }
  return { lines, rest };
}

/** Nested objects in the raw view lose their encrypted keys too. */
function withoutEncrypted(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !isEncryptedKey(key))
      .map(([key, inner]) => [key, isRecord(inner) ? withoutEncrypted(inner) : inner]),
  );
}
