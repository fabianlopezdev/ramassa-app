/**
 * The club's mapping (RAPP-1068) resolves against the column names of its
 * registrations sheet, written the ways the sheet has used. Column names only:
 * no row of the real file is read here.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping } from '../lib/mapping';
import { EVERY_PERMISSION, TEST_LAYOUT, testField } from '../lib/testing';

const NATIONALITY = testField({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  systemKey: 'nationality',
  type: 'country',
  privacy: 'personal',
});
const LAYOUT = { ...TEST_LAYOUT, fields: [...TEST_LAYOUT.fields, NATIONALITY] };
const mapping = parseMappingFile(
  JSON.parse(readFileSync(join(import.meta.dir, 'mapping-ramassa-inscripcions.json'), 'utf8')),
);

describe('the club mapping', () => {
  it("loads names, address and nationality from the club's sheet and ignores the rest", () => {
    const headers = [
      'Nombre',
      'Apellido',
      'DNI/NIE/PASAPORTE',
      'Nacionalidad',
      'fecha de nacimiento',
      'Correo electronico',
      'Autorizació entregada?',
      'Activa',
      'Respondió encuesta necesidades?',
      '(column 10)',
    ];
    const { columns, problems, skipped } = resolveMapping(
      mapping,
      headers,
      LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems).toEqual([]);
    expect(skipped).toEqual([]);
    expect(
      columns.map((column) => (column.kind === 'field' ? column.field.systemKey : column.target)),
    ).toEqual(['first_name', 'last_name', 'nationality', 'email']);
  });

  it('takes a new file with the accented heading and only some columns', () => {
    const { problems, skipped } = resolveMapping(
      mapping,
      ['Nombre', 'Apellido', 'Correo electrónico'],
      LAYOUT,
      EVERY_PERMISSION,
    );
    expect(problems).toEqual([]);
    expect(skipped).toEqual([{ header: 'Nacionalidad' }]);
  });
});
