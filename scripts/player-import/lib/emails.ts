/**
 * Addresses as the loader compares them (RAPP-1068), and `--emails`: load only
 * the rows of the file whose address is in a list.
 *
 * Addresses copied from a spreadsheet, a chat or an email often carry
 * invisible characters (a zero-width space after the address, a byte order
 * mark in front). They are dropped before any comparison, so the address
 * matches the one she will type.
 *
 * Nothing here prints a full address: one that is not in the file is shown
 * masked, "a***@example.com".
 */

import type { SheetRow } from './read-sheet';

/** Zero-width space, non-joiner, joiner, word joiner and the byte order mark. */
const INVISIBLE_CHARACTERS = /\u200B|\u200C|\u200D|\u2060|\uFEFF/g;

/** Text without the invisible characters above. */
export function withoutInvisibleCharacters(text: string): string {
  return text.replace(INVISIBLE_CHARACTERS, '');
}

/** An address as compared: without invisible characters, trimmed, lowercased. */
export function normalizedEmail(text: string): string {
  return withoutInvisibleCharacters(text).trim().toLowerCase();
}

/** The `--emails` value: addresses separated by commas, normalized, empty ones and repeats dropped. */
export function parseEmailList(raw: string): readonly string[] {
  return [...new Set(raw.split(',').map(normalizedEmail))].filter((email) => email !== '');
}

/** "a***@example.com": the first character and the domain, never the whole address. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const first = email.slice(0, 1);
  return at < 0 ? `${first}***` : `${first}***${email.slice(at)}`;
}

export interface EmailSelection {
  /** The file's rows whose address is in the list, in file order. */
  readonly rows: readonly SheetRow[];
  /** How many addresses the list holds, after normalizing. */
  readonly listed: number;
  /** The listed addresses no row of the file holds, masked. */
  readonly notInFileMasked: readonly string[];
}

/** The rows whose address (in the column `emailHeader`) is one of `wanted`. */
export function selectRowsByEmail(
  rows: readonly SheetRow[],
  emailHeader: string,
  wanted: readonly string[],
): EmailSelection {
  const wantedSet = new Set(wanted.map(normalizedEmail));
  const addressOf = (row: SheetRow) => {
    const cell = row.cells.get(emailHeader) ?? null;
    return cell === null ? '' : normalizedEmail(String(cell));
  };
  const selected = rows.filter((row) => wantedSet.has(addressOf(row)));
  const found = new Set(selected.map(addressOf));
  return {
    rows: selected,
    listed: wantedSet.size,
    notInFileMasked: [...wantedSet].filter((email) => !found.has(email)).map(maskEmail),
  };
}
