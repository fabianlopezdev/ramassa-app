/**
 * How many participants opened the app lately (RAPP-1059): two counts out of
 * the active participants, for the last 7 and the last 30 days. It does not
 * follow the report's period, so it stays off the printed report.
 */
import { Card, CardTitle } from '@/components/ui/card';
import { useTranslation } from 'react-i18next';
import type { PlayersAppUse } from '@ramassa/shared/analytics';

export function AppUseCard({ appUse }: { readonly appUse: PlayersAppUse }) {
  const { t } = useTranslation('admin');
  const figures = [
    { key: 'week', label: t('impactPeriodWeek'), opened: appUse.openedLast7Days },
    { key: 'month', label: t('impactPeriodMonth'), opened: appUse.openedLast30Days },
  ] as const;
  return (
    <Card asChild className="impact-no-print w-full">
      <section data-testid="app-use">
        <CardTitle asChild>
          <h2>{t('appUseTitle')}</h2>
        </CardTitle>
        <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
          {figures.map((figure) => (
            <div key={figure.key} data-testid={`app-use-${figure.key}`}>
              <dt className="text-muted-foreground">{figure.label}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {t('appUseValue', { opened: figure.opened, total: appUse.activePlayers })}
              </dd>
            </div>
          ))}
        </dl>
      </section>
    </Card>
  );
}
