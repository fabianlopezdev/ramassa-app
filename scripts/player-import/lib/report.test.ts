import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping } from './mapping';
import { planImport } from './plan';
import {
  emailSelectionLines,
  mappingLines,
  planLines,
  rateLimitLines,
  resultLines,
  resultSummary,
  rowRanges,
  skippedColumnLines,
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

describe('already loaded, skipped', () => {
  const { columns } = resolveMapping(
    parseMappingFile({ columns: { Nom: 'first_name', Cognoms: 'last_name', Correu: 'email' } }),
    ['Nom', 'Cognoms', 'Correu'],
    TEST_LAYOUT,
    EVERY_PERMISSION,
  );
  const plan = planImport(
    [
      testRow(2, { Nom: 'A', Cognoms: 'B', Correu: 'open@example.com' }),
      testRow(3, { Nom: 'A', Cognoms: 'B', Correu: 'joined@example.com' }),
      testRow(4, { Nom: 'A', Cognoms: 'B', Correu: 'new@example.com' }),
      testRow(5, { Nom: 'A', Cognoms: 'B', Correu: 'account@example.com' }),
      testRow(6, { Nom: 'A', Cognoms: '', Correu: 'noname@example.com' }),
    ],
    columns,
    TEST_SYSTEM_FIELDS,
    { open: new Set(['open@example.com']), accepted: new Set(['joined@example.com']) },
  );

  it('is its own count in the dry run, apart from the refusals', () => {
    const printed = planLines(plan);
    expect(printed).toContain('Already loaded, skipped: 2');
    expect(printed).toContain('  1 x invited earlier (her invitation is open): rows 2');
    expect(printed).toContain('  1 x joined already (her invitation was accepted): rows 3');
    expect(printed).toContain('Would refuse: 1');
    expect(printed.join('\n')).not.toContain('example.com');
  });

  it('adds the accounts the database finds during the real run, and keeps refusals apart', () => {
    // Row 5's address belongs to an account the invitations list does not show.
    const result = { created: [4], alreadyAccount: [5], stopped: null, notTried: [] };
    const summary = resultSummary(plan, result, new Date(), new Date());
    expect(summary.alreadyLoadedSkipped).toBe(3);
    expect(summary.skippedAlreadyInvited).toBe(1);
    expect(summary.skippedAlreadyAccount).toBe(2);
    expect(summary.refusedByChecks).toBe(1);
    const printed = resultLines(summary, result);
    expect(printed).toContain('Already loaded, skipped: 3');
    expect(printed).toContain('Refused by the checks: 1');
  });
});

describe('column and address lines', () => {
  it('names a missing answer column once, as not prefilled', () => {
    expect(skippedColumnLines([{ header: 'Nacionalidad' }])).toEqual([
      '  column "Nacionalidad" is not in this file, not prefilled',
    ]);
  });

  it('shows the --emails counts and the missing addresses masked', () => {
    const lines = emailSelectionLines(
      { rows: [testRow(2, {})], listed: 2, notInFileMasked: ['z***@example.com'] },
      47,
    );
    expect(lines).toEqual([
      'Only the listed addresses: 1 of 47 rows match the 2 addresses given',
      '  1 not in the file: z***@example.com',
    ]);
  });
});
