import { AppUseCard } from '@/components/analytics/app-use-card';
import { ImpactDashboard } from '@/components/analytics/impact-dashboard';
import { Page } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { impactDashboardSearchSchema } from '@/lib/impact-dashboard-search';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fetchImpactReport, fetchPlayersAppUse } from '@ramassa/shared/analytics';
import { AppError } from '@ramassa/shared/errors';

export const Route = createFileRoute('/_staff/dashboard')({
  ssr: false,
  validateSearch: impactDashboardSearchSchema,
  loaderDeps: ({ search }) => impactDashboardSearchSchema.parse(search),
  loader: async ({ deps }) => {
    const [impactReport, appUse] = await Promise.all([
      fetchImpactReport(supabase, {
        startDate: deps.start,
        endDate: deps.end,
        ...(deps.category === undefined ? {} : { categoryId: deps.category }),
        ...(deps.entity === undefined ? {} : { collaboratingEntityId: deps.entity }),
      }),
      // How many participants opened the app (RAPP-1059). A failure leaves the
      // page as it was.
      fetchPlayersAppUse(supabase).catch(() => null),
    ]);
    return { impactReport, appUse };
  },
  component: DashboardPage,
});

/**
 * RAPP-12 acceptance drivers, dev only: one button throws during render to
 * exercise defaultErrorComponent, the other fails inside safeAsync to
 * exercise logger -> Sentry. Dev-only strings are exempt from
 * no-literal-string: users never see them.
 */
function triggerForcedSafeAsyncFailure() {
  void safeAsync(() => Promise.reject(new Error('forced async failure (RAPP-12 dev trigger)')), {
    code: 'NETWORK-1',
    context: { trigger: 'dev-button' },
  });
}

function DevForcedErrorTriggers() {
  const [shouldThrowInRender, setShouldThrowInRender] = useState(false);

  if (shouldThrowInRender) {
    throw new AppError('UNEXPECTED-1', { message: 'forced render error (RAPP-12 dev trigger)' });
  }

  return (
    <div className="mt-8 flex gap-2">
      {/* eslint-disable-next-line i18next/no-literal-string -- dev-only trigger */}
      <Button variant="destructive" onClick={() => setShouldThrowInRender(true)}>
        DEV: crash render
      </Button>
      {/* eslint-disable-next-line i18next/no-literal-string -- dev-only trigger */}
      <Button variant="outline" onClick={triggerForcedSafeAsyncFailure}>
        DEV: fail safeAsync
      </Button>
    </div>
  );
}

function DashboardPage() {
  const { t } = useTranslation('admin');
  const { impactReport, appUse } = Route.useLoaderData();
  const navigate = Route.useNavigate();
  // A section, not a main: the staff layout's SidebarInset is already the
  // page's single `main` landmark (RAPP-16).
  return (
    <Page className="items-start">
      <h1 className="text-2xl font-bold">{t('admin:dashboardTitle')}</h1>
      {appUse === null ? null : <AppUseCard appUse={appUse} />}
      <ImpactDashboard
        report={impactReport}
        onFiltersChange={(filters) =>
          void navigate({
            search: {
              start: filters.startDate,
              end: filters.endDate,
              ...(filters.categoryId === undefined ? {} : { category: filters.categoryId }),
              ...(filters.collaboratingEntityId === undefined
                ? {}
                : { entity: filters.collaboratingEntityId }),
            },
          })
        }
      />
      {import.meta.env.DEV ? <DevForcedErrorTriggers /> : null}
    </Page>
  );
}
