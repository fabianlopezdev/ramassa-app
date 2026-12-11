import { describe, expect, test } from 'bun:test';
import {
  BUILTIN_PRESET_DEFAULTS,
  isShownPreset,
  PERMISSION_CATALOG,
  type PermissionCode,
} from './catalog';
import {
  fetchTeamAccess,
  membersUsingPreset,
  permissionsByArea,
  presetWithinReach,
  shownPermissionsByArea,
  summarizeAccess,
  teamAccessErrorKey,
  type PermissionPreset,
  type TeamMemberAccess,
} from './team-access';

const coach: PermissionPreset = {
  id: '29000000-0000-4000-8000-000000000001',
  builtinKey: 'coach',
  name: null,
  permissions: new Set(BUILTIN_PRESET_DEFAULTS.coach),
};

const member = (presetId: string | null, codes: readonly PermissionCode[]): TeamMemberAccess => ({
  profileId: '5eed0000-0000-4000-8000-000000000002',
  presetId,
  permissions: new Set(codes),
});

describe('summarizeAccess', () => {
  test('toggles equal to the preset read as the preset', () => {
    expect(summarizeAccess(member(coach.id, BUILTIN_PRESET_DEFAULTS.coach), [coach])).toEqual({
      kind: 'preset',
      preset: coach,
      adjusted: false,
    });
  });

  test('one toggle more reads as adjusted', () => {
    const summary = summarizeAccess(
      member(coach.id, [...BUILTIN_PRESET_DEFAULTS.coach, 'feedback.view']),
      [coach],
    );
    expect(summary).toMatchObject({ kind: 'preset', adjusted: true });
  });

  test('one toggle fewer reads as adjusted too', () => {
    const summary = summarizeAccess(member(coach.id, ['participants.view']), [coach]);
    expect(summary).toMatchObject({ kind: 'preset', adjusted: true });
  });

  test('no preset, or a deleted one, reads as custom', () => {
    expect(summarizeAccess(member(null, []), [coach])).toEqual({ kind: 'custom' });
    expect(summarizeAccess(member('29000000-0000-4000-8000-0000000000ff', []), [coach])).toEqual({
      kind: 'custom',
    });
  });
});

test('membersUsingPreset finds the people whose last applied preset it is', () => {
  const users = membersUsingPreset(coach.id, [member(coach.id, []), member(null, [])]);
  expect(users).toHaveLength(1);
});

test('the toggle lists draw no entities area while the entities wait (RAPP-997)', () => {
  expect(shownPermissionsByArea().map(({ area }) => area)).not.toContain('entities');
});

test('a preset keeps the entity permissions the toggle lists do not draw (RAPP-997)', () => {
  const keptUnheld = presetWithinReach(
    new Set<PermissionCode>(['entities.manage']),
    { permissions: new Set<PermissionCode>() },
    () => false,
  );
  expect(keptUnheld.has('entities.manage')).toBe(true);
  const appliedByAdmin = presetWithinReach(
    new Set<PermissionCode>(),
    { permissions: new Set<PermissionCode>(['entities.manage', 'referrals.manage']) },
    () => true,
  );
  expect([...appliedByAdmin].sort()).toEqual(['entities.manage', 'referrals.manage']);
});

test('permissionsByArea lists every permission once, in catalog order', () => {
  const codes = permissionsByArea().flatMap((group) => group.codes);
  expect(codes).toEqual(PERMISSION_CATALOG.map(({ code }) => code));
});

test('Equip tècnic shows Coach, Staff, Admin and the club profiles, never the design profile (RAPP-1046)', () => {
  expect(isShownPreset('coach')).toBe(true);
  expect(isShownPreset('staff')).toBe(true);
  expect(isShownPreset('admin')).toBe(true);
  expect(isShownPreset(null)).toBe(true);
  expect(isShownPreset('onboarding_design')).toBe(false);
  // Hidden from the lists only: the catalog keeps its defaults for the database.
  expect(BUILTIN_PRESET_DEFAULTS.onboarding_design).toEqual([
    'test_players.manage',
    'onboarding.design',
  ]);
});

describe('fetchTeamAccess', () => {
  function clientWith(tables: Record<string, unknown[]>) {
    return {
      from: (table: string) => ({
        select: async () => ({ data: tables[table] ?? [], error: null }),
      }),
    } as never;
  }

  test("joins presets, their permissions, and each member's toggles", async () => {
    const result = await fetchTeamAccess(
      clientWith({
        permission_presets: [
          { id: '29000000-0000-4000-8000-000000000009', builtin_key: null, name: 'Material' },
          { id: coach.id, builtin_key: 'coach', name: null },
        ],
        permission_preset_permissions: [
          { preset_id: coach.id, permission_code: 'attendance.mark' },
        ],
        team_member_access: [
          { profile_id: '5eed0000-0000-4000-8000-000000000002', preset_id: coach.id },
        ],
        team_member_permissions: [
          {
            profile_id: '5eed0000-0000-4000-8000-000000000002',
            permission_code: 'attendance.mark',
          },
          { profile_id: '5eed0000-0000-4000-8000-000000000002', permission_code: 'feedback.view' },
        ],
      }),
    );
    expect(result.presets.map((preset) => preset.builtinKey ?? preset.name)).toEqual([
      'coach',
      'Material',
    ]);
    expect([...result.presets[0]!.permissions]).toEqual(['attendance.mark']);
    expect(result.members).toHaveLength(1);
    expect([...result.members[0]!.permissions].sort()).toEqual([
      'attendance.mark',
      'feedback.view',
    ]);
    expect(result.members[0]!.presetId).toBe(coach.id);
  });

  test('the design profile leaves every team list, and the person who holds it reads as custom (RAPP-1046)', async () => {
    const design = '29000000-0000-4000-8000-000000000004';
    const holder = '5eed0000-0000-4000-8000-000000000003';
    const result = await fetchTeamAccess(
      clientWith({
        permission_presets: [
          { id: design, builtin_key: 'onboarding_design', name: null },
          { id: coach.id, builtin_key: 'coach', name: null },
          { id: '29000000-0000-4000-8000-000000000009', builtin_key: null, name: 'Material' },
        ],
        permission_preset_permissions: [
          { preset_id: design, permission_code: 'onboarding.design' },
          { preset_id: design, permission_code: 'test_players.manage' },
        ],
        team_member_access: [{ profile_id: holder, preset_id: design }],
        team_member_permissions: [
          { profile_id: holder, permission_code: 'onboarding.design' },
          { profile_id: holder, permission_code: 'test_players.manage' },
        ],
      }),
    );
    expect(result.presets.map((preset) => preset.builtinKey ?? preset.name)).toEqual([
      'coach',
      'Material',
    ]);
    const [member] = result.members;
    expect(member?.presetId).toBeNull();
    expect([...(member?.permissions ?? [])].sort()).toEqual([
      'onboarding.design',
      'test_players.manage',
    ]);
    expect(summarizeAccess(member!, result.presets)).toEqual({ kind: 'custom' });
  });

  test('a database error becomes DB-1', async () => {
    const client = {
      from: () => ({ select: async () => ({ data: null, error: { message: 'denied' } }) }),
    } as never;
    await expect(fetchTeamAccess(client)).rejects.toMatchObject({ code: 'DB-1' });
  });
});

test('each refusal from the database gets its own sentence', () => {
  expect(teamAccessErrorKey(new Error('PERMISSIONS/LAST_TEAM_MANAGER'))).toBe(
    'team.errorLastManager',
  );
  expect(teamAccessErrorKey(new Error('at least one team.manage holder'))).toBe(
    'team.errorLastManager',
  );
  expect(teamAccessErrorKey(new Error('PERMISSIONS/NOT_HELD'))).toBe('team.errorNotHeld');
  expect(teamAccessErrorKey(new Error('PERMISSIONS/BUILTIN_PRESET'))).toBe('team.errorBuiltIn');
  expect(teamAccessErrorKey(new Error('PERMISSIONS/PRESET_NAME_REQUIRED'))).toBe(
    'team.errorPresetName',
  );
  expect(teamAccessErrorKey('something else')).toBe('actionError');
});

test('using a preset changes only the toggles the reader holds', () => {
  const current = new Set<PermissionCode>(['attendance.mark', 'team.manage']);
  const preset = { permissions: new Set<PermissionCode>(['participants.view']) };
  const holds = (code: PermissionCode) => code !== 'team.manage';
  expect([...presetWithinReach(current, preset, holds)].sort()).toEqual([
    'participants.view',
    'team.manage',
  ]);
});
