/**
 * Her app language from the club's list (RAPP-1068): the file's word through
 * the mapping, an empty cell to the mapping's `empty`, anything else refused.
 * Made-up rows only.
 */

import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping } from './mapping';
import { planImport, type ExistingInvites } from './plan';
import { mappingLines, planLines, skippedColumnLines } from './report';
import { EVERY_PERMISSION, TEST_LAYOUT, TEST_SYSTEM_FIELDS, testRow } from './testing';

const NONE: ExistingInvites = { open: new Set(), accepted: new Set() };
const LANGUAGE = {
  target: 'preferred_language',
  values: { SPA: 'es', ENG: 'en', FARSI: 'fa' },
  empty: 'es',
};
const mapping = parseMappingFile({
  columns: { Nom: 'first_name', Cognoms: 'last_name', Correu: 'email', Idioma: LANGUAGE },
});

function planFor(
  cells: readonly (string | null)[],
  headers = ['Nom', 'Cognoms', 'Correu', 'Idioma'],
) {
  const { columns, problems, skipped } = resolveMapping(
    mapping,
    headers,
    TEST_LAYOUT,
    EVERY_PERMISSION,
  );
  const rows = cells.map((language, index) =>
    testRow(index + 2, {
      Nom: 'A',
      Cognoms: 'B',
      Correu: `player${index + 2}@example.com`,
      ...(headers.includes('Idioma') ? { Idioma: language } : {}),
    }),
  );
  return { plan: planImport(rows, columns, TEST_SYSTEM_FIELDS, NONE), columns, problems, skipped };
}

describe('her language', () => {
  it("takes the mapping's word in any case, a code the app has, and the default for an empty cell", () => {
    const { plan, problems } = planFor([' SPA ', 'farsi', 'Eng\u200B', 'FR', '', null]);
    expect(problems).toEqual([]);
    expect(plan.refused).toEqual([]);
    expect(plan.invites.map((invite) => invite.payload.preferred_language)).toEqual([
      'es',
      'fa',
      'en',
      'fr',
      'es',
      'es',
    ]);
  });

  it('refuses a row whose language the mapping does not name, and never guesses', () => {
    const { plan } = planFor(['SPA', 'Deutsch', 'ARABIC']);
    expect(plan.invites.map((invite) => invite.rowNumber)).toEqual([2]);
    expect(plan.refused).toEqual([
      { rowNumber: 3, reason: 'unknown-language', column: 'Idioma' },
      { rowNumber: 4, reason: 'unknown-language', column: 'Idioma' },
    ]);
    expect(planLines(plan).join('\n')).toContain(
      '2 x a language the mapping does not name (add it under "values") in "Idioma": rows 3-4',
    );
  });

  it('sends no language for an empty cell when the mapping gives no default', () => {
    const plain = parseMappingFile({
      columns: {
        Nom: 'first_name',
        Cognoms: 'last_name',
        Correu: 'email',
        Idioma: 'preferred_language',
      },
    });
    const headers = ['Nom', 'Cognoms', 'Correu', 'Idioma'];
    const { columns } = resolveMapping(plain, headers, TEST_LAYOUT, EVERY_PERMISSION);
    const plan = planImport(
      [
        testRow(2, { Nom: 'A', Cognoms: 'B', Correu: 'a@example.com', Idioma: '' }),
        testRow(3, { Nom: 'A', Cognoms: 'B', Correu: 'b@example.com', Idioma: 'ca' }),
      ],
      columns,
      TEST_SYSTEM_FIELDS,
      NONE,
    );
    expect(plan.invites[0]?.payload).not.toHaveProperty('preferred_language');
    expect(plan.invites[1]?.payload.preferred_language).toBe('ca');
  });

  it('gives every row the default when the file has no language column, and says so', () => {
    const { plan, problems, skipped, columns } = planFor(
      [null, null],
      ['Nom', 'Cognoms', 'Correu'],
    );
    expect(problems).toEqual([]);
    expect(skipped).toEqual([{ header: 'Idioma', everyRowGets: 'es' }]);
    expect(skippedColumnLines(skipped)).toEqual([
      '  column "Idioma" is not in this file, every row gets language "es"',
    ]);
    expect(mappingLines(columns, [], TEST_LAYOUT).join('\n')).not.toContain('Idioma');
    expect(plan.invites.map((invite) => invite.payload.preferred_language)).toEqual(['es', 'es']);
  });

  it('shows the default in the column list', () => {
    const { columns } = planFor([]);
    expect(mappingLines(columns, [], TEST_LAYOUT)).toContain(
      '  "Idioma" -> preferred_language (empty cell: es)',
    );
  });

  it('refuses a mapping with a code the app does not have, or a second language column', () => {
    expect(() =>
      parseMappingFile({
        columns: { Idioma: { target: 'preferred_language', values: { DE: 'de' } } },
      }),
    ).toThrow('language code');
    expect(() =>
      parseMappingFile({ columns: { Idioma: { target: 'preferred_language', empty: 'Spanish' } } }),
    ).toThrow('language code');
    expect(() => parseMappingFile({ columns: { Idioma: { target: 'nationality' } } })).toThrow(
      'preferred_language',
    );
    expect(() =>
      parseMappingFile({ columns: { Idioma: { target: 'preferred_language', separator: ';' } } }),
    ).toThrow('unknown setting');
    const twice = parseMappingFile({
      columns: {
        Nom: 'first_name',
        Cognoms: 'last_name',
        Correu: 'email',
        Idioma: 'preferred_language',
        Llengua: LANGUAGE,
      },
    });
    const { problems } = resolveMapping(
      twice,
      ['Nom', 'Cognoms', 'Correu', 'Idioma', 'Llengua'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['repeated-target', 'Llengua'],
    ]);
  });
});
