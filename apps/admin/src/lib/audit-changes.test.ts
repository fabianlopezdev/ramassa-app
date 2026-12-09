import { describe, expect, test } from 'bun:test';
import { auditElementName, describeAuditChanges } from './audit-changes';

const FIELD_ID = '10030000-0000-4000-8300-000000000001';
const FORM_ID = '10030000-0000-4000-8300-000000000002';
const SCREEN_ID = '10030000-0000-4000-8300-000000000003';
const PLACEMENT_ID = '10030000-0000-4000-8300-000000000004';
const RESPONSE_ID = '10030000-0000-4000-8300-000000000005';

const catalog = (labelKey: string) => ({ kind: 'catalog', labelKey }) as const;

/** The keys of the lines, and of the raw view, of one row. */
function keysOf(changes: Record<string, unknown>) {
  const { lines, rest } = describeAuditChanges(changes);
  return { lines: lines.map((line) => line.key), rest: Object.keys(rest) };
}

describe('audit changes as readable lines (RAPP-1003)', () => {
  test('an encrypted value gives no line and stays out of the raw view', () => {
    expect(describeAuditChanges({ value_encrypted: 'c2VjcmV0' })).toEqual({ lines: [], rest: {} });
  });

  test('a role change reads as one diff line', () => {
    expect(describeAuditChanges({ from: 'staff', to: 'admin' })).toEqual({
      lines: [
        {
          kind: 'diff',
          key: '',
          label: { kind: 'none' },
          old: { kind: 'raw', text: 'staff' },
          new: { kind: 'raw', text: 'admin' },
        },
      ],
      rest: {},
    });
  });

  test('an old and new value reads as a diff line', () => {
    expect(describeAuditChanges({ is_test_account: { new: false, old: true } })).toEqual({
      lines: [
        {
          kind: 'diff',
          key: 'is_test_account',
          label: catalog('admin:auditFields.is_test_account'),
          old: { kind: 'yesNo', value: true },
          new: { kind: 'yesNo', value: false },
        },
      ],
      rest: {},
    });
  });

  test('a protected profile field says only that it changed', () => {
    expect(describeAuditChanges({ [FIELD_ID]: { changed: true } }, new Set([FIELD_ID]))).toEqual({
      lines: [{ kind: 'protected', key: FIELD_ID, label: { kind: 'field', key: FIELD_ID } }],
      rest: {},
    });
  });

  test('a profile field without a label in the row never shows its id', () => {
    expect(keysOf({ [FIELD_ID]: { old: 'A', new: 'B' } })).toEqual({
      lines: [],
      rest: [FIELD_ID],
    });
  });

  test('a consent change reads as two lines', () => {
    expect(describeAuditChanges({ consent: 'photos', granted: true }).lines).toEqual([
      {
        kind: 'value',
        key: 'consent',
        label: catalog('admin:auditFields.consent'),
        value: { kind: 'text', text: 'photos' },
      },
      {
        kind: 'value',
        key: 'granted',
        label: catalog('admin:auditFields.granted'),
        value: { kind: 'yesNo', value: true },
      },
    ]);
  });

  test('a form publish reads its version, correction and players asked; the season id stays raw', () => {
    const { lines, rest } = describeAuditChanges({
      asked: 12,
      season: FORM_ID,
      version: 2,
      is_correction: false,
    });
    expect(lines.map((line) => [line.key, line.kind === 'value' ? line.value : null])).toEqual([
      ['asked', { kind: 'number', value: 12 }],
      ['version', { kind: 'number', value: 2 }],
      ['is_correction', { kind: 'yesNo', value: false }],
    ]);
    expect(rest).toEqual({ season: FORM_ID });
  });

  test('a form created reads every setting by its label and code', () => {
    const { lines, rest } = describeAuditChanges({
      kind: 'survey',
      name: { ca: 'Enquesta de final de temporada' },
      audience: 'chosen',
      deadline: '2026-12-20',
      filled_by: 'player',
      mandatory: 'optional',
      repeats_each_season: false,
    });
    expect(rest).toEqual({});
    expect(lines.map((line) => [line.key, line.kind === 'value' ? line.value : null])).toEqual([
      ['kind', { kind: 'code', labelKey: 'admin:auditTargetTypes.survey' }],
      ['name', { kind: 'localized', text: { ca: 'Enquesta de final de temporada' } }],
      ['audience', { kind: 'code', labelKey: 'settings:customForms.audienceOption.chosen' }],
      ['deadline', { kind: 'date', value: '2026-12-20' }],
      ['filled_by', { kind: 'code', labelKey: 'settings:customForms.filler.player' }],
      ['mandatory', { kind: 'code', labelKey: 'settings:customForms.level.optional' }],
      ['repeats_each_season', { kind: 'yesNo', value: false }],
    ]);
  });

  test('a notification sent to a custom group reads its audience and recipients', () => {
    const { lines, rest } = describeAuditChanges({
      template_id: null,
      audience_kind: 'custom_group',
      recipient_count: 1,
    });
    expect(lines).toEqual([
      {
        kind: 'value',
        key: 'audience_kind',
        label: catalog('notifications:audienceTitle'),
        value: { kind: 'code', labelKey: 'notifications:audienceCustomGroup' },
      },
      {
        kind: 'value',
        key: 'recipient_count',
        label: catalog('admin:auditFields.recipient_count'),
        value: { kind: 'number', value: 1 },
      },
    ]);
    expect(rest).toEqual({ template_id: null });
  });

  test('a form screen edit reads its title and intro; its texts stay raw', () => {
    expect(
      keysOf({
        intro: null,
        texts: { help: { ca: 'Ajuda' } },
        title: { ca: 'Dades de contacte', es: 'Datos de contacto' },
        created: false,
      }),
    ).toEqual({ lines: ['intro', 'title', 'created'], rest: ['texts'] });
  });

  test('a field placed on a form shows its surface; every id stays raw', () => {
    const { lines, rest } = describeAuditChanges({
      screen: SCREEN_ID,
      surface: 'custom_form',
      custom_form: FORM_ID,
      placement_id: PLACEMENT_ID,
    });
    expect(lines).toEqual([
      {
        kind: 'value',
        key: 'surface',
        label: catalog('admin:auditFields.surface'),
        value: { kind: 'code', labelKey: 'admin:auditTargetTypes.custom_form' },
      },
    ]);
    expect(Object.keys(rest)).toEqual(['screen', 'custom_form', 'placement_id']);
  });

  test('ids, unknown keys, unknown codes and lists never become lines', () => {
    expect(
      keysOf({
        response_id: RESPONSE_ID,
        form_id: FORM_ID,
        field: FIELD_ID,
        after_screen: 'season',
        screens: ['a', 'b'],
        kind: 'quiz',
        title: FORM_ID,
        values: ['yes'],
      }),
    ).toEqual({
      lines: [],
      rest: [
        'response_id',
        'form_id',
        'field',
        'after_screen',
        'screens',
        'kind',
        'title',
        'values',
      ],
    });
  });

  test('nested objects go to the raw view without encrypted keys', () => {
    expect(
      describeAuditChanges({ texts: { body: 'Hola', note_encrypted: 'eA==' }, reason: null }),
    ).toEqual({
      lines: [
        {
          kind: 'value',
          key: 'reason',
          label: catalog('admin:auditFields.reason'),
          value: { kind: 'empty' },
        },
      ],
      rest: { texts: { body: 'Hola' } },
    });
  });

  test('empty or missing changes give nothing', () => {
    expect(describeAuditChanges({})).toEqual({ lines: [], rest: {} });
    expect(describeAuditChanges(null)).toEqual({ lines: [], rest: {} });
  });
});

describe('a name for the element from its changes (RAPP-1003)', () => {
  test('a screen reads its title, a test state its name', () => {
    expect(auditElementName({ title: { ca: 'Benvinguda' }, created: true })).toEqual({
      kind: 'localized',
      text: { ca: 'Benvinguda' },
    });
    expect(auditElementName({ name: 'Jugadora nova' })).toEqual({
      kind: 'text',
      text: 'Jugadora nova',
    });
  });

  test('a notification or a field with nothing to name stays without a name', () => {
    expect(
      auditElementName({ template_id: null, audience_kind: 'custom_group', recipient_count: 1 }),
    ).toBeNull();
    expect(auditElementName({ screen: SCREEN_ID, surface: 'custom_form' })).toBeNull();
    expect(auditElementName(null)).toBeNull();
  });
});
