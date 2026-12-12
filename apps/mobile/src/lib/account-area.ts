/**
 * Which part of the app a signed-in person may use (RAPP-232), decided from her
 * account type, never from the absence of one.
 *
 *   player      the five player tabs
 *   team        the team screens her permissions open (staff and admins)
 *   entity      a partner-entity contact: the portal stays on the web for now
 *   onboarding  a player whose profile is not complete yet (never a team
 *               member or an entity contact, RAPP-1061)
 *   resolving   the first profile lookup after signing in is still running
 *   unresolved  the account could not be checked and nothing is remembered:
 *               a retry screen, never the player tabs
 *
 * The area and a team member's permissions are remembered per user on the
 * device, so an offline cold start still opens the right screens (attendance is
 * taken offline). That memory is a navigation hint only: every read and write
 * still crosses the database's permission checks.
 */
import type { PermissionCode } from '@ramassa/shared/permissions';
import { canHandleMentoring, PERMISSION_CATALOG } from '@ramassa/shared/permissions';
import type { AppRole } from '@ramassa/shared/schemas';
import { contentKinds, teamAreas, teamHome } from './team-shell';

export type AccountArea = 'player' | 'team' | 'entity' | 'onboarding' | 'resolving' | 'unresolved';

type RememberedArea = Extract<AccountArea, 'player' | 'team' | 'entity'>;

export interface RememberedAccount {
  readonly area: RememberedArea;
  readonly permissions: ReadonlySet<PermissionCode>;
  /**
   * Her second factor was waived (a staging test account, RAPP-628), so the
   * moment after the email code does not show the authenticator step.
   */
  readonly secondFactorWaived?: boolean;
}

export interface AccountAreaStorage {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): unknown;
}

const ACCOUNT_AREA_CACHE_PREFIX = 'ramassa.account-area.v1';
const KNOWN_CODES = new Set<string>(PERMISSION_CATALOG.map(({ code }) => code));

const cacheKey = (userId: string) => `${ACCOUNT_AREA_CACHE_PREFIX}:${userId}`;

export function areaForRole(role: AppRole): RememberedArea {
  if (role === 'staff' || role === 'admin') return 'team';
  if (role === 'entity') return 'entity';
  return 'player';
}

export function resolveAccountArea(input: {
  readonly role: AppRole | null;
  readonly needsOnboarding: boolean;
  readonly isResolvingProfile?: boolean;
  readonly remembered: RememberedAccount | null;
}): AccountArea {
  // A team member or an entity contact goes to her own area before the
  // Onboarding is considered (RAPP-1061): the Onboarding is the player's.
  const roleArea = input.role === null ? null : areaForRole(input.role);
  if (roleArea === 'team' || roleArea === 'entity') return roleArea;
  if (input.needsOnboarding) return 'onboarding';
  if (roleArea !== null) return roleArea;
  if (input.remembered !== null) return input.remembered.area;
  return input.isResolvingProfile === true ? 'resolving' : 'unresolved';
}

/**
 * Whether her screens wait on the authenticator screen (RAPP-233, RAPP-410).
 * A team member or entity contact without an `aal2` session waits. So does a
 * session whose live role is not known yet but whose area this device
 * remembers (RAPP-430): right after the email code that area is already
 * known, and without this the shell mounted on the weaker session and its
 * queries kept the empty answers the database gives it. A staging test
 * account whose second factor is waived (RAPP-628) never waits: the database
 * lets her session in at aal1.
 */
export function awaitsSecondFactor(input: {
  readonly area: AccountArea;
  readonly role: AppRole | null;
  readonly needsSecondFactor: boolean;
  readonly assurance: 'aal1' | 'aal2' | null;
  /** The live waiver once the role is known, the remembered one before. */
  readonly secondFactorWaived?: boolean;
}): boolean {
  if (input.area !== 'team' && input.area !== 'entity') return false;
  return (
    input.needsSecondFactor ||
    (input.role === null && input.assurance !== 'aal2' && input.secondFactorWaived !== true)
  );
}

export function rememberAccount(
  storage: AccountAreaStorage,
  userId: string,
  account: RememberedAccount,
): void {
  storage.set(
    cacheKey(userId),
    JSON.stringify({
      area: account.area,
      permissions: [...account.permissions],
      ...(account.secondFactorWaived === true ? { secondFactorWaived: true } : {}),
    }),
  );
}

export function readRememberedAccount(
  storage: AccountAreaStorage,
  userId: string,
): RememberedAccount | null {
  const raw = storage.getString(cacheKey(userId));
  if (raw === undefined) return null;
  try {
    const parsed = JSON.parse(raw) as {
      area?: unknown;
      permissions?: unknown;
      secondFactorWaived?: unknown;
    };
    if (parsed.area !== 'player' && parsed.area !== 'team' && parsed.area !== 'entity') {
      return null;
    }
    const permissions = Array.isArray(parsed.permissions)
      ? parsed.permissions.filter(
          (code): code is PermissionCode => typeof code === 'string' && KNOWN_CODES.has(code),
        )
      : [];
    return {
      area: parsed.area,
      permissions: new Set(permissions),
      ...(parsed.secondFactorWaived === true ? { secondFactorWaived: true } : {}),
    };
  } catch {
    return null;
  }
}

export function forgetAccount(storage: AccountAreaStorage, userId: string): void {
  storage.remove(cacheKey(userId));
}

/** The team screens a set of permissions opens in this phase (RAPP-232). */
export function teamScreens(permissions: ReadonlySet<PermissionCode>): {
  readonly attendance: boolean;
  readonly participants: boolean;
  readonly content: boolean;
  readonly announcements: boolean;
  readonly events: boolean;
  readonly eventCategories: boolean;
  readonly knowledge: boolean;
  readonly services: boolean;
  readonly serviceCategories: boolean;
  readonly serviceReviews: boolean;
  readonly forumModeration: boolean;
  readonly galleryModeration: boolean;
  readonly feedback: boolean;
  readonly notifications: boolean;
  readonly surveys: boolean;
  readonly surveyEditor: boolean;
  readonly surveyResults: boolean;
  readonly entities: boolean;
  readonly documents: boolean;
  readonly organization: boolean;
  readonly dataExports: boolean;
  readonly auditLog: boolean;
  readonly staff: boolean;
  readonly impact: boolean;
  readonly mentoring: boolean;
  readonly incidents: boolean;
  readonly messages: boolean;
  readonly stock: boolean;
  readonly arrivals: boolean;
  readonly counts: boolean;
  readonly checkouts: boolean;
  readonly items: boolean;
} {
  return {
    attendance: permissions.has('attendance.mark') || permissions.has('attendance.reports'),
    participants: permissions.has('participants.view'),
    content: teamAreas(permissions).includes('content'),
    announcements: contentKinds(permissions).includes('announcements'),
    events: contentKinds(permissions).includes('events'),
    eventCategories: permissions.has('events.edit'),
    knowledge: contentKinds(permissions).includes('knowledge'),
    services: contentKinds(permissions).includes('services'),
    serviceCategories: permissions.has('services.edit'),
    serviceReviews: permissions.has('services.review'),
    forumModeration: permissions.has('forum.moderate'),
    galleryModeration: permissions.has('gallery.moderate'),
    feedback: permissions.has('feedback.view'),
    notifications: permissions.has('notifications.send'),
    surveys: permissions.has('surveys.manage') || permissions.has('surveys.results'),
    surveyEditor: permissions.has('surveys.manage'),
    surveyResults: permissions.has('surveys.results'),
    entities: permissions.has('entities.manage'),
    documents: permissions.has('settings.documents'),
    organization: permissions.has('settings.organization') || permissions.has('settings.branding'),
    dataExports:
      permissions.has('export.participants') ||
      permissions.has('export.participants_sensitive') ||
      permissions.has('export.attendance') ||
      permissions.has('export.events'),
    auditLog: permissions.has('audit.view'),
    staff: permissions.has('team.manage'),
    impact: permissions.has('impact.view'),
    // A coordinator, or a mentor with her own requests (RAPP-1045).
    mentoring: canHandleMentoring(permissions),
    // The incidents players report (RAPP-973): their own permission, and only it.
    incidents: permissions.has('incidents.manage'),
    messages: permissions.has('messages.inbox'),
    stock: teamAreas(permissions).includes('stock'),
    arrivals: permissions.has('equipment.receive'),
    counts: permissions.has('equipment.count'),
    checkouts: permissions.has('equipment.receive') || permissions.has('equipment.count'),
    items: permissions.has('equipment.items'),
  };
}

/**
 * Where an area starts. `/` is the player home; for any other area the layout
 * redirects there explicitly, because the router's own fallback for an
 * unavailable `/` picks a screen by its own order (RAPP-232). A team member's
 * start depends on the screen too: large buttons on a phone with one or two
 * areas, otherwise her first area (RAPP-245).
 */
export function areaHome(
  area: AccountArea,
  permissions: ReadonlySet<PermissionCode>,
  width: number,
):
  | '/home'
  | '/today'
  | '/participants'
  | '/content'
  | '/messages'
  | '/more'
  | '/team-home'
  | '/entity-home'
  | '/account-unresolved'
  | null {
  if (area === 'team') return teamHome(permissions, width);
  if (area === 'entity') return '/entity-home';
  if (area === 'unresolved') return '/account-unresolved';
  return null;
}
