import { expect, test } from 'bun:test';
import {
  createI18n,
  createInMemoryLanguageStorage,
  SUPPORTED_LANGUAGES,
} from '@ramassa/shared/i18n';
import { PERMISSION_CATALOG, type PermissionCode } from '@ramassa/shared/permissions';
import {
  activeStaffNavPath,
  ENTITY_NAV_ITEMS,
  holdsAnyPermission,
  openStaffNavViews,
  STAFF_NAV_GROUPS,
  STAFF_NAV_ITEMS,
  STAFF_NAV_PARENTS,
  staffNavRows,
  visibleStaffNavGroups,
  visibleStaffNavItems,
  type StaffNavItem,
} from './nav-items';

const ALL_ITEMS = [...STAFF_NAV_ITEMS, ...ENTITY_NAV_ITEMS];

test('no admin route is claimed by two areas at once', () => {
  // Regression guard: `_staff` and `_entity` are PATHLESS layouts, so before the
  // entity area was namespaced under /portal, `_staff.messages` and
  // `_entity.messages` both resolved to `/messages` and collided in the route
  // tree. Any future same-named section would silently do it again.
  const staffPaths = new Set<string>(STAFF_NAV_ITEMS.map((item) => item.to));
  const overlap = ENTITY_NAV_ITEMS.filter((item) => staffPaths.has(item.to));
  expect(overlap).toEqual([]);
});

test('every nav destination is unique', () => {
  const paths = ALL_ITEMS.map((item) => item.to);
  expect(new Set(paths).size).toBe(paths.length);
});

test('every page of every entry, its sibling views included, belongs to one entry only (RAPP-999)', () => {
  const paths = STAFF_NAV_ITEMS.flatMap((item: StaffNavItem) => [
    item.to,
    ...(item.siblingViews ?? []).map((view) => view.to),
  ]);
  expect(new Set(paths).size).toBe(paths.length);
});

test('staff can reach the forum moderation queue from primary navigation', () => {
  expect(STAFF_NAV_ITEMS.some((item) => item.to === '/forum')).toBe(true);
});

test('staff can reach the mentoring queue from primary navigation', () => {
  expect(STAFF_NAV_ITEMS.some((item) => item.to === '/mentoring')).toBe(true);
});

test('staff can reach the feedback inbox from primary navigation', () => {
  expect(STAFF_NAV_ITEMS.some((item) => item.to === '/feedback')).toBe(true);
});

test('staff can reach targeted notifications from primary navigation', () => {
  expect(STAFF_NAV_ITEMS.some((item) => item.to === '/notifications')).toBe(true);
});

test('staff can reach surveys from primary navigation', () => {
  expect(STAFF_NAV_ITEMS.some((item) => item.to === '/surveys')).toBe(true);
});

test('the entity area stays namespaced under /portal', () => {
  for (const item of ENTITY_NAV_ITEMS) {
    expect(item.to === '/portal' || item.to.startsWith('/portal/')).toBe(true);
  }
});

test('every nav item ships an icon AND a label key (SPEC: never icon-only)', () => {
  for (const item of ALL_ITEMS) {
    expect(item.icon).toBeDefined();
    expect(item.labelKey.length).toBeGreaterThan(0);
  }
});

test.each(SUPPORTED_LANGUAGES.map((language) => [language] as const))(
  'every nav item label the shells actually render resolves in %s',
  (language) => {
    const i18n = createI18n({ languageStorage: createInMemoryLanguageStorage() });
    const translate = i18n.getFixedT(language);
    for (const item of ALL_ITEMS) {
      const label = translate(item.labelKey);
      // A missing key echoes the key back, which would ship a menu item reading
      // "nav:staff.content" to a user.
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toBe(item.labelKey);
      expect(label).not.toBe(item.labelKey.replace(/^[a-z-]+:/, ''));
    }
  },
);

test('the menu shows an item to a holder of any of its permissions, and the dashboard to everyone', () => {
  const coach = new Set(['attendance.mark', 'messages.inbox'] as const);
  const visible = STAFF_NAV_ITEMS.filter((item) =>
    holdsAnyPermission(coach, 'anyPermission' in item ? item.anyPermission : undefined),
  ).map((item) => item.to);
  expect(visible).toEqual(['/dashboard', '/attendance', '/messages']);
});

test('gallery moderators reach the gallery from primary navigation', () => {
  const gallery = STAFF_NAV_ITEMS.find((item) => item.to === '/gallery');
  expect(gallery).toBeDefined();
  expect(holdsAnyPermission(new Set(['gallery.moderate']), gallery?.anyPermission)).toBe(true);
  expect(holdsAnyPermission(new Set(['forum.moderate']), gallery?.anyPermission)).toBe(false);
});

test('the onboarding design role sees the test players, the onboarding, the legal forms, the Fitxa and the three forms (RAPP-615, RAPP-654, RAPP-696, RAPP-999)', () => {
  const design = new Set<PermissionCode>(['onboarding.design', 'test_players.manage']);
  expect(visibleStaffNavItems(design).map((item) => item.to)).toEqual([
    '/participants',
    '/onboarding',
    '/forms/legal',
    '/forms/authorization',
    '/forms/terms',
    '/forms/custom',
    // Surveys are forms of the engine (RAPP-929), the last row of Formularis (RAPP-999).
    '/surveys',
    '/profile-layout',
    '/legal-data',
    // Each form opens as its entry under Contacte; the lists stay closed to her (RAPP-999).
    '/forms/incidents',
    '/forms/mentoring',
    '/forms/feedback',
  ]);
});

test('Settings holds the organization tabs only; the team, entities and Fitxa have their own items', () => {
  const settings = new Set<PermissionCode>(['settings.organization']);
  expect(visibleStaffNavItems(settings).map((item) => item.to)).toEqual([
    '/dashboard',
    '/onboarding',
    '/forms/legal',
    '/forms/authorization',
    '/forms/terms',
    '/forms/custom',
    '/surveys',
    '/profile-layout',
    '/legal-data',
    '/forms/incidents',
    '/forms/mentoring',
    '/forms/feedback',
    '/settings',
  ]);
  // Dades de les jugadores is for the people who design it (RAPP-658).
  expect(
    visibleStaffNavItems(new Set<PermissionCode>(['team.manage'])).map((item) => item.to),
  ).toEqual(['/dashboard', '/team']);
  const coach = new Set<PermissionCode>(['participants.view', 'attendance.mark']);
  expect(visibleStaffNavItems(coach).map((item) => item.to)).toEqual([
    '/dashboard',
    '/participants',
    '/attendance',
  ]);
});

test('Formulari de les entitats stays hidden for every permission while the entities wait (RAPP-997)', () => {
  const everyPermission = new Set<PermissionCode>(PERMISSION_CATALOG.map(({ code }) => code));
  expect(
    visibleStaffNavItems(everyPermission).some((item) => item.to === '/entities/referral-form'),
  ).toBe(false);
});

test('the groups put daily work first: the app, then forms, data and Organització last (RAPP-1017)', () => {
  expect(STAFF_NAV_GROUPS.map((group) => group.id)).toEqual([
    'top',
    'app',
    'forms',
    'data',
    'entities',
    'organisation',
  ]);
});

test('the menu groups by audience, and the app group mirrors the five tabs (RAPP-654, RAPP-999)', () => {
  const byGroup = Object.fromEntries(
    STAFF_NAV_GROUPS.map((group) => [
      group.id,
      STAFF_NAV_ITEMS.filter((item) => item.group === group.id).map((item) => item.to),
    ]),
  );
  expect(byGroup).toEqual({
    // Notificacions push sits next to the people it goes to (RAPP-1000).
    top: ['/dashboard', '/participants', '/notifications'],
    // How players are asked, then what is collected (RAPP-696). Formulari de
    // les entitats is listed, and the entities switch hides it (RAPP-997).
    forms: [
      '/onboarding',
      '/forms/legal',
      '/forms/authorization',
      '/forms/terms',
      '/forms/custom',
      '/surveys',
      '/entities/referral-form',
    ],
    data: ['/profile-layout', '/legal-data'],
    app: [
      '/content/announcements',
      '/content/events',
      '/attendance',
      '/forum',
      '/gallery',
      '/content/stories',
      '/content/services',
      '/content/knowledge',
      '/content/documents',
      '/incidents',
      '/messages',
      '/mentoring',
      '/feedback',
    ],
    entities: ['/participants/referrals', '/entities'],
    organisation: ['/team', '/participants/season', '/documents', '/data', '/settings'],
  });
});

test('each app tab and Condicions legals hold their own entries (RAPP-999)', () => {
  const byParent = Object.fromEntries(
    Object.keys(STAFF_NAV_PARENTS).map((parent) => [
      parent,
      STAFF_NAV_ITEMS.filter((item: StaffNavItem) => item.parent === parent).map((item) => item.to),
    ]),
  );
  expect(byParent).toEqual({
    legal: ['/forms/legal', '/forms/authorization', '/forms/terms'],
    home: ['/content/announcements'],
    activities: ['/content/events', '/attendance'],
    community: ['/forum', '/gallery', '/content/stories'],
    help: ['/content/services', '/content/knowledge', '/content/documents'],
    contact: ['/incidents', '/messages', '/mentoring', '/feedback'],
  });
});

test('no folding row has a page of its own (RAPP-999)', () => {
  for (const parent of Object.values(STAFF_NAV_PARENTS)) {
    expect('to' in parent).toBe(false);
  }
});

test('the incidents are read with incidents.manage only, never by the people who build the form (RAPP-973)', () => {
  const incidents = visibleStaffNavItems(new Set<PermissionCode>(['incidents.manage']));
  expect(incidents.map((item) => item.to)).toEqual(['/dashboard', '/incidents']);
  expect(incidents.find((item) => item.to === '/incidents')?.paths).toEqual(['/incidents']);
  expect(
    visibleStaffNavItems(new Set<PermissionCode>(['mentoring.manage'])).map((item) => item.to),
  ).toEqual(['/dashboard', '/mentoring']);
});

test('an outside mentor sees Mentoria only, and it opens the list alone (RAPP-1045)', () => {
  const mentor = visibleStaffNavItems(new Set<PermissionCode>(['mentoring.manage_assigned']));
  expect(mentor.map((item) => item.to)).toEqual(['/mentoring']);
  expect(mentor[0]?.paths).toEqual(['/mentoring']);
});

test('one entry holds the list and the form when she may open both (RAPP-999)', () => {
  const admin = new Set<PermissionCode>(['incidents.manage', 'settings.organization']);
  const entry = visibleStaffNavItems(admin).find((item) => item.labelKey === 'nav:staff.incidents');
  expect(entry?.to).toBe('/incidents');
  expect(entry?.paths).toEqual(['/incidents', '/forms/incidents']);
  const item = STAFF_NAV_ITEMS.find((each) => each.to === '/incidents');
  expect(item === undefined ? [] : openStaffNavViews(item, admin)).toEqual([
    { to: '/incidents', viewLabelKey: 'admin:pageViews.list' },
    { to: '/forms/incidents', viewLabelKey: 'admin:pageViews.form' },
  ]);
});

test('Notificacions push sits in the top block for whoever sends pushes (RAPP-1000)', () => {
  const sender = new Set<PermissionCode>(['notifications.send']);
  const items = visibleStaffNavItems(sender);
  expect(items.map((item) => item.to)).toEqual(['/dashboard', '/notifications']);
  expect(items.every((item) => item.group === 'top')).toBe(true);
  expect(visibleStaffNavGroups(sender).map((group) => group.id)).toEqual(['top']);
});

test('Documents interns is its own entry, apart from Configuració (RAPP-1004)', () => {
  expect(
    visibleStaffNavItems(new Set<PermissionCode>(['settings.documents'])).map((item) => item.to),
  ).toEqual(['/dashboard', '/documents']);
  expect(
    visibleStaffNavItems(new Set<PermissionCode>(['settings.organization'])).map((item) => item.to),
  ).toContain('/settings');
});

test('a group with nothing she may open is left out', () => {
  const coach = new Set<PermissionCode>(['participants.view', 'attendance.mark']);
  expect(visibleStaffNavGroups(coach).map((group) => group.id)).toEqual(['top', 'app']);
  const referrals = new Set<PermissionCode>(['referrals.manage']);
  expect(
    visibleStaffNavGroups(referrals).map((group) => [group.id, group.items.map((item) => item.to)]),
  ).toEqual([
    ['top', ['/dashboard', '/participants']],
    ['entities', ['/participants/referrals']],
  ]);
});

test('an app tab she can open nothing under draws no row (RAPP-999)', () => {
  const forum = visibleStaffNavGroups(new Set<PermissionCode>(['forum.moderate']));
  const app = forum.find((group) => group.id === 'app');
  const rows = app === undefined ? [] : staffNavRows(app.items);
  expect(
    rows.map((row) =>
      row.kind === 'parent'
        ? [row.parent, row.items.map((item) => item.to)]
        : ['item', [row.item.to]],
    ),
  ).toEqual([['community', ['/forum']]]);
  const none = visibleStaffNavGroups(new Set<PermissionCode>(['team.manage']));
  expect(none.some((group) => group.id === 'app')).toBe(false);
  const coach = visibleStaffNavGroups(new Set<PermissionCode>(['attendance.mark']));
  const coachApp = coach.find((group) => group.id === 'app');
  expect(
    (coachApp === undefined ? [] : staffNavRows(coachApp.items)).some(
      (row) => row.kind === 'parent' && row.parent === 'contact',
    ),
  ).toBe(false);
});

test('only the deepest item the path sits in is marked as the current page', () => {
  expect(activeStaffNavPath('/participants/referrals', STAFF_NAV_ITEMS)).toBe(
    '/participants/referrals',
  );
  expect(activeStaffNavPath('/participants/season', STAFF_NAV_ITEMS)).toBe('/participants/season');
  expect(activeStaffNavPath('/participants/invites', STAFF_NAV_ITEMS)).toBe('/participants');
  expect(activeStaffNavPath('/entities', STAFF_NAV_ITEMS)).toBe('/entities');
  expect(activeStaffNavPath('/account', STAFF_NAV_ITEMS)).toBeNull();
  // Without the Derivacions item, its page still marks Participants.
  expect(
    activeStaffNavPath('/participants/referrals', [{ to: '/dashboard' }, { to: '/participants' }]),
  ).toBe('/participants');
});

test('a form beside its list marks the list entry, and each content list marks its own (RAPP-999)', () => {
  const admin = visibleStaffNavItems(
    new Set<PermissionCode>([
      'incidents.manage',
      'settings.organization',
      'services.edit',
      'knowledge.edit',
    ]),
  );
  expect(activeStaffNavPath('/forms/incidents/screens/abc', admin)).toBe('/incidents');
  const design = visibleStaffNavItems(new Set<PermissionCode>(['onboarding.design']));
  expect(activeStaffNavPath('/forms/incidents/screens/abc', design)).toBe('/forms/incidents');
  expect(activeStaffNavPath('/content/services/reviews', admin)).toBe('/content/services');
  expect(activeStaffNavPath('/content/knowledge/categories', admin)).toBe('/content/knowledge');
  expect(activeStaffNavPath('/content', admin)).toBeNull();
});

test.each(SUPPORTED_LANGUAGES.map((language) => [language] as const))(
  'every group and folding row label resolves in %s',
  (language) => {
    const i18n = createI18n({ languageStorage: createInMemoryLanguageStorage() });
    const translate = i18n.getFixedT(language);
    for (const group of STAFF_NAV_GROUPS) {
      if (group.labelKey === null) continue;
      expect(translate(group.labelKey)).not.toBe(group.labelKey.replace(/^nav:/, ''));
    }
    for (const parent of Object.values(STAFF_NAV_PARENTS)) {
      expect(translate(parent.labelKey)).not.toBe(parent.labelKey.replace(/^nav:/, ''));
    }
  },
);
