import { DataTable } from '@/components/data-table/data-table';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TableCard } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Link, useNavigate } from '@tanstack/react-router';
import type { ColumnDef, SortingState } from '@tanstack/react-table';
import { CheckCircle2, Circle, Clock3, X } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type {
  AttendanceOverviewRow,
  AttendanceOverviewSearch,
  AttendanceOverviewState,
} from '@ramassa/shared/attendance';
import { useAuth } from '@ramassa/shared/auth';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';

const noSorting: SortingState = [];
const ignoreSorting = () => undefined;

function statusIcon(state: AttendanceOverviewState) {
  if (state === 'complete') return CheckCircle2;
  if (state === 'in_progress') return Clock3;
  return Circle;
}

function statusKey(state: AttendanceOverviewState) {
  if (state === 'complete') return 'stateComplete' as const;
  if (state === 'in_progress') return 'stateInProgress' as const;
  return 'stateEmpty' as const;
}

export function AttendanceOverview({
  rows,
  search,
}: {
  readonly rows: readonly AttendanceOverviewRow[];
  readonly search: AttendanceOverviewSearch;
}) {
  const { t, i18n } = useTranslation('attendance');
  const navigate = useNavigate({ from: '/attendance' });
  const { permissions } = useAuth();
  const canMark = permissions.has('attendance.mark');
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Europe/Madrid',
      }),
    [language],
  );

  function applySearch(next: Partial<AttendanceOverviewSearch>, replace = false) {
    void navigate({ search: (previous) => ({ ...previous, ...next }), replace });
  }

  const columns = useMemo<ColumnDef<AttendanceOverviewRow, unknown>[]>(
    () => [
      {
        id: 'event',
        header: t('columnEvent'),
        enableSorting: false,
        cell: ({ row }) => (
          <div className="flex min-w-52 flex-col gap-1">
            <Link
              to="/attendance/$occurrenceId"
              params={{ occurrenceId: row.original.occurrence_id }}
              className="font-medium underline-offset-4 hover:underline"
            >
              {resolveLocalizedText(row.original.title, language)?.text ?? row.original.title.ca}
            </Link>
            <span className="text-sm text-muted-foreground">{row.original.location}</span>
          </div>
        ),
      },
      {
        id: 'start',
        header: t('columnStart'),
        enableSorting: false,
        cell: ({ row }) => (
          <time dateTime={row.original.starts_at}>
            {dateFormatter.format(new Date(row.original.starts_at))}
          </time>
        ),
      },
      {
        id: 'progress',
        header: t('columnProgress'),
        enableSorting: false,
        cell: ({ row }) => (
          <span
            className="tabular-nums"
            data-testid={`attendance-progress-${row.original.occurrence_id}`}
          >
            {row.original.marked_count} / {row.original.expected_count}
          </span>
        ),
      },
      {
        id: 'status',
        header: t('columnStatus'),
        enableSorting: false,
        cell: ({ row }) => {
          const Icon = statusIcon(row.original.state);
          const occurrenceId = row.original.occurrence_id;
          return (
            <div className="flex items-center justify-between gap-3">
              <Badge
                variant={row.original.state === 'complete' ? 'default' : 'outline'}
                data-testid={`attendance-status-${occurrenceId}`}
              >
                <Icon aria-hidden="true" />
                {t(statusKey(row.original.state))}
              </Badge>
              {canMark ? (
                <Button asChild variant="outline" size="sm">
                  <Link
                    to="/attendance/$occurrenceId"
                    params={{ occurrenceId }}
                    data-testid={`attendance-open-${occurrenceId}`}
                  >
                    {t('markAction')}
                  </Link>
                </Button>
              ) : null}
            </div>
          );
        },
      },
    ],
    [canMark, dateFormatter, language, t],
  );

  return (
    <Page>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('overviewTitle')}</h1>
        <p className="text-sm text-muted-foreground">
          {t('overviewSummary', { count: rows.length })}
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('searchLabel')}</span>
          <Input
            type="search"
            value={search.q}
            placeholder={t('searchPlaceholder')}
            data-testid="attendance-search"
            onChange={(event) => applySearch({ q: event.target.value }, true)}
          />
        </label>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('filterLabel')}</span>
          <NativeSelect
            value={search.status}
            data-testid="attendance-status-filter"
            onChange={(event) =>
              applySearch({ status: event.target.value as AttendanceOverviewSearch['status'] })
            }
          >
            <option value="all">{t('filterAll')}</option>
            <option value="empty">{t('stateEmpty')}</option>
            <option value="in_progress">{t('stateInProgress')}</option>
            <option value="complete">{t('stateComplete')}</option>
          </NativeSelect>
        </label>
      </div>
      {/* One activity's sessions, opened from its page in Activitats (RAPP-1033). */}
      {search.event === undefined ? null : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-label={t('eventFilterClear')}
            data-testid="attendance-event-filter"
            onClick={() => applySearch({ event: undefined })}
          >
            {rows[0] === undefined
              ? t('columnEvent')
              : (resolveLocalizedText(rows[0].title, language)?.text ?? rows[0].title.ca)}
            <X aria-hidden data-icon="inline-end" />
          </Button>
        </div>
      )}

      <TableCard>
        <DataTable
          columns={columns}
          rows={rows}
          sorting={noSorting}
          onSortingChange={ignoreSorting}
          empty={
            <div className="flex min-h-48 flex-col items-center justify-center gap-2 p-6 text-center">
              <h2 className="text-lg font-semibold">{t('emptyTitle')}</h2>
              <p className="text-sm text-muted-foreground">{t('emptyBody')}</p>
            </div>
          }
        />
      </TableCard>
    </Page>
  );
}
