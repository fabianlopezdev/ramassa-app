import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  AUDIT_ACTION_CODES,
  AUDIT_ACTION_CODES_WITHOUT_FILTER,
  AUDIT_ACTION_GROUPS,
  AUDIT_TARGET_TYPES,
  auditActionGroupLabelKey,
  auditActionLabelKey,
  auditTargetTypeLabelKey,
} from './audit-actions';
import ca from './i18n/locales/ca/admin.json';
import en from './i18n/locales/en/admin.json';
import es from './i18n/locales/es/admin.json';

const CATALOGS = { ca, es, en } as const;
const MIGRATIONS = join(import.meta.dir, '..', '..', 'supabase', 'migrations');

function labelAt(catalog: unknown, dottedKey: string): unknown {
  return dottedKey
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node !== null && typeof node === 'object'
          ? (node as Record<string, unknown>)[part]
          : undefined,
      catalog,
    );
}

/** Every action code a migration writes to audit_log, read from the SQL. */
function codesWrittenByMigrations(): Set<string> {
  const insert =
    /insert\s+into\s+(?:public\.)?audit_log\s*\(([^)]*)\)\s*(values|select)([\s\S]*?);/gi;
  const codes = new Set<string>();
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith('.sql'))) {
    const sql = readFileSync(join(MIGRATIONS, file), 'utf8');
    for (const statement of sql.matchAll(insert)) {
      for (const literal of (statement[3] ?? '').matchAll(/'([a-z_]+(?:\.[a-z_]+)+)'/g)) {
        if (literal[1] !== undefined) codes.add(literal[1]);
      }
    }
  }
  // Permission names inside the `case` that picks the action of a profile view.
  codes.delete('participants.view_personal');
  codes.delete('participants.view_sensitive');
  // Codes built at runtime ('data_export.' || p_scope, 'walk_in.' || p_status,
  // p_action of private.erase_participant_records), and the media worker's own row.
  for (const code of [
    'data_export.default',
    'data_export.full',
    'walk_in.confirmed',
    'walk_in.merged',
    'profile.delete',
    'profile.delete_test_player',
    'profile.media_purged',
  ])
    codes.add(code);
  return codes;
}

describe('audit action catalog (RAPP-1003)', () => {
  test('every code is listed once', () => {
    expect(new Set(AUDIT_ACTION_CODES).size).toBe(AUDIT_ACTION_CODES.length);
  });

  test('entity codes stay out of the filter groups', () => {
    const grouped = AUDIT_ACTION_GROUPS.flatMap((group) => group.codes as readonly string[]);
    for (const code of AUDIT_ACTION_CODES_WITHOUT_FILTER) expect(grouped).not.toContain(code);
  });

  for (const [language, catalog] of Object.entries(CATALOGS)) {
    test(`every action, group and target type has a ${language} label`, () => {
      const missing = [
        ...AUDIT_ACTION_CODES.map(auditActionLabelKey),
        ...AUDIT_ACTION_GROUPS.map((group) => auditActionGroupLabelKey(group.key)),
        ...AUDIT_TARGET_TYPES.map(auditTargetTypeLabelKey),
      ].filter((key) => {
        const label = labelAt(catalog, key);
        return typeof label !== 'string' || label.trim() === '';
      });
      expect(missing).toEqual([]);
    });
  }

  test('every code a migration writes has a label', () => {
    const known = new Set(AUDIT_ACTION_CODES);
    const unknown = [...codesWrittenByMigrations()].filter((code) => !known.has(code)).sort();
    expect(unknown).toEqual([]);
  });
});
