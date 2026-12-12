/**
 * Who handles mentoring requests (RAPP-1045), as the screens see it. The
 * database applies the same rules (`private.may_handle_mentoring_request`,
 * `private.limited_to_test_players`); these only decide what a screen shows,
 * never what a person may do.
 *
 * A coordinator holds `mentoring.manage`: every request, and she assigns them.
 * A mentor holds `mentoring.manage_assigned`: the requests assigned to her.
 */

import {
  BUILTIN_PRESET_DEFAULTS,
  ONBOARDING_DESIGN_PERMISSIONS,
  type PermissionCode,
} from './catalog';

const MENTOR_PERMISSIONS: ReadonlySet<PermissionCode> = new Set(BUILTIN_PRESET_DEFAULTS.mentor);

/** The permissions that never open a real player's rows: the narrow profiles. */
const NARROW_PERMISSIONS: ReadonlySet<PermissionCode> = new Set([
  ...ONBOARDING_DESIGN_PERMISSIONS,
  ...BUILTIN_PRESET_DEFAULTS.mentor,
]);

function holdsOnly(
  permissions: ReadonlySet<PermissionCode>,
  allowed: ReadonlySet<PermissionCode>,
): boolean {
  const codes = [...permissions];
  return codes.length > 0 && codes.every((code) => allowed.has(code));
}

/** The mentoring queue opens for a coordinator and for a mentor. */
export function canHandleMentoring(permissions: ReadonlySet<PermissionCode>): boolean {
  return permissions.has('mentoring.manage') || permissions.has('mentoring.manage_assigned');
}

/** Only a coordinator gives a request to someone. */
export function canAssignMentoring(permissions: ReadonlySet<PermissionCode>): boolean {
  return permissions.has('mentoring.manage');
}

/** True for a person whose only access is the mentor's own requests. */
export function isLimitedToAssignedMentoring(permissions: ReadonlySet<PermissionCode>): boolean {
  return holdsOnly(permissions, MENTOR_PERMISSIONS);
}

/**
 * True for a person who reads no real player's rows: every permission she
 * holds is a narrow one (the onboarding design pair, the mentor's own
 * requests). The database's `private.limited_to_test_players` says the same.
 */
export function readsNoRealPlayer(permissions: ReadonlySet<PermissionCode>): boolean {
  return holdsOnly(permissions, NARROW_PERMISSIONS);
}
