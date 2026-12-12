/**
 * Where the onboarding design role may go in the admin (RAPP-615).
 *
 * A person whose only access is `onboarding.design` and `test_players.manage`
 * reaches the onboarding page, the two legal forms (RAPP-694, their own
 * boards since RAPP-696), the forms the team creates (RAPP-700) and the surveys
 * (RAPP-929), the entity referral form and its screens (RAPP-965), the
 * suggestions form, the mentoring form and the incident form and their
 * screens (RAPP-939, RAPP-940, RAPP-973), Dades de
 * les jugadores (RAPP-650, its own page since RAPP-654), the test players and
 * her own account page (RAPP-634),
 * and every other admin URL sends her back. This is the screen half: the
 * database refuses her every other read and write on its own
 * (`private.limited_to_test_players`).
 *
 * A pure function, like `resolveRouteAccess`, so the whole URL table is tested
 * without a router.
 *
 * An outside mentor (RAPP-1045) is the other narrow profile: a person whose
 * only access is `mentoring.manage_assigned` reaches the Mentoria page and her
 * own account page, and every other admin URL sends her to Mentoria. The
 * database shows her only the requests assigned to her
 * (`private.may_handle_mentoring_request`) and no real player's rows
 * (`private.limited_to_test_players`).
 */

import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import {
  isLimitedToAssignedMentoring,
  isLimitedToTestPlayers,
  type PermissionCode,
} from '@ramassa/shared/permissions';

export type DesignRoleLanding = '/onboarding' | '/participants' | '/mentoring';

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isTestPlayerPath(pathname: string): boolean {
  const [area, child, ...rest] = pathname.split('/').filter((segment) => segment !== '');
  if (area !== 'participants' || rest.length > 0) return false;
  return child === undefined || child === 'new' || UUID_SEGMENT.test(child);
}

/** Her own account page (RAPP-634): every team member reaches it. */
function isOwnAccountPath(pathname: string): boolean {
  return pathname === '/account' || pathname === '/account/';
}

function isOnboardingPath(pathname: string): boolean {
  return pathname === '/onboarding' || pathname.startsWith('/onboarding/');
}

/**
 * The legal forms (RAPP-696): the authorization and terms drafts she writes,
 * each a board with its screens, and Condicions legals, the page listing
 * every legal form (RAPP-771). The old Textos legals address (RAPP-694)
 * stays open so it forwards her there.
 */
function isLegalPath(pathname: string): boolean {
  return (
    pathname === '/legal' ||
    pathname === '/legal/' ||
    LEGAL_FORM_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))
  );
}

const LEGAL_FORM_PATHS = ['/forms/authorization', '/forms/terms', '/forms/legal'] as const;

/**
 * The forms the team creates (RAPP-700): the list, each form and its screens,
 * and Enquestes, the surveys' list (RAPP-929), whose surveys open as forms.
 */
function isCustomFormPath(pathname: string): boolean {
  return (
    pathname === '/forms/custom' ||
    pathname.startsWith('/forms/custom/') ||
    pathname === '/surveys' ||
    pathname === '/surveys/'
  );
}

/**
 * The entity referral form and its screens (RAPP-965). The referrals an
 * entity sent and every other entity page stay closed to her.
 */
function isReferralFormPath(pathname: string): boolean {
  return pathname === '/entities/referral-form' || pathname.startsWith('/entities/referral-form/');
}

/**
 * The suggestions form (RAPP-939), the mentoring form (RAPP-940) and the
 * incident form (RAPP-973), and their screens. What players send stays closed
 * to her: the suggestions inbox (/feedback), the mentoring queue (/mentoring)
 * and the incidents (/incidents).
 */
function isOnDemandFormPath(pathname: string): boolean {
  return ['/forms/feedback', '/forms/mentoring', '/forms/incidents'].some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );
}

/** The mentoring queue (RAPP-1045). The form players fill in stays closed to her. */
function isMentoringQueuePath(pathname: string): boolean {
  return pathname === '/mentoring' || pathname === '/mentoring/';
}

/** Dades de les jugadores (RAPP-650, RAPP-654) and Dades legals (RAPP-699). */
function isProfileLayoutPath(pathname: string): boolean {
  return ['/profile-layout', '/legal-data'].some(
    (path) => pathname === path || pathname === `${path}/`,
  );
}

export function designRoleLanding(permissions: ReadonlySet<PermissionCode>): DesignRoleLanding {
  if (isLimitedToAssignedMentoring(permissions)) return '/mentoring';
  return permissions.has('onboarding.design') ? '/onboarding' : '/participants';
}

/** Null when the path is open to her (or she is not the design role), else where to go. */
export function designRoleRedirect(
  pathname: string,
  permissions: ReadonlySet<PermissionCode>,
): DesignRoleLanding | null {
  // An outside mentor: her requests and her account (RAPP-1045).
  if (isLimitedToAssignedMentoring(permissions)) {
    return isOwnAccountPath(pathname) || isMentoringQueuePath(pathname)
      ? null
      : designRoleLanding(permissions);
  }
  if (!isLimitedToTestPlayers(permissions)) return null;
  if (isOwnAccountPath(pathname)) return null;
  if (permissions.has('onboarding.design') && isOnboardingPath(pathname)) return null;
  if (permissions.has('onboarding.design') && isLegalPath(pathname)) return null;
  if (permissions.has('onboarding.design') && isCustomFormPath(pathname)) return null;
  // Formulari de les entitats waits for the entities (RAPP-970, RAPP-997).
  if (ENTITIES_ENABLED && permissions.has('onboarding.design') && isReferralFormPath(pathname)) {
    return null;
  }
  if (permissions.has('onboarding.design') && isOnDemandFormPath(pathname)) return null;
  if (permissions.has('onboarding.design') && isProfileLayoutPath(pathname)) return null;
  if (permissions.has('test_players.manage') && isTestPlayerPath(pathname)) return null;
  return designRoleLanding(permissions);
}
