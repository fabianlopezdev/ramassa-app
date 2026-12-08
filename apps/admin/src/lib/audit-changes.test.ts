import { describe, expect, test } from 'bun:test';
import { describeAuditChanges } from './audit-changes';

const FIELD_ID = '10030000-0000-4000-8300-000000000001';

describe('audit changes as readable lines (RAPP-1003)', () => {
  test('an encrypted value gives no line and stays out of the raw view', () => {
    expect(describeAuditChanges({ value_encrypted: 'c2VjcmV0' })).toEqual({ lines: [], rest: {} });
  });

  test('a role change reads as one diff line', () => {
    expect(describeAuditChanges({ from: 'staff', to: 'admin' })).toEqual({
      lines: [{ kind: 'diff', key: '', old: 'staff', new: 'admin' }],
      rest: {},
    });
  });

  test('an old and new value reads as a diff line', () => {
    expect(describeAuditChanges({ is_test_account: { new: false, old: true } })).toEqual({
      lines: [{ kind: 'diff', key: 'is_test_account', old: true, new: false }],
      rest: {},
    });
  });

  test('a protected field says only that it changed', () => {
    expect(describeAuditChanges({ [FIELD_ID]: { changed: true } })).toEqual({
      lines: [{ kind: 'protected', key: FIELD_ID }],
      rest: {},
    });
  });

  test('plain values read as value lines', () => {
    expect(describeAuditChanges({ consent: 'photos', granted: true })).toEqual({
      lines: [
        { kind: 'value', key: 'consent', value: 'photos' },
        { kind: 'value', key: 'granted', value: true },
      ],
      rest: {},
    });
  });

  test('localized text reads as a value line', () => {
    expect(describeAuditChanges({ title: { ca: 'Benvinguda', es: 'Bienvenida' } })).toEqual({
      lines: [{ kind: 'value', key: 'title', value: { ca: 'Benvinguda', es: 'Bienvenida' } }],
      rest: {},
    });
  });

  test('arrays and nested objects go to the raw view, without encrypted keys', () => {
    expect(
      describeAuditChanges({
        screens: ['a', 'b'],
        texts: { body: 'Hola', note_encrypted: 'eA==' },
        reason: null,
      }),
    ).toEqual({
      lines: [{ kind: 'value', key: 'reason', value: null }],
      rest: { screens: ['a', 'b'], texts: { body: 'Hola' } },
    });
  });

  test('empty or missing changes give nothing', () => {
    expect(describeAuditChanges({})).toEqual({ lines: [], rest: {} });
    expect(describeAuditChanges(null)).toEqual({ lines: [], rest: {} });
  });
});
