/**
 * A zip file of files kept as they are (the "stored" method, no compression),
 * built in memory with no library, so the dashboard and the phone use the
 * same code and the phone needs no new native piece (RAPP-1036). Photos are
 * already compressed, so compressing them again would gain almost nothing.
 *
 * Follows the PKWARE APPNOTE layout: a local header before each file, then
 * the central directory and its end record. Names are written as UTF-8 (flag
 * bit 11). Without ZIP64 a zip holds at most 65,535 files and 4 GiB, far more
 * than a gallery.
 */

import { AppError } from '../errors';

export interface ZipEntry {
  /** The name inside the zip, without a folder. */
  readonly name: string;
  readonly content: Uint8Array;
}

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const LOCAL_FILE_HEADER_LENGTH = 30;
const CENTRAL_DIRECTORY_HEADER_LENGTH = 46;
const END_OF_CENTRAL_DIRECTORY_LENGTH = 22;
/** Version 2.0: the lowest that readers expect for stored files with folders. */
const ZIP_VERSION = 20;
/** General purpose flag bit 11: the file names are UTF-8. */
const UTF8_NAMES_FLAG = 0x0800;
const STORED_METHOD = 0;
const ZIP_MAX_ENTRIES = 0xffff;
const ZIP_MAX_BYTES = 0xffffffff;

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

/** The CRC-32 checksum zip readers verify each file with. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** The MS-DOS time and date fields every zip header carries, in local time. */
function dosDateTime(modifiedAt: Date): { readonly time: number; readonly date: number } {
  const year = Math.min(Math.max(modifiedAt.getFullYear(), 1980), 2107);
  return {
    time:
      (modifiedAt.getHours() << 11) |
      (modifiedAt.getMinutes() << 5) |
      Math.floor(modifiedAt.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((modifiedAt.getMonth() + 1) << 5) | modifiedAt.getDate(),
  };
}

/**
 * Gives every entry a name no other entry has: a repeated name gets "-2",
 * "-3" before its extension, so no file in the zip replaces another.
 */
export function uniqueZipEntryNames(names: readonly string[]): readonly string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    let candidate = name;
    let copy = 1;
    while (taken.has(candidate)) {
      copy += 1;
      const dot = name.lastIndexOf('.');
      candidate = dot > 0 ? `${name.slice(0, dot)}-${copy}${name.slice(dot)}` : `${name}-${copy}`;
    }
    taken.add(candidate);
    return candidate;
  });
}

export function createStoredZip(
  entries: readonly ZipEntry[],
  modifiedAt: Date = new Date(),
): Uint8Array<ArrayBuffer> {
  if (entries.length > ZIP_MAX_ENTRIES) {
    throw new AppError('UPLOAD-1', { message: 'Too many files for one zip' });
  }
  const encoder = new TextEncoder();
  const { time, date } = dosDateTime(modifiedAt);
  const prepared = entries.map((entry) => ({
    name: encoder.encode(entry.name),
    content: entry.content,
    crc: crc32(entry.content),
  }));
  const localLength = prepared.reduce(
    (total, entry) => total + LOCAL_FILE_HEADER_LENGTH + entry.name.length + entry.content.length,
    0,
  );
  const centralLength = prepared.reduce(
    (total, entry) => total + CENTRAL_DIRECTORY_HEADER_LENGTH + entry.name.length,
    0,
  );
  if (localLength + centralLength > ZIP_MAX_BYTES) {
    throw new AppError('UPLOAD-1', { message: 'Too large for one zip' });
  }

  const zip = new Uint8Array(localLength + centralLength + END_OF_CENTRAL_DIRECTORY_LENGTH);
  const view = new DataView(zip.buffer);
  let offset = 0;
  const localOffsets: number[] = [];

  for (const entry of prepared) {
    localOffsets.push(offset);
    view.setUint32(offset, LOCAL_FILE_HEADER_SIGNATURE, true);
    view.setUint16(offset + 4, ZIP_VERSION, true);
    view.setUint16(offset + 6, UTF8_NAMES_FLAG, true);
    view.setUint16(offset + 8, STORED_METHOD, true);
    view.setUint16(offset + 10, time, true);
    view.setUint16(offset + 12, date, true);
    view.setUint32(offset + 14, entry.crc, true);
    view.setUint32(offset + 18, entry.content.length, true);
    view.setUint32(offset + 22, entry.content.length, true);
    view.setUint16(offset + 26, entry.name.length, true);
    view.setUint16(offset + 28, 0, true);
    zip.set(entry.name, offset + LOCAL_FILE_HEADER_LENGTH);
    zip.set(entry.content, offset + LOCAL_FILE_HEADER_LENGTH + entry.name.length);
    offset += LOCAL_FILE_HEADER_LENGTH + entry.name.length + entry.content.length;
  }

  const centralOffset = offset;
  for (const [index, entry] of prepared.entries()) {
    view.setUint32(offset, CENTRAL_DIRECTORY_SIGNATURE, true);
    view.setUint16(offset + 4, ZIP_VERSION, true);
    view.setUint16(offset + 6, ZIP_VERSION, true);
    view.setUint16(offset + 8, UTF8_NAMES_FLAG, true);
    view.setUint16(offset + 10, STORED_METHOD, true);
    view.setUint16(offset + 12, time, true);
    view.setUint16(offset + 14, date, true);
    view.setUint32(offset + 16, entry.crc, true);
    view.setUint32(offset + 20, entry.content.length, true);
    view.setUint32(offset + 24, entry.content.length, true);
    view.setUint16(offset + 28, entry.name.length, true);
    // Extra field, comment, disk number, internal and external attributes stay 0.
    view.setUint32(offset + 42, localOffsets[index] ?? 0, true);
    zip.set(entry.name, offset + CENTRAL_DIRECTORY_HEADER_LENGTH);
    offset += CENTRAL_DIRECTORY_HEADER_LENGTH + entry.name.length;
  }

  view.setUint32(offset, END_OF_CENTRAL_DIRECTORY_SIGNATURE, true);
  view.setUint16(offset + 8, prepared.length, true);
  view.setUint16(offset + 10, prepared.length, true);
  view.setUint32(offset + 12, centralLength, true);
  view.setUint32(offset + 16, centralOffset, true);
  return zip;
}
