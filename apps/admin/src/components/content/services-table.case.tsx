/**
 * The Serveis page header (RAPP-1041): "Revisa les propostes" opens the queue
 * of services the partner entities propose, so it shows only with the
 * entities switch on. This case reads the switch as the run gives it:
 * `services-table.entities-on.case.tsx` runs it again with the switch mocked on.
 */
import { render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { serviceSearchSchema } from '@ramassa/shared/services';

mock.module('@tanstack/react-router', () => ({
  Link: ({ to, children }: { readonly to: string; readonly children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
  useNavigate: () => () => Promise.resolve(),
  useRouter: () => ({ invalidate: () => Promise.resolve() }),
}));
mock.module('@/lib/supabase', () => ({ supabase: {} }));
const { ENTITIES_ENABLED } = await import('@ramassa/shared/entities-rollout');
const { ServicesTable } = await import('./services-table');

test(`the proposals button follows the entities switch, now ${ENTITIES_ENABLED ? 'on' : 'off'} (RAPP-1041)`, () => {
  const view = render(
    <ServicesTable
      page={{ rows: [], total: 0 }}
      search={serviceSearchSchema.parse({})}
      categories={[]}
    />,
  );
  const reviews = view.container.querySelector('a[href="/content/services/reviews"]');
  expect(reviews !== null).toBe(ENTITIES_ENABLED);
  // The rest of the header stays either way.
  expect(view.container.querySelector('a[href="/content/services/categories"]')).not.toBeNull();
  expect(view.container.querySelector('a[href="/content/services/new"]')).not.toBeNull();
});
