import { BackLink } from '@/components/layout/back-link';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Card, CardTitle, TableCard } from '@/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ATTENDANCE_STATUSES,
  calculateAttendanceRate,
  type AttendanceParticipantStats,
  type AttendanceReportRow,
  type AttendanceSheet,
  type AttendanceStatus,
} from '@ramassa/shared/attendance';
import { useAuth } from '@ramassa/shared/auth';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';
import { AttendanceListDialog } from './attendance-list-dialog';
import { useAttendanceMarking } from './attendance-marking';
import { attendanceStatusKey } from './attendance-status';

function StatusBadge({ status }: { readonly status: AttendanceStatus }) {
  const { t } = useTranslation('attendance');
  return (
    <Badge variant={status === 'present' ? 'default' : 'outline'}>
      {t(attendanceStatusKey(status))}
    </Badge>
  );
}

function AttendanceTotalsCards({
  present,
  absent,
  excused,
  punctual,
  notPunctual,
}: {
  readonly present: number;
  readonly absent: number;
  readonly excused: number;
  /** Among the Present marks, those staff said came on time or late (RAPP-1032). */
  readonly punctual: number;
  readonly notPunctual: number;
}) {
  const { t } = useTranslation('attendance');
  const rate = calculateAttendanceRate({ present, absent, excused });
  return (
    <dl className="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
      <StatCard label={t('reportRate')} value={`${rate.toFixed(2)}%`} testId="attendance-rate" />
      <StatCard label={t('statusPresent')} value={present} />
      <StatCard label={t('statusAbsent')} value={absent} />
      <StatCard label={t('statusExcused')} value={excused} />
      <StatCard label={t('statusPunctual')} value={punctual} testId="attendance-punctual" />
      <StatCard
        label={t('statusNotPunctual')}
        value={notPunctual}
        testId="attendance-not-punctual"
      />
    </dl>
  );
}

/** The ToggleGroup value of a punctuality: empty while nothing is said. */
function punctualityValue(punctual: boolean | null): string {
  if (punctual === null) return '';
  return punctual ? 'punctual' : 'not_punctual';
}

function PunctualityBadge({ punctual }: { readonly punctual: boolean | null }) {
  const { t } = useTranslation('attendance');
  if (punctual === null) return null;
  return <Badge variant="outline">{t(punctual ? 'statusPunctual' : 'statusNotPunctual')}</Badge>;
}

function StatCard({
  label,
  value,
  testId,
}: {
  readonly label: string;
  readonly value: string | number;
  readonly testId?: string;
}) {
  return (
    <Card>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </Card>
  );
}

export function AttendanceOccurrenceReport({ sheet: loaded }: { readonly sheet: AttendanceSheet }) {
  const { t, i18n } = useTranslation('attendance');
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const { permissions } = useAuth();
  const canMark = permissions.has('attendance.mark');
  const canExportList = permissions.has('export.attendance');
  const { sheet, statusOf, punctualOf, errorOf, mark, markPunctual } = useAttendanceMarking(loaded);
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        dateStyle: 'long',
        timeStyle: 'short',
        timeZone: 'Europe/Madrid',
      }),
    [language],
  );
  const { participants } = sheet;
  const title = resolveLocalizedText(sheet.event.title, language)?.text ?? sheet.event.title.ca;
  const subtitle = `${dateFormatter.format(new Date(sheet.occurrence.starts_at))} · ${sheet.event.location}`;
  const counts = { present: 0, absent: 0, excused: 0, punctual: 0, notPunctual: 0 };
  for (const participant of participants) {
    const status = statusOf(participant);
    if (status !== null) counts[status] += 1;
    const punctual = punctualOf(participant);
    if (punctual === true) counts.punctual += 1;
    if (punctual === false) counts.notPunctual += 1;
  }
  const marked = counts.present + counts.absent + counts.excused;

  return (
    <Page>
      <BackLink to="/attendance">{t('reportBack')}</BackLink>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        {canExportList && participants.length > 0 ? (
          <div className="flex flex-col items-end gap-1">
            <AttendanceListDialog
              occurrenceId={sheet.occurrence.id}
              title={title}
              subtitle={subtitle}
              fileDate={sheet.occurrence.starts_at.slice(0, 10)}
            />
          </div>
        ) : null}
      </header>
      {participants.length === 0 ? (
        <Card className="flex min-h-48 flex-col items-center justify-center gap-2 text-center">
          <CardTitle asChild>
            <h2>{t('noParticipantsTitle')}</h2>
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('noParticipantsBody')}</p>
        </Card>
      ) : (
        <>
          <AttendanceTotalsCards {...counts} />
          <p className="text-sm text-muted-foreground" data-testid="attendance-summary">
            {t('summary', { marked, expected: participants.length })}
          </p>
          <TableCard>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('reportParticipant')}</TableHead>
                  <TableHead>{t('columnStatus')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {participants.map((participant) => {
                  const name = `${participant.first_name} ${participant.last_name}`;
                  const status = statusOf(participant);
                  const punctual = punctualOf(participant);
                  const errorCode = errorOf(participant.id);
                  return (
                    <TableRow key={participant.id} data-testid={`attendance-row-${participant.id}`}>
                      <TableCell>
                        <span className="flex flex-wrap items-center gap-2">
                          {name}
                          {participant.signed_up ? (
                            <Badge variant="outline">{t('signedUp')}</Badge>
                          ) : null}
                        </span>
                      </TableCell>
                      <TableCell>
                        {canMark ? (
                          <div className="flex flex-col gap-1">
                            <ToggleGroup
                              type="single"
                              variant="outline"
                              size="sm"
                              value={status ?? ''}
                              onValueChange={(next) => {
                                // Pressing the chosen one again keeps it: the database cannot unmark.
                                if (next !== '') void mark(participant, next as AttendanceStatus);
                              }}
                              aria-label={t('markRowLabel', { name })}
                              data-testid={`attendance-mark-${participant.id}`}
                            >
                              {ATTENDANCE_STATUSES.map((value) => (
                                <ToggleGroupItem
                                  key={value}
                                  value={value}
                                  className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                                >
                                  {t(attendanceStatusKey(value))}
                                </ToggleGroupItem>
                              ))}
                            </ToggleGroup>
                            {/*
                              After Present, punctual or not (RAPP-1032). The line keeps its
                              place while hidden, so the row does not grow when it appears.
                              Pressing the chosen one again takes the choice back.
                            */}
                            <ToggleGroup
                              type="single"
                              variant="outline"
                              size="sm"
                              value={punctualityValue(punctual)}
                              onValueChange={(next) => {
                                void markPunctual(
                                  participant,
                                  next === '' ? null : next === 'punctual',
                                );
                              }}
                              aria-label={t('punctualRowLabel', { name })}
                              aria-hidden={status !== 'present'}
                              inert={status !== 'present'}
                              className={status === 'present' ? undefined : 'invisible'}
                              data-testid={`attendance-punctual-${participant.id}`}
                            >
                              <ToggleGroupItem
                                value="punctual"
                                className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                              >
                                {t('statusPunctual')}
                              </ToggleGroupItem>
                              <ToggleGroupItem
                                value="not_punctual"
                                className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
                              >
                                {t('statusNotPunctual')}
                              </ToggleGroupItem>
                            </ToggleGroup>
                            {errorCode === null ? null : (
                              <p role="alert" className="text-sm text-destructive">
                                {t(`errors:${errorCode}`)}
                              </p>
                            )}
                          </div>
                        ) : status === null ? (
                          <span className="text-muted-foreground">{t('statusUnmarked')}</span>
                        ) : (
                          <span className="flex flex-wrap items-center gap-2">
                            <StatusBadge status={status} />
                            <PunctualityBadge punctual={punctual} />
                          </span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableCard>
        </>
      )}
    </Page>
  );
}

/**
 * A participant's attendance history without card chrome: it is drawn as the
 * "Assistència" panel inside the Activitat card (RAPP-1018).
 */
export function ParticipantAttendanceHistory({
  stats,
  history,
}: {
  readonly stats: AttendanceParticipantStats | null;
  readonly history: readonly AttendanceReportRow[];
}) {
  const { t, i18n } = useTranslation('attendance');
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'Europe/Madrid' }),
    [language],
  );
  return (
    <div className="flex flex-col gap-4" data-testid="participant-attendance-history">
      <p className="text-start text-sm text-muted-foreground">{t('reportExcusedHelp')}</p>
      {stats === null ? (
        <p className="text-sm text-muted-foreground">{t('participantHistoryEmpty')}</p>
      ) : (
        <>
          <AttendanceTotalsCards
            present={stats.present_count}
            absent={stats.absent_count}
            excused={stats.excused_count}
            punctual={stats.punctual_count ?? 0}
            notPunctual={stats.not_punctual_count ?? 0}
          />
          <ul className="divide-y rounded-lg border">
            {history.map((row) => (
              <li
                key={row.attendance_id}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div>
                  <p className="font-medium">
                    {resolveLocalizedText(row.event_title, language)?.text ?? row.event_title.ca}
                  </p>
                  <time className="text-sm text-muted-foreground" dateTime={row.starts_at}>
                    {dateFormatter.format(new Date(row.starts_at))}
                  </time>
                </div>
                <span className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={row.status} />
                  <PunctualityBadge punctual={row.punctual ?? null} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
