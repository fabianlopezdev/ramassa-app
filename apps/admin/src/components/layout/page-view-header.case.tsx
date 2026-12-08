/**
 * The tab bar of a menu entry with two views sits at the same height on both
 * (RAPP-999): the list and the form open with the same title block and the
 * tabs right under it, and a count only shows below the tabs.
 */
import { createAdminI18n } from '@/lib/i18n';
import { STAFF_NAV_ITEMS, type StaffNavItem } from '@/lib/nav-items';
import * as router from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactElement, ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import * as auth from '@ramassa/shared/auth';
import type { IntakeCatalog } from '@ramassa/shared/intake-builder';

// Every view of the three entries is open to her, so both tabs show.
const entries: readonly StaffNavItem[] = STAFF_NAV_ITEMS;
const permissions = new Set(
  entries
    .filter((item) => ['/incidents', '/mentoring', '/feedback'].includes(item.to))
    .flatMap((item) => [
      ...(item.anyPermission ?? []),
      ...(item.siblingViews ?? []).flatMap((view) => view.anyPermission ?? []),
    ])
    .map(String),
);
let pathname = '/incidents';

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
  adminClientEnv: {},
}));
mock.module('@ramassa/shared/auth', () => ({ ...auth, useAuth: () => ({ permissions }) }));
mock.module('@/components/auth/require-auth', () => ({
  RequireAuth: ({ children }: { readonly children: ReactNode }) => children,
}));
mock.module('@tanstack/react-router', () => ({
  ...router,
  useNavigate: () => async () => undefined,
  useRouter: () => ({ invalidate: async () => undefined }),
  useLocation: ({ select }: { readonly select: (location: { pathname: string }) => string }) =>
    select({ pathname }),
  Link: ({ to, children }: { readonly to: string; readonly children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));

const { StaffIncidentQueue } = await import('@/components/incidents/staff-incident-queue');
const { StaffMentoringQueue } = await import('@/components/mentoring/staff-mentoring-queue');
const { StaffFeedbackInbox } = await import('@/components/feedback/staff-feedback-inbox');
const { OnDemandFormBoardPage } = await import('@/components/custom-forms/on-demand-form-board');
const { INCIDENT_FORM } = await import('@/lib/incident-form');
const { MENTORING_FORM } = await import('@/lib/mentoring-form');
const { FEEDBACK_FORM } = await import('@/lib/feedback-form');

const i18n = createAdminI18n('ca');
const catalog = { customForms: [] } as unknown as IntakeCatalog;

function renderAt(path: string, page: ReactElement): HTMLElement {
  pathname = path;
  const view = render(<I18nextProvider i18n={i18n}>{page}</I18nextProvider>);
  const root = view.container.firstElementChild as HTMLElement;
  return root;
}

/** The elements and slots of a block, without the state that marks the open tab. */
function shape(element: Element): string {
  const slot = element.getAttribute('data-slot');
  const children = [...element.children].map(shape).join('');
  return `<${element.tagName.toLowerCase()}${slot === null ? '' : `:${slot}`}>${children}</>`;
}

const cases = [
  {
    entry: '/incidents',
    list: <StaffIncidentQueue reports={[]} />,
    form: <OnDemandFormBoardPage definition={INCIDENT_FORM} catalog={catalog} />,
  },
  {
    entry: '/mentoring',
    list: <StaffMentoringQueue requests={[]} staff={[]} />,
    form: <OnDemandFormBoardPage definition={MENTORING_FORM} catalog={catalog} />,
  },
  {
    entry: '/feedback',
    list: <StaffFeedbackInbox submissions={[]} monthlyCounts={[]} />,
    form: <OnDemandFormBoardPage definition={FEEDBACK_FORM} catalog={catalog} />,
  },
] as const;

for (const { entry, list, form } of cases) {
  test(`${entry}: the list and the form open with the same header block`, () => {
    const listPage = renderAt(entry, list);
    const formPage = renderAt(`/forms${entry}`, form);
    const listHeader = listPage.firstElementChild;
    const formHeader = formPage.firstElementChild;
    expect(listHeader?.getAttribute('data-slot')).toBe('page-view-header');
    expect(formHeader?.getAttribute('data-slot')).toBe('page-view-header');
    expect(listHeader?.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(shape(listHeader as Element)).toBe(shape(formHeader as Element));
    expect(listHeader?.textContent).toBe(formHeader?.textContent);
  });
}
