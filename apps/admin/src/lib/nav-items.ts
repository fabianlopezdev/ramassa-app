/**
 * The admin navigation maps (RAPP-16), kept as pure data so the shells' real
 * destinations are directly testable.
 *
 * Why this is its own module: `_staff` and `_entity` are PATHLESS layout routes,
 * so neither contributes a URL segment and two same-named children (both areas
 * legitimately have "messages") would resolve to the same path and collide in
 * the route tree. The entity area is therefore namespaced under `/portal`, and
 * `nav-items.test.ts` asserts the two maps can never overlap again.
 */

import {
  BarChart3,
  BellRing,
  BookOpen,
  BookOpenText,
  Building2,
  CalendarCheck,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  ClipboardPen,
  Database,
  Files,
  FileSignature,
  FolderLock,
  Handshake,
  HeartHandshake,
  House,
  IdCard,
  Images,
  Landmark,
  LayoutDashboard,
  LayoutGrid,
  Lightbulb,
  List,
  ListChecks,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MessagesSquare,
  Scale,
  ScrollText,
  Settings,
  Share2,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Table2,
  Users,
  UsersRound,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import type { PermissionCode } from '@ramassa/shared/permissions';
import { designRoleRedirect } from './design-role-access';

export interface NavItem {
  readonly to: string;
  readonly icon: LucideIcon;
  readonly labelKey: string;
  /**
   * The item shows when the person holds ANY of these (RAPP-231). Absent means
   * every team member: the dashboard. A UX filter only; the database checks
   * every permission again.
   */
  readonly anyPermission?: readonly PermissionCode[];
}

/**
 * The staff menu groups by audience (RAPP-654): the two pages everyone starts
 * from on top, then how players are asked things (Formularis) and what is
 * collected (Dades, RAPP-696), what the players see in their app, what the
 * partner entities use, and how the organization itself is run. The app's
 * group holds the five tabs of the player app (RAPP-999).
 */
export type StaffNavGroupId = 'top' | 'forms' | 'data' | 'app' | 'entities' | 'organisation';

/** A folding row with no page of its own (RAPP-999): Condicions legals and the app's five tabs. */
export type StaffNavParentId = 'legal' | 'home' | 'activities' | 'community' | 'help' | 'contact';

/** One more page that is the same menu entry, shown as a sibling view of it (RAPP-999). */
interface StaffNavView {
  readonly to: string;
  readonly anyPermission?: readonly PermissionCode[];
  /** The view's name in the page's view switch. */
  readonly viewLabelKey: string;
}

export interface StaffNavItem extends NavItem {
  readonly group: StaffNavGroupId;
  /** The row it sits under; absent for a row of its own. */
  readonly parent?: StaffNavParentId;
  /** The name of this entry's own page in the view switch, when it has sibling views. */
  readonly viewLabelKey?: string;
  /** The entry's other views (RAPP-999): the form beside the list. */
  readonly siblingViews?: readonly StaffNavView[];
  /** Hidden while the entities wait for production (RAPP-970, RAPP-997). */
  readonly waitsForEntities?: true;
}

/**
 * The rows that hold items, with their own label and icon. None has a page:
 * a click anywhere on the row folds it (RAPP-999). The five app tabs use the
 * player app's own tab names and icons, so both stay in step.
 */
export const STAFF_NAV_PARENTS = {
  legal: { labelKey: 'nav:staff.legal', icon: Scale },
  home: { labelKey: 'nav:tabs.home', icon: House },
  activities: { labelKey: 'nav:tabs.events', icon: CalendarDays },
  community: { labelKey: 'nav:tabs.community', icon: MessagesSquare },
  help: { labelKey: 'nav:tabs.services', icon: LayoutGrid },
  contact: { labelKey: 'nav:tabs.chat', icon: MessageCircle },
} as const satisfies Record<StaffNavParentId, { labelKey: string; icon: LucideIcon }>;

/**
 * The groups in menu order; the top group has no label. Daily work comes first:
 * the app's group sits right under the top rows, then forms, data and, last,
 * the settings of Organització (RAPP-1017).
 */
export const STAFF_NAV_GROUPS = [
  { id: 'top', labelKey: null, icon: null },
  { id: 'app', labelKey: 'nav:staff.groups.app', icon: Smartphone },
  { id: 'forms', labelKey: 'nav:staff.groups.forms', icon: Files },
  { id: 'data', labelKey: 'nav:staff.groups.data', icon: Table2 },
  { id: 'entities', labelKey: 'nav:staff.groups.entities', icon: Handshake },
  { id: 'organisation', labelKey: 'nav:staff.groups.organisation', icon: Landmark },
] as const satisfies readonly {
  id: StaffNavGroupId;
  labelKey: string | null;
  /** A labelled group's row reads like a menu item (RAPP-702). */
  icon: LucideIcon | null;
}[];

/** The onboarding page: Settings' own permission, or the design role (RAPP-615). */
export const ONBOARDING_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
] as const satisfies readonly PermissionCode[];

/**
 * Condicions legals (RAPP-694, RAPP-696): the season authorization and the
 * app terms, each its own form, with the same people as when they sat in the
 * Onboarding area. Onboarding designers write the drafts; only
 * settings.organization saves them for the players.
 */
const LEGAL_FORMS_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
] as const satisfies readonly PermissionCode[];

/**
 * The forms the team creates (RAPP-700): the people who design Onboarding
 * build them, and the team who reads the participants sends them and sees who
 * answered.
 */
export const CUSTOM_FORMS_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
  'participants.view_personal',
] as const satisfies readonly PermissionCode[];

/**
 * The entity referral form (RAPP-652): the organization's own settings, and
 * the people who design the forms, who build it on the same board (RAPP-965).
 */
export const REFERRAL_FORM_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
] as const satisfies readonly PermissionCode[];

/**
 * The forms she sends when she wants: the suggestions form (RAPP-939), the
 * mentoring form (RAPP-940) and the incident form (RAPP-973). The people who
 * design the forms build them on the same board. What she sends is read
 * elsewhere: suggestions in the inbox, with feedback.view, mentoring requests
 * in the queue, with mentoring.manage, and incidents on their own page, with
 * incidents.manage.
 */
export const ON_DEMAND_FORM_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
] as const satisfies readonly PermissionCode[];

/** The incidents players report (RAPP-973): their own permission, and only it. */
export const INCIDENTS_PERMISSIONS = [
  'incidents.manage',
] as const satisfies readonly PermissionCode[];

/** The Data area: exports and the audit log. */
export const DATA_PERMISSIONS = [
  'export.participants',
  'export.participants_sensitive',
  'export.attendance',
  'export.events',
  'audit.view',
] as const satisfies readonly PermissionCode[];

/**
 * Configuració: the organization's details, logo, colours and languages.
 * Documents interns has its own page since RAPP-1004. The team, the partner
 * entities and Dades de les jugadores have their own pages since RAPP-654.
 */
export const SETTINGS_PERMISSIONS = [
  'settings.organization',
  'settings.branding',
] as const satisfies readonly PermissionCode[];

/** Documents interns (RAPP-64), its own page since RAPP-1004. */
export const INTERNAL_DOCUMENTS_PERMISSIONS = [
  'settings.documents',
] as const satisfies readonly PermissionCode[];

/**
 * Dades de les jugadores (RAPP-650, its own page since RAPP-654): it decides
 * which data Ramassà asks for, so only its designers see it (RAPP-658), the
 * same permissions `private.require_question_builder` checks. It holds no answers.
 */
export const PROFILE_LAYOUT_PERMISSIONS = [
  'settings.organization',
  'onboarding.design',
] as const satisfies readonly PermissionCode[];

/** The team page (RAPP-654): people, presets and toggles. */
export const TEAM_PERMISSIONS = ['team.manage'] as const satisfies readonly PermissionCode[];

/** The partner entities and their contacts (RAPP-654). */
export const ENTITIES_PERMISSIONS = [
  'entities.manage',
] as const satisfies readonly PermissionCode[];

export const STAFF_NAV_ITEMS = [
  { to: '/dashboard', icon: LayoutDashboard, labelKey: 'nav:staff.dashboard', group: 'top' },
  {
    to: '/participants',
    icon: Users,
    labelKey: 'nav:staff.participants',
    group: 'top',
    anyPermission: [
      'participants.view',
      'participants.invite',
      'referrals.manage',
      'rgpd.erase',
      'test_players.manage',
    ],
  },
  {
    // Sending a push to the players, next to the people it goes to (RAPP-1000).
    to: '/notifications',
    icon: BellRing,
    labelKey: 'nav:staff.notifications',
    group: 'top',
    anyPermission: ['notifications.send'],
  },
  {
    // Everything a player sees in the onboarding, on its own page (RAPP-615).
    to: '/onboarding',
    icon: ListChecks,
    labelKey: 'nav:staff.onboarding',
    group: 'forms',
    anyPermission: ONBOARDING_PERMISSIONS,
  },
  {
    // Every legal form on one page, the first row under Condicions legals (RAPP-771, RAPP-999).
    to: '/forms/legal',
    icon: List,
    labelKey: 'nav:staff.legalOverview',
    group: 'forms',
    parent: 'legal',
    anyPermission: CUSTOM_FORMS_PERMISSIONS,
  },
  {
    // The season authorization, a form of its own (RAPP-696).
    to: '/forms/authorization',
    icon: FileSignature,
    labelKey: 'nav:staff.authorization',
    group: 'forms',
    parent: 'legal',
    anyPermission: LEGAL_FORMS_PERMISSIONS,
  },
  {
    // The app terms, a form of their own (RAPP-696).
    to: '/forms/terms',
    icon: ScrollText,
    labelKey: 'nav:staff.appTerms',
    group: 'forms',
    parent: 'legal',
    anyPermission: LEGAL_FORMS_PERMISSIONS,
  },
  {
    // The forms the team creates, listed on one page with Nou formulari (RAPP-700).
    to: '/forms/custom',
    icon: ClipboardList,
    labelKey: 'nav:staff.customForms',
    group: 'forms',
    anyPermission: CUSTOM_FORMS_PERMISSIONS,
  },
  {
    // Surveys are forms of the engine (RAPP-929), for whoever builds forms or had surveys.
    // One row with nothing to open (RAPP-934), the last of Formularis (RAPP-999).
    to: '/surveys',
    icon: BarChart3,
    labelKey: 'nav:staff.surveys',
    group: 'forms',
    anyPermission: [...CUSTOM_FORMS_PERMISSIONS, 'surveys.manage', 'surveys.results'],
  },
  {
    // The entity referral form keeps its URL under the entities (RAPP-696).
    to: '/entities/referral-form',
    icon: ClipboardPen,
    labelKey: 'nav:staff.referralForm',
    group: 'forms',
    anyPermission: REFERRAL_FORM_PERMISSIONS,
    waitsForEntities: true,
  },
  {
    to: '/profile-layout',
    icon: IdCard,
    labelKey: 'nav:staff.profileLayout',
    group: 'data',
    anyPermission: PROFILE_LAYOUT_PERMISSIONS,
  },
  {
    // Consents, signatures and documents accepted (RAPP-699), after the players' data.
    to: '/legal-data',
    icon: ShieldCheck,
    labelKey: 'nav:staff.legalData',
    group: 'data',
    anyPermission: PROFILE_LAYOUT_PERMISSIONS,
  },
  {
    // The announcements of the Inici feed (RAPP-999).
    to: '/content/announcements',
    icon: Megaphone,
    labelKey: 'home:feedTitle',
    group: 'app',
    parent: 'home',
    anyPermission: ['announcements.edit', 'announcements.publish'],
  },
  {
    // The activities of the Activitats tab (RAPP-999).
    to: '/content/events',
    icon: CalendarDays,
    labelKey: 'events:title',
    group: 'app',
    parent: 'activities',
    anyPermission: ['events.edit', 'events.publish'],
  },
  {
    to: '/attendance',
    icon: CalendarCheck,
    labelKey: 'nav:staff.attendance',
    group: 'app',
    parent: 'activities',
    anyPermission: ['attendance.mark', 'attendance.reports'],
  },
  {
    to: '/forum',
    icon: MessageSquare,
    labelKey: 'forum:segmentForum',
    group: 'app',
    parent: 'community',
    anyPermission: ['forum.moderate', 'gallery.moderate'],
  },
  {
    to: '/gallery',
    icon: Images,
    labelKey: 'forum:segmentGallery',
    group: 'app',
    parent: 'community',
    anyPermission: ['gallery.moderate'],
  },
  {
    // The players' stories, the Històries segment of Comunitat (RAPP-999).
    to: '/content/stories',
    icon: BookOpenText,
    labelKey: 'forum:segmentStories',
    group: 'app',
    parent: 'community',
    anyPermission: ['knowledge.edit', 'knowledge.publish'],
  },
  {
    // The services of the Serveis segment of Ajuda (RAPP-999).
    to: '/content/services',
    icon: Wrench,
    labelKey: 'playerServices:segmentServices',
    group: 'app',
    parent: 'help',
    anyPermission: ['services.edit', 'services.publish', 'services.review'],
  },
  {
    // The staff's guides, the Guies segment of Ajuda (RAPP-999).
    to: '/content/knowledge',
    icon: BookOpen,
    labelKey: 'playerServices:segmentGuides',
    group: 'app',
    parent: 'help',
    anyPermission: ['knowledge.edit', 'knowledge.publish'],
  },
  {
    // The base documents, the Documents segment of Ajuda (RAPP-972, RAPP-999), last in
    // Ajuda after Serveis and Guies, the core of the project (RAPP-1040).
    to: '/content/documents',
    icon: Files,
    labelKey: 'playerServices:segmentDocuments',
    group: 'app',
    parent: 'help',
    anyPermission: ['knowledge.edit', 'knowledge.publish'],
  },
  {
    // The incidents players report (RAPP-973), beside the form they fill in (RAPP-999).
    to: '/incidents',
    icon: ShieldAlert,
    labelKey: 'nav:staff.incidents',
    group: 'app',
    parent: 'contact',
    anyPermission: INCIDENTS_PERMISSIONS,
    viewLabelKey: 'admin:pageViews.list',
    siblingViews: [
      {
        // The form a player fills in to report an incident (RAPP-973).
        to: '/forms/incidents',
        anyPermission: ON_DEMAND_FORM_PERMISSIONS,
        viewLabelKey: 'admin:pageViews.form',
      },
    ],
  },
  {
    to: '/messages',
    icon: MessageSquare,
    labelKey: 'nav:staff.messages',
    group: 'app',
    parent: 'contact',
    anyPermission: ['messages.inbox'],
  },
  {
    to: '/mentoring',
    icon: HeartHandshake,
    labelKey: 'mentoring:title',
    group: 'app',
    parent: 'contact',
    // A mentor opens it too, with her own requests only (RAPP-1045).
    anyPermission: ['mentoring.manage', 'mentoring.manage_assigned'],
    viewLabelKey: 'admin:pageViews.list',
    siblingViews: [
      {
        // The form a player fills in to ask for mentoring (RAPP-940).
        to: '/forms/mentoring',
        anyPermission: ON_DEMAND_FORM_PERMISSIONS,
        viewLabelKey: 'admin:pageViews.form',
      },
    ],
  },
  {
    to: '/feedback',
    icon: Lightbulb,
    labelKey: 'feedback:title',
    group: 'app',
    parent: 'contact',
    anyPermission: ['feedback.view'],
    viewLabelKey: 'admin:pageViews.list',
    siblingViews: [
      {
        // The form a player fills in to send a suggestion (RAPP-939).
        to: '/forms/feedback',
        anyPermission: ON_DEMAND_FORM_PERMISSIONS,
        viewLabelKey: 'admin:pageViews.form',
      },
    ],
  },
  {
    // The review queue keeps its URL under the roster (RAPP-654).
    to: '/participants/referrals',
    icon: Share2,
    labelKey: 'nav:staff.referrals',
    group: 'entities',
    anyPermission: ['referrals.manage'],
  },
  {
    to: '/entities',
    icon: Building2,
    labelKey: 'nav:staff.entities',
    group: 'entities',
    anyPermission: ENTITIES_PERMISSIONS,
  },
  {
    to: '/team',
    icon: UsersRound,
    labelKey: 'nav:staff.team',
    group: 'organisation',
    anyPermission: TEAM_PERMISSIONS,
  },
  {
    // Who has re-registered for the current season (RAPP-306), under the roster.
    to: '/participants/season',
    icon: CalendarRange,
    labelKey: 'nav:staff.seasons',
    group: 'organisation',
    anyPermission: ['participants.view_personal'],
  },
  {
    // The club's internal files, out of Configuració (RAPP-1004).
    to: '/documents',
    icon: FolderLock,
    labelKey: 'settings:documentsTitle',
    group: 'organisation',
    anyPermission: INTERNAL_DOCUMENTS_PERMISSIONS,
  },
  {
    to: '/data',
    icon: Database,
    labelKey: 'nav:staff.data',
    group: 'organisation',
    anyPermission: DATA_PERMISSIONS,
  },
  {
    to: '/settings',
    icon: Settings,
    labelKey: 'nav:staff.settings',
    group: 'organisation',
    anyPermission: SETTINGS_PERMISSIONS,
  },
] as const satisfies readonly StaffNavItem[];

/** Whether a permission-filtered item or route is open to this person. */
export function holdsAnyPermission(
  permissions: ReadonlySet<PermissionCode>,
  anyPermission: readonly PermissionCode[] | undefined,
): boolean {
  return anyPermission === undefined || anyPermission.some((code) => permissions.has(code));
}

/** An entry as one person sees it: it opens her first open view and is marked on any of them. */
export type VisibleStaffNavItem = StaffNavItem & {
  /** Every page that marks this entry as the current one. */
  readonly paths: readonly string[];
};

/** The views of an entry she may open, in order: the entry's own page first. */
export function openStaffNavViews(
  item: StaffNavItem,
  permissions: ReadonlySet<PermissionCode>,
): readonly { readonly to: string; readonly viewLabelKey: string | undefined }[] {
  const views = [
    { to: item.to, anyPermission: item.anyPermission, viewLabelKey: item.viewLabelKey },
    ...(item.siblingViews ?? []),
  ];
  return views
    .filter(
      (view) =>
        holdsAnyPermission(permissions, view.anyPermission) &&
        designRoleRedirect(view.to, permissions) === null,
    )
    .map((view) => ({ to: view.to, viewLabelKey: view.viewLabelKey }));
}

/**
 * The entries a team member sees: those with a view whose permissions she
 * holds, and for the onboarding design role only her areas (RAPP-615,
 * RAPP-654). Each opens the first view she may open (RAPP-999).
 */
export function visibleStaffNavItems(
  permissions: ReadonlySet<PermissionCode>,
): readonly VisibleStaffNavItem[] {
  return STAFF_NAV_ITEMS.flatMap((item: StaffNavItem) => {
    if (!ENTITIES_ENABLED && item.waitsForEntities === true) return [];
    const views = openStaffNavViews(item, permissions);
    const first = views[0];
    return first === undefined
      ? []
      : [{ ...item, to: first.to, paths: views.map((view) => view.to) }];
  });
}

export interface StaffNavGroup {
  readonly id: StaffNavGroupId;
  readonly labelKey: string | null;
  readonly icon: LucideIcon | null;
  readonly items: readonly VisibleStaffNavItem[];
}

/** The menu's groups in order, each with its visible items; an empty group is left out. */
export function visibleStaffNavGroups(
  permissions: ReadonlySet<PermissionCode>,
): readonly StaffNavGroup[] {
  const visible = visibleStaffNavItems(permissions);
  return STAFF_NAV_GROUPS.map((group) => ({
    id: group.id,
    labelKey: group.labelKey,
    icon: group.icon,
    items: visible.filter((item) => item.group === group.id),
  })).filter((group) => group.items.length > 0);
}

/**
 * The one entry marked as the current page: the longest of its pages the path
 * sits in, so `/participants/referrals` marks Derivacions and leaves
 * Participants unmarked, and a form beside a list marks the list's entry
 * (RAPP-999). Returns the entry's `to`.
 */
export function activeStaffNavPath(
  pathname: string,
  items: readonly (Pick<NavItem, 'to'> & { readonly paths?: readonly string[] })[],
): string | null {
  let best: { readonly to: string; readonly length: number } | null = null;
  for (const item of items) {
    for (const path of item.paths ?? [item.to]) {
      const isInside = pathname === path || pathname.startsWith(`${path}/`);
      if (isInside && (best === null || path.length > best.length)) {
        best = { to: item.to, length: path.length };
      }
    }
  }
  return best?.to ?? null;
}

/** A row of a menu group: an entry, or a folding row with the entries under it. */
export type StaffNavRow =
  | { readonly kind: 'item'; readonly item: VisibleStaffNavItem }
  | {
      readonly kind: 'parent';
      readonly parent: StaffNavParentId;
      readonly items: readonly VisibleStaffNavItem[];
    };

/**
 * The group's rows: each entry, or its parent row in the first entry's place.
 * A parent row exists only when one of its entries is visible, so a tab she
 * can open nothing under draws no row (RAPP-999).
 */
export function staffNavRows(items: readonly VisibleStaffNavItem[]): readonly StaffNavRow[] {
  const rows: StaffNavRow[] = [];
  for (const item of items) {
    const parent = item.parent;
    if (parent === undefined) {
      rows.push({ kind: 'item', item });
      continue;
    }
    if (rows.some((row) => row.kind === 'parent' && row.parent === parent)) continue;
    rows.push({
      kind: 'parent',
      parent,
      items: items.filter((each) => each.parent === parent),
    });
  }
  return rows;
}

export const ENTITY_NAV_ITEMS = [
  { to: '/portal', icon: LayoutDashboard, labelKey: 'nav:entity.dashboard' },
  { to: '/portal/referrals', icon: Share2, labelKey: 'nav:entity.referrals' },
  { to: '/portal/services', icon: Wrench, labelKey: 'nav:entity.services' },
  { to: '/portal/events', icon: CalendarDays, labelKey: 'nav:entity.events' },
  { to: '/portal/messages', icon: MessageSquare, labelKey: 'nav:entity.messages' },
] as const satisfies readonly NavItem[];
