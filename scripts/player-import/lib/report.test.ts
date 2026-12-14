import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping } from './mapping';
import { planImport } from './plan';
import {
  mappingLines,
  planLines,
  rateLimitLines,
  resultLines,
  resultSummary,
  rowRanges,
} from './report';
import { EVERY_PERMISSION, TEST_LAYOUT, TEST_SYSTEM_FIELDS, testRow } from './testing';

describe('rowRanges', () => {
  it('writes row numbers as short ranges', () => {
    expect(rowRanges([2, 3, 4, 9, 11, 12])).toBe('2-4, 9, 11-12');
    expect(rowRanges([7])).toBe('7');
    expect(rowRanges([])).toBe('');
  });
});

describe('the printed report', () => {
  it('holds no name, address or answer of any row', () => {
    const headers = ['Nom', 'Cognoms', 'Correu', 'Talla'];
    const { columns } = resolveMapping(
      parseMappingFile({
        columns: {
          Nom: 'first_name',
          Cognoms: 'last_name',
          Correu: 'email',
          Talla: { field: 'clothing_size' },
        },
      }),
      headers,
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    const rows = [
      testRow(2, {
        Nom: 'Zaynabinventada',
        Cognoms: 'Quorrapellida',
        Correu: 'zaynab.unica@example.test',
        Talla: 'M',
      }),
      testRow(3, {
        Nom: 'Yasminventada',
        Cognoms: 'Quorrapellida',
        Correu: 'zaynab.unica@example.test',
        Talla: 'Q9Z',
      }),
      testRow(4, {
        Nom: 'Xenainventada',
        Cognoms: 'Quorrapellida',
        Correu: 'xena.unica@example.test',
        Talla: 'Q9Z',
      }),
    ];
    const plan = planImport(rows, columns, TEST_SYSTEM_FIELDS, {
      open: new Set(),
      accepted: new Set(),
    });
    const result = { created: [], alreadyAccount: [], stopped: null, notTried: [] };
    const printed = [
      ...mappingLines(columns, [], TEST_LAYOUT),
      ...planLines(plan),
      ...rateLimitLines(45),
      ...resultLines(resultSummary(plan, result, new Date(), new Date()), result),
      JSON.stringify(resultSummary(plan, result, new Date(), new Date())),
    ].join('\n');
    for (const personal of ['inventada', 'Quorrapellida', 'unica', 'example.test', 'Q9Z']) {
      expect(printed).not.toContain(personal);
    }
    expect(printed).toContain('Would refuse: 3');
    expect(printed).toContain('the same address is on more than one row: rows 2');
    expect(printed).toContain('rows 3-4');
    expect(printed).toContain('30 invitations per team member per hour');
  });
});
