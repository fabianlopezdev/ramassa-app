import { describe, expect, it } from 'bun:test';
import {
  fileHeaderFor,
  headerKey,
  ignoredHeaders,
  parseMappingFile,
  resolveMapping,
  type CallerPermissions,
} from './mapping';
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

  it('stops on a column the mapping does not name', () => {
    const { problems } = resolveMapping(
      MAPPING,
      ['Nom', 'Cognoms', 'Correu', 'Talla', 'Notes', 'Telèfon'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['unknown-column', 'Telèfon'],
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

describe('column names as the club writes them', () => {
  const mapping = parseMappingFile({
    columns: {
      Nombre: 'first_name',
      Apellido: 'last_name',
      'Correo electronico': 'email',
      Nacionalidad: { field: 'clothing_size' },
      'Respondió encuesta necesidades?': 'ignore',
    },
  });

  it('match with or without accents, in any case, with extra or trailing spaces', () => {
    const headers = [
      'NOMBRE',
      ' apellido',
      'Correo   electrónico',
      'Nacionalidad ',
      'respondio encuesta necesidades? ',
    ];
    const { columns, problems, skipped } = resolveMapping(
      mapping,
      headers,
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems).toEqual([]);
    expect(skipped).toEqual([]);
    expect(columns.map((column) => column.header)).toEqual(headers.slice(0, 4));
    expect(ignoredHeaders(mapping, headers)).toEqual(['respondio encuesta necesidades? ']);
    expect(fileHeaderFor(mapping, headers, 'email')).toBe('Correo   electrónico');
  });

  it('match through invisible characters', () => {
    expect(headerKey('\uFEFFCorreo electrónico\u200B')).toBe(headerKey('correo electronico'));
  });

  it('skips a mapped answer, entity or ignored column the file lacks, and says which', () => {
    const withEntity = parseMappingFile({
      columns: { ...mapping.columns, Entitat: 'reference_entity' },
    });
    const { problems, skipped, columns } = resolveMapping(
      withEntity,
      ['Nombre', 'Apellido', 'Correo electrónico'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems).toEqual([]);
    expect(skipped).toEqual([{ header: 'Nacionalidad' }, { header: 'Entitat' }]);
    expect(columns).toHaveLength(3);
  });

  it('still stops when her address or a name column is missing, once per column', () => {
    const { problems } = resolveMapping(
      mapping,
      ['Nombre', 'Nacionalidad'],
      TEST_LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems.map((problem) => [problem.code, problem.subject])).toEqual([
      ['missing-column', 'Apellido'],
      ['missing-column', 'Correo electronico'],
    ]);
  });

  it('refuses a mapping that names one column twice', () => {
    expect(() =>
      parseMappingFile({
        columns: { 'Correo electronico': 'email', 'correo electrónico ': 'ignore' },
      }),
    ).toThrow('name the same column');
  });
});
