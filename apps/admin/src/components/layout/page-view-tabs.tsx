/**
 * The views of one menu entry (RAPP-999): the list players send and the form
 * they fill in, as sibling pages. Drawn with the dashboard's line tabs, the
 * same as Configuració. Nothing shows when she may open only one view.
 *
 * `PageViewHeader` is the top of every such page: the title and the tabs,
 * and nothing between them, so the tab bar sits at the same height on every
 * view. Anything a view adds (a count) goes below the tabs.
 */
import { PageHeader } from '@/components/layout/page';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { openStaffNavViews, STAFF_NAV_ITEMS, type StaffNavItem } from '@/lib/nav-items';
import { useLocation, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';

export function PageViewHeader({
  title,
  entry,
}: {
  readonly title: ReactNode;
  readonly entry: string;
}) {
  return (
    <div data-slot="page-view-header" className="flex flex-col gap-6">
      <PageHeader title={title} />
      <PageViewTabs entry={entry} />
    </div>
  );
}

export function PageViewTabs({ entry }: { readonly entry: string }) {
  const { t, i18n } = useTranslation('admin');
  const { permissions } = useAuth();
  const navigate = useNavigate();
  const pathname = useLocation({ select: (location) => location.pathname });
  const item: StaffNavItem | undefined = STAFF_NAV_ITEMS.find(
    (candidate) => candidate.to === entry,
  );
  const views = item === undefined ? [] : openStaffNavViews(item, permissions);
  if (views.length < 2) return null;
  const current =
    views.find((view) => pathname === view.to || pathname.startsWith(`${view.to}/`))?.to ??
    views[0]?.to;
  return (
    <Tabs
      value={current}
      activationMode="manual"
      onValueChange={(to) => void navigate({ to })}
      dir={i18n.dir()}
    >
      <TabsList className="max-w-full overflow-x-auto" variant="line">
        {views.map((view) => (
          <TabsTrigger key={view.to} value={view.to} data-testid={`page-view-${view.to}`}>
            {t(view.viewLabelKey ?? '')}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
