import { useTranslation } from 'react-i18next';
import type { ImpactReport } from '@ramassa/shared/analytics';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';
import { ImpactTrendChart } from './impact-trend-chart';

function MetricCard({
  label,
  value,
  testId,
}: {
  readonly label: string;
  readonly value: string;
  readonly testId: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-5" data-testid={testId}>
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

function DemographicList({
  title,
  buckets,
  testId,
}: {
  readonly title: string;
  readonly buckets: ImpactReport['demographics']['nationalities'];
  readonly testId: string;
}) {
  const { t } = useTranslation('admin');
  // The printed report leaves the club, so groups below three are folded into
  // one "Altres" row there; the screen shows every count (RAPP-983).
  const isSmall = (bucket: DemographicBucket) => !bucket.suppressed && bucket.small;
  const printedBuckets = buckets.filter((bucket) => !isSmall(bucket));
  const otherCount = buckets.reduce(
    (total, bucket) => (!bucket.suppressed && bucket.small ? total + bucket.count : total),
    0,
  );
  const rowClass = 'flex items-center justify-between gap-4 py-2 text-sm';
  const valueOf = (bucket: DemographicBucket) =>
    bucket.suppressed ? t('impactSuppressedValue') : bucket.count;

  return (
    <section className="rounded-xl border bg-card p-5" data-testid={testId}>
      <h3 className="font-semibold">{title}</h3>
      <ul className="mt-3 divide-y print:hidden">
        {buckets.map((bucket) => (
          <li key={bucket.label} className={rowClass}>
            <span>{bucket.label}</span>
            <span className="font-medium tabular-nums">{valueOf(bucket)}</span>
          </li>
        ))}
      </ul>
      <ul className="mt-3 hidden divide-y print:block" data-testid={`${testId}-print`}>
        {printedBuckets.map((bucket) => (
          <li key={bucket.label} className={rowClass}>
            <span>{bucket.label}</span>
            <span className="font-medium tabular-nums">{valueOf(bucket)}</span>
          </li>
        ))}
        {printedBuckets.length < buckets.length ? (
          <li className={rowClass}>
            <span>{t('impactOtherGroups')}</span>
            <span className="font-medium tabular-nums">{otherCount}</span>
          </li>
        ) : null}
      </ul>
    </section>
  );
}

type DemographicBucket = ImpactReport['demographics']['nationalities'][number];

/** Says why small groups look the way they do, so nobody has to ask (RAPP-983). */
function SmallGroupsNote({ buckets }: { readonly buckets: readonly DemographicBucket[] }) {
  const { t } = useTranslation('admin');
  const className = 'text-sm text-muted-foreground xl:col-span-2';
  if (buckets.some((bucket) => bucket.suppressed)) {
    return (
      <p className={className} data-testid="impact-small-groups-note">
        {t('impactSmallGroupsHiddenNote')}
      </p>
    );
  }
  if (!buckets.some((bucket) => !bucket.suppressed && bucket.small)) return null;
  return (
    <p className={className} data-testid="impact-small-groups-note">
      <span className="print:hidden">{t('impactSmallGroupsScreenNote')}</span>
      <span className="hidden print:inline">{t('impactSmallGroupsPrintNote')}</span>
    </p>
  );
}

export function ImpactReport({ report }: { readonly report: ImpactReport }) {
  const { t, i18n } = useTranslation('admin');
  const language = (i18n?.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const summary = report.summary;

  if (summary.suppressed) {
    return (
      <section className="rounded-xl border bg-card p-6" data-testid="impact-suppressed">
        <h2 className="font-semibold">{t('impactPrivacyTitle')}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{t('impactPrivacyDescription')}</p>
      </section>
    );
  }

  return (
    <article
      className="impact-print-report flex w-full flex-col gap-6"
      aria-labelledby="impact-report-title"
    >
      <header>
        <h2 id="impact-report-title" className="text-xl font-semibold">
          {t('impactReportTitle')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {t('impactReportPeriod', {
            start: report.period.startDate,
            end: report.period.endDate,
          })}
        </p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={t('impactSummary')}>
        <MetricCard
          label={t('impactParticipants')}
          value={String(summary.participantCount)}
          testId="impact-participants"
        />
        <MetricCard
          label={t('impactNewParticipants')}
          value={String(summary.newParticipantCount)}
          testId="impact-new-participants"
        />
        <MetricCard
          label={t('impactParticipatingParticipants')}
          value={String(summary.participatingParticipantCount)}
          testId="impact-participating"
        />
        <MetricCard
          label={t('impactAttendanceRate')}
          value={`${summary.attendanceRate.toFixed(2)}%`}
          testId="impact-attendance-rate"
        />
      </section>

      <ImpactTrendChart points={report.participantTrend} />

      <section className="grid gap-6 xl:grid-cols-2">
        <section className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">{t('impactCategoryTitle')}</h3>
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="pb-2 text-start" scope="col">
                  {t('impactCategory')}
                </th>
                <th className="pb-2 text-end" scope="col">
                  {t('impactParticipants')}
                </th>
                <th className="pb-2 text-end" scope="col">
                  {t('impactAttendanceRate')}
                </th>
              </tr>
            </thead>
            <tbody>
              {report.categories.map((category) => (
                <tr key={category.categoryId} className="border-b last:border-0">
                  <th className="py-3 text-start font-medium" scope="row">
                    {resolveLocalizedText(category.categoryName, language)?.text ??
                      category.categoryName.ca}
                  </th>
                  <td className="py-3 text-end tabular-nums">{category.participantCount}</td>
                  <td className="py-3 text-end tabular-nums">
                    {category.attendanceRate.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">{t('impactActivityTitle')}</h3>
          <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">{t('impactForumPosts')}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {report.forumActivity.suppressed
                  ? t('impactSuppressedValue')
                  : report.forumActivity.postCount}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('impactForumReplies')}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {report.forumActivity.suppressed
                  ? t('impactSuppressedValue')
                  : report.forumActivity.replyCount}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('impactReferrals')}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {report.referrals.suppressed
                  ? t('impactSuppressedValue')
                  : report.referrals.referralCount}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('impactReferralConversion')}</dt>
              <dd className="mt-1 text-xl font-semibold tabular-nums">
                {report.referrals.suppressed
                  ? t('impactSuppressedValue')
                  : `${report.referrals.conversionRate.toFixed(2)}%`}
              </dd>
            </div>
          </dl>
        </section>
      </section>

      <section className="grid gap-6 xl:grid-cols-2">
        <DemographicList
          title={t('impactNationalities')}
          buckets={report.demographics.nationalities}
          testId="impact-demographic-nationalities"
        />
        <DemographicList
          title={t('impactAgeBands')}
          buckets={report.demographics.ageBands}
          testId="impact-demographic-age-bands"
        />
        <SmallGroupsNote
          buckets={[...report.demographics.nationalities, ...report.demographics.ageBands]}
        />
      </section>

      {report.entities.length > 0 ? (
        <section className="rounded-xl border bg-card p-5">
          <h3 className="font-semibold">{t('impactEntitiesTitle')}</h3>
          <ul className="mt-3 divide-y">
            {report.entities.map((entity) => (
              <li
                key={entity.entityId}
                className="flex items-center justify-between gap-4 py-3 text-sm"
              >
                <span className="font-medium">{entity.entityName}</span>
                <span className="tabular-nums">
                  {entity.suppressed
                    ? t('impactSuppressedValue')
                    : t('impactEntityValue', {
                        count: entity.participantCount,
                        rate: entity.attendanceRate.toFixed(2),
                      })}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
