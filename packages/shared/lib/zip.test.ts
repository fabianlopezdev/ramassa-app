import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { crc32, createStoredZip, uniqueZipEntryNames } from './zip';

const encoder = new TextEncoder();

describe('crc32', () => {
  test('matches the published check value', () => {
    expect(crc32(encoder.encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array())).toBe(0);
  });
});

describe('uniqueZipEntryNames', () => {
  test('keeps unique names and numbers repeated ones before the extension', () => {
    expect(uniqueZipEntryNames(['a.jpg', 'b.jpg', 'a.jpg', 'a.jpg', 'notes'])).toEqual([
      'a.jpg',
      'b.jpg',
      'a-2.jpg',
      'a-3.jpg',
      'notes',
    ]);
  });
});

describe('createStoredZip', () => {
  const modifiedAt = new Date(2026, 11, 12, 10, 30, 0);
  const entries = [
    { name: 'one.jpg', content: encoder.encode('first photo bytes') },
    { name: 'dos.png', content: new Uint8Array([0, 1, 2, 3, 255]) },
  ];

  test('writes the zip records with the sizes and offsets a reader needs', () => {
    const zip = createStoredZip(entries, modifiedAt);
    const view = new DataView(zip.buffer);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    const endOffset = zip.length - 22;
    expect(view.getUint32(endOffset, true)).toBe(0x06054b50);
    expect(view.getUint16(endOffset + 10, true)).toBe(2);
    const centralOffset = view.getUint32(endOffset + 16, true);
    expect(view.getUint32(centralOffset, true)).toBe(0x02014b50);
    expect(view.getUint32(centralOffset + 16, true)).toBe(crc32(entries[0]!.content));
    expect(view.getUint32(centralOffset + 42, true)).toBe(0);
  });

  test('opens with the system unzip and gives back every file unchanged', () => {
    const folder = mkdtempSync(join(tmpdir(), 'zip-test-'));
    try {
      const zipPath = join(folder, 'album.zip');
      writeFileSync(zipPath, createStoredZip(entries, modifiedAt));
      const check = Bun.spawnSync(['unzip', '-t', zipPath]);
      expect(check.exitCode).toBe(0);
      const extract = Bun.spawnSync(['unzip', '-o', zipPath, '-d', join(folder, 'out')]);
      expect(extract.exitCode).toBe(0);
      for (const entry of entries) {
        expect(new Uint8Array(readFileSync(join(folder, 'out', entry.name)))).toEqual(
          entry.content,
        );
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  test('an empty list is a valid empty zip', () => {
    const zip = createStoredZip([], modifiedAt);
    expect(zip.length).toBe(22);
    expect(new DataView(zip.buffer).getUint32(0, true)).toBe(0x06054b50);
  });
});
