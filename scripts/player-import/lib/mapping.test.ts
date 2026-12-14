import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping, type CallerPermissions } from './mapping';
import { EVERY_PERMISSION, PHONE, TEST_LAYOUT } from './testing';

const HEADERS = ['Nom', 'Cognoms', 'Correu', 'Talla', 'Notes'];
const MAPPING = parseMappingFile({
  columns: {
    nom: 'first_name',
    Cognoms: 'last_name',
    Correu: 'email',
    Talla: { field: 'clothing_size' },
    Notes: 'ignore',
  },
});

describe('resolveMapping', () => {
  it('maps every column, matching names without regard to case', () => {
    const { columns, problems } = resolveMapping(MAPPING, HEADERS, TEST_LAYOUT, EVERY_PERMISSION);
    expect(problems).toEqual([]);
    expect(
      columns.map((column) => (column.kind === 'field' ? column.field.systemKey : column.target)),
    ).toEqual(['first_name', 'last_name', 'email', 'clothing_size']);
  });

  it('stops on a column the mapping does not name, and on a named column the file lacks', () => {
    const { problems } = resolveMapping(
      MAPPING,
      ['Nom', 'Cognoms', 'Correu', 'Talla', 'Telèfon'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['unknown-column', 'Telèfon'],
      ['missing-column', 'Notes'],
    ]);
  });

  it('needs her address and both names', () => {
    const mapping = parseMappingFile({ columns: { Nom: 'first_name' } });
    const { problems } = resolveMapping(mapping, ['Nom'], TEST_LAYOUT, EVERY_PERMISSION);
    expect(problems.map((problem) => problem.subject)).toEqual(['last_name', 'email']);
  });

  it('refuses two columns for one question, unknown questions and the ones with their own target', () => {
    const mapping = parseMappingFile({
      columns: {
        Nom: 'first_name',
        Cognoms: 'last_name',
        Correu: 'email',
        A: { field: 'clothing_size' },
        B: { field: 'clothing_size' },
        C: { field: 'no_such_question' },
        D: { field: 'reference_entity' },
        E: { field: '88888888-8888-4888-8888-888888888888' },
      },
    });
    const { problems } = resolveMapping(
      mapping,
      ['Nom', 'Cognoms', 'Correu', 'A', 'B', 'C', 'D', 'E'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['repeated-target', 'B'],
      ['unknown-field', 'C'],
      ['field-not-loadable', 'D'],
      ['field-not-loadable', 'E'],
    ]);
  });

  it('refuses a Sensitive question to a member who may not read it, and every load without the invite permission', () => {
    const mapping = parseMappingFile({
      columns: {
        Nom: 'first_name',
        Cognoms: 'last_name',
        Correu: 'email',
        Mòbil: { field: PHONE.id },
      },
    });
    const limited: CallerPermissions = { ...EVERY_PERMISSION, invite: false, viewSensitive: false };
    const { problems } = resolveMapping(
      mapping,
      ['Nom', 'Cognoms', 'Correu', 'Mòbil'],
      TEST_LAYOUT,
      limited,
    );
    expect(problems.map((problem) => problem.detail)).toEqual([
      'answering it needs participants.view_sensitive',
      'inviting needs participants.invite',
    ]);
  });

  it('refuses a mapping file with an unknown target', () => {
    expect(() => parseMappingFile({ columns: { Nom: 'first' } })).toThrow();
    expect(() => parseMappingFile({ columns: {}, extra: true })).toThrow();
  });
});
