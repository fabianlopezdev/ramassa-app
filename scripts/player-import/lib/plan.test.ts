import { describe, expect, it } from 'bun:test';
import { parseMappingFile, resolveMapping } from './mapping';
import { planImport, type ExistingInvites } from './plan';
import {
  CLOTHING,
  ENTITY,
  EVERY_PERMISSION,
  HAS_DEPENDENTS,
  NUM_DEPENDENTS,
  TEST_LAYOUT,
  TEST_SYSTEM_FIELDS,
  testRow,
} from './testing';

const HEADERS = ['Nom', 'Cognoms', 'Correu', 'Entitat', 'Temporades', 'Talla', 'Fills', 'Quants'];
const { columns } = resolveMapping(
  parseMappingFile({
    columns: {
      Nom: 'first_name',
      Cognoms: 'last_name',
      Correu: 'email',
      Entitat: 'reference_entity',
      Temporades: 'season_number',
      Talla: { field: 'clothing_size' },
      Fills: { field: 'has_dependents' },
      Quants: { field: 'num_dependents' },
    },
  }),
  HEADERS,
  TEST_LAYOUT,
  EVERY_PERMISSION,
);
const NONE: ExistingInvites = { open: new Set(), accepted: new Set() };

describe('planImport', () => {
  it("builds the dashboard's invitation with her answers by field", () => {
    const plan = planImport(
      [
        testRow(2, {
          Nom: ' Aina ',
          Cognoms: 'Provatest',
          Correu: 'Aina.Provatest@Example.test',
          Entitat: 'Entitat Inventada',
          Temporades: 2,
          Talla: 'm',
          Fills: 'Sí',
          Quants: 2,
        }),
      ],
      columns,
      TEST_SYSTEM_FIELDS,
      NONE,
    );
    expect(plan.refused).toEqual([]);
    expect(plan.invites).toEqual([
      {
        rowNumber: 2,
        payload: {
          email: 'aina.provatest@example.test',
          first_name: 'Aina',
          last_name: 'Provatest',
          reference_entity: 'Entitat Inventada',
          referral_id: null,
          is_test_account: false,
          season_number: '2',
          answers: {
            [ENTITY.id]: 'Entitat Inventada',
            [CLOTHING.id]: 'opt-m',
            [HAS_DEPENDENTS.id]: 'opt-yes',
            [NUM_DEPENDENTS.id]: 2,
          },
        },
        answerCount: 4,
      },
    ]);
  });

  it('sends no question choices, so every question stays on Auto ("Només el que falta")', () => {
    const plan = planImport(
      [testRow(2, { Nom: 'A', Cognoms: 'B', Correu: 'a@example.test' })],
      columns,
      TEST_SYSTEM_FIELDS,
      NONE,
    );
    expect(plan.invites[0]?.payload).not.toHaveProperty('question_states');
    expect(plan.invites[0]?.payload.answers).toEqual({});
    expect(plan.invites[0]?.payload.reference_entity).toBeNull();
  });

  it('refuses each kind of bad row with its reason and column', () => {
    const plan = planImport(
      [
        testRow(2, { Nom: 'A', Cognoms: 'B', Correu: 'not-an-address' }),
        testRow(3, { Nom: 'A', Cognoms: '', Correu: 'a3@example.test' }),
        testRow(4, { Nom: 'A', Cognoms: 'B', Correu: 'same@example.test' }),
        testRow(5, { Nom: 'C', Cognoms: 'D', Correu: 'SAME@example.test' }),
        testRow(6, { Nom: 'A', Cognoms: 'B', Correu: 'a6@example.test', Talla: 'XXXL' }),
        testRow(7, { Nom: 'A', Cognoms: 'B', Correu: 'a7@example.test', Fills: 'No', Quants: 2 }),
        testRow(8, { Nom: 'A', Cognoms: 'B', Correu: 'a8@example.test', Temporades: 9 }),
        testRow(9, { Nom: 'A', Cognoms: 'B', Correu: 'open@example.test' }),
        testRow(10, { Nom: 'A', Cognoms: 'B', Correu: 'joined@example.test' }),
        {
          ...testRow(11, { Nom: 'A', Cognoms: 'B', Correu: 'a11@example.test' }),
          hasCellsPastLastColumn: true,
        },
      ],
      columns,
      TEST_SYSTEM_FIELDS,
      { open: new Set(['open@example.test']), accepted: new Set(['joined@example.test']) },
    );
    expect(plan.invites).toEqual([]);
    expect(plan.refused).toEqual([
      { rowNumber: 2, reason: 'bad-email' },
      { rowNumber: 3, reason: 'missing-name' },
      { rowNumber: 4, reason: 'duplicate-in-file' },
      { rowNumber: 5, reason: 'duplicate-in-file' },
      { rowNumber: 6, reason: 'outside-choices', column: 'Talla' },
      { rowNumber: 7, reason: 'follow-up-without-its-answer', column: 'Quants' },
      { rowNumber: 8, reason: 'outside-choices', column: 'Temporades' },
      { rowNumber: 9, reason: 'already-invited' },
      { rowNumber: 10, reason: 'already-joined' },
      { rowNumber: 11, reason: 'cells-past-last-column' },
    ]);
    expect(plan.rowCount).toBe(10);
  });
});
