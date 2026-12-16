import { describe, expect, it } from 'bun:test';
import {
  maskEmail,
  normalizedEmail,
  parseEmailList,
  selectRowsByEmail,
  withoutInvisibleCharacters,
} from './emails';
import { testRow } from './testing';

// Zero-width space, non-joiner, joiner, word joiner and byte order mark, written as escapes.
const INVISIBLE = ['\u200B', '\u200C', '\u200D', '\u2060', '\uFEFF'];

describe('normalizedEmail', () => {
  it('drops every invisible character, trims and lowercases', () => {
    for (const mark of INVISIBLE) {
      expect(normalizedEmail(` ${mark}Aina.Provatest@Example.com${mark} `)).toBe(
        'aina.provatest@example.com',
      );
    }
    expect(withoutInvisibleCharacters(INVISIBLE.join(''))).toBe('');
  });
});

describe('parseEmailList', () => {
  it('splits on commas and drops empty entries, repeats and invisible characters', () => {
    expect(
      parseEmailList('aina@example.com, \u200BBERTA@example.com\uFEFF,,aina@example.com\u2060, '),
    ).toEqual(['aina@example.com', 'berta@example.com']);
    expect(parseEmailList('only.one@example.com')).toEqual(['only.one@example.com']);
  });
});

describe('maskEmail', () => {
  it('keeps the first character and the domain only', () => {
    expect(maskEmail('aina.provatest@example.com')).toBe('a***@example.com');
    expect(maskEmail('not-an-address')).toBe('n***');
  });
});

describe('selectRowsByEmail', () => {
  const rows = [
    testRow(2, { Correu: 'aina@example.com' }),
    testRow(3, { Correu: 'Berta@Example.com\u200B' }),
    testRow(4, { Correu: '\uFEFFclara@example.com' }),
    testRow(5, { Correu: null }),
  ];

  it('keeps the listed rows, matching through case and invisible characters on both sides', () => {
    const selection = selectRowsByEmail(rows, 'Correu', [
      'berta@example.com',
      'CLARA@example.com\u200D',
    ]);
    expect(selection.rows.map((row) => row.rowNumber)).toEqual([3, 4]);
    expect(selection.listed).toBe(2);
    expect(selection.notInFileMasked).toEqual([]);
  });

  it('reports a listed address the file lacks, masked', () => {
    const selection = selectRowsByEmail(rows, 'Correu', [
      'aina@example.com',
      'dana.unica@example.com',
    ]);
    expect(selection.rows.map((row) => row.rowNumber)).toEqual([2]);
    expect(selection.notInFileMasked).toEqual(['d***@example.com']);
    expect(JSON.stringify(selection.notInFileMasked)).not.toContain('dana.unica');
  });
});
