import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ImpactReport, ImpactReportFilters } from '@ramassa/shared/analytics';
import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';
import { ImpactReport as ImpactReportView } from './impact-report';

export interface ImpactCategoryOption {
  readonly id: string;
  readonly name: ImpactReport['categories'][number]['categoryName'];
}

export interface ImpactEntityOption {
  readonly id: string;
  readonly name: string;
}

interface FilterValues {
  readonly startDate: string;
  readonly endDate: string;
  /** Empty string means every category. */
  readonly categoryId: string;
  /** Empty string means every entity. */
  readonly collaboratingEntityId: string;
}

const COMPLETE_DATE = /^\d{4}-\d{2}-\d{2}$/;
// While a year is typed digit by digit, the browser reports 0002, 0020, 0202 as full dates.
// The club's data starts long after 2000, so a smaller year is one still being typed.
const FIRST_USABLE_YEAR = 2000;

function isCompleteDate(value: string): boolean {
  return COMPLETE_DATE.test(value) && Number(value.slice(0, 4)) >= FIRST_USABLE_YEAR;
}

function isUsablePeriod(startDate: string, endDate: string): boolean {
  return isCompleteDate(startDate) && isCompleteDate(endDate) && startDate <= endDate;
}

function sameFilterValues(a: FilterValues, b: FilterValues): boolean {
  return (
    a.startDate === b.startDate &&
    a.endDate === b.endDate &&
    a.categoryId === b.categoryId &&
    a.collaboratingEntityId === b.collaboratingEntityId
  );
}

export function ImpactDashboard({
  report,
  categoryOptions = report.availableFilters.categories,
  entityOptions = report.availableFilters.entities,
  onFiltersChange,
}: {
  readonly report: ImpactReport;
  readonly categoryOptions?: readonly ImpactCategoryOption[];
  readonly entityOptions?: readonly ImpactEntityOption[];
  readonly onFiltersChange: (filters: ImpactReportFilters) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const language = (i18n?.resolvedLanguage ?? 'ca') as SupportedLanguage;

  const reportValues: FilterValues = {
    startDate: report.period.startDate,
    endDate: report.period.endDate,
    categoryId: report.filters.categoryId ?? '',
    collaboratingEntityId: report.filters.collaboratingEntityId ?? '',
  };
  const [values, setValues] = useState<FilterValues>(reportValues);
  const [seenReportValues, setSeenReportValues] = useState<FilterValues>(reportValues);
  // The address can change from outside (Back, a link). Follow it during render, so the
  // field in use keeps its focus.
  if (!sameFilterValues(seenReportValues, reportValues)) {
    setSeenReportValues(reportValues);
    setValues(reportValues);
  }

  const periodIsReversed =
    isCompleteDate(values.startDate) &&
    isCompleteDate(values.endDate) &&
    values.startDate > values.endDate;

  function applyFilters(change: Partial<FilterValues>) {
    const next = { ...values, ...change };
    setValues(next);
    if (!isUsablePeriod(next.startDate, next.endDate)) return;
    onFiltersChange({
      startDate: next.startDate,
      endDate: next.endDate,
      ...(next.categoryId ? { categoryId: next.categoryId } : {}),
      ...(next.collaboratingEntityId ? { collaboratingEntityId: next.collaboratingEntityId } : {}),
    });
  }

  return (
    <div className="flex w-full flex-col gap-6">
      <Card
        asChild
        className={
          ENTITIES_ENABLED
            ? 'impact-no-print grid gap-4 md:grid-cols-2 xl:grid-cols-[repeat(4,minmax(0,1fr))_auto]'
            : 'impact-no-print grid gap-4 md:grid-cols-2 xl:grid-cols-[repeat(3,minmax(0,1fr))_auto]'
        }
      >
        <form data-testid="impact-report-filters" onSubmit={(event) => event.preventDefault()}>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('filterStartDate')}
            <Input
              name="startDate"
              type="date"
              value={values.startDate}
              onChange={(event) => applyFilters({ startDate: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('filterEndDate')}
            <Input
              name="endDate"
              type="date"
              value={values.endDate}
              aria-invalid={periodIsReversed ? true : undefined}
              onChange={(event) => applyFilters({ endDate: event.target.value })}
            />
          </label>
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('filterCategory')}
            <NativeSelect
              name="categoryId"
              value={values.categoryId}
              onChange={(event) => applyFilters({ categoryId: event.target.value })}
            >
              <option value="">{t('filterAllCategories')}</option>
              {categoryOptions.map((category) => (
                <option key={category.id} value={category.id}>
                  {resolveLocalizedText(category.name, language)?.text ?? category.name.ca}
                </option>
              ))}
            </NativeSelect>
          </label>
          {/* The entity filter waits for the entities (RAPP-997). */}
          {ENTITIES_ENABLED ? (
            <label className="flex flex-col gap-1.5 text-sm font-medium">
              {t('filterEntity')}
              <NativeSelect
                name="collaboratingEntityId"
                value={values.collaboratingEntityId}
                onChange={(event) => applyFilters({ collaboratingEntityId: event.target.value })}
              >
                <option value="">{t('filterAllEntities')}</option>
                {entityOptions.map((entity) => (
                  <option key={entity.id} value={entity.id}>
                    {entity.name}
                  </option>
                ))}
              </NativeSelect>
            </label>
          ) : null}
          <div
            className={
              ENTITIES_ENABLED
                ? 'flex items-end gap-2 *:flex-1 md:col-span-2 md:justify-end md:*:flex-none xl:col-span-1'
                : 'flex items-end gap-2 *:flex-1 md:justify-end md:*:flex-none'
            }
          >
            <Button type="button" variant="outline" size="lg" onClick={() => window.print()}>
              {t('impactPrint')}
            </Button>
          </div>
        </form>
      </Card>
      <ImpactReportView report={report} />
    </div>
  );
}
