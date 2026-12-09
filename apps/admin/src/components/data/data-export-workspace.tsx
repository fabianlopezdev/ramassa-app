import { useStepUp } from '@/components/auth/step-up';
import { AuditChanges, useAuditValueText } from '@/components/data/audit-changes';
import { Page } from '@/components/layout/page';
import { FilterSelect } from '@/components/ui-patterns/filter-select';
import { Button } from '@/components/ui/button';
import { Card, CardTitle, TableCard } from '@/components/ui/card';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Textarea } from '@/components/ui/textarea';
import { auditElementName } from '@/lib/audit-changes';
import { auditFormLink, type AuditFormFacts } from '@/lib/audit-form-links';
import { downloadExportCsv, downloadExportXlsx } from '@/lib/data-export-download';
import type { DataExportSearch } from '@/lib/data-export-search';
import { isReversedPeriod, isUsableOpenPeriod } from '@/lib/date-period';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AUDIT_ACTION_GROUPS,
  AUDIT_TARGET_TYPES,
  auditActionGroupLabelKey,
  auditActionLabelKey,
  auditTargetTypeLabelKey,
} from '@ramassa/shared/audit-actions';
import {
  createDataExport,
  fetchAuditLogActors,
  fetchAuditLogPage,
  type AuditLogActor,
  type AuditLogPage,
  type DataExportRequest,
} from '@ramassa/shared/data-exports';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';

function filename(dataset: string, scope: string) {
  return `ramassa-${dataset}-${scope}-${new Date().toISOString().slice(0, 10)}`;
}

function ExportButton({
  label,
  disabled,
  onClick,
}: {
  readonly label: string;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button type="button" disabled={disabled} onClick={onClick}>
      {label}
    </Button>
  );
}

function DefaultExportControls({
  dataset,
  startDate,
  endDate,
  busy,
  onExport,
}: {
  readonly dataset: DataExportRequest['dataset'];
  readonly startDate: string;
  readonly endDate: string;
  readonly busy: boolean;
  readonly onExport: (request: DataExportRequest) => void;
}) {
  const { t } = useTranslation('admin');
  const base = {
    dataset,
    scope: 'default' as const,
    ...(startDate === '' ? {} : { startDate }),
    ...(endDate === '' ? {} : { endDate }),
  };
  return (
    <Card asChild className="space-y-3">
      <section>
        <CardTitle asChild>
          <h2>{t('exportDefaultTitle')}</h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('exportDefaultDescription')}</p>
        <div className="flex flex-wrap gap-3">
          <ExportButton
            label={t('exportCsv')}
            disabled={busy}
            onClick={() => onExport({ ...base, format: 'csv', confirmed: false })}
          />
          <ExportButton
            label={t('exportXlsx')}
            disabled={busy}
            onClick={() => onExport({ ...base, format: 'xlsx', confirmed: false })}
          />
        </div>
      </section>
    </Card>
  );
}

function FullExportControls({
  dataset,
  startDate,
  endDate,
  busy,
  onExport,
}: {
  readonly dataset: DataExportRequest['dataset'];
  readonly startDate: string;
  readonly endDate: string;
  readonly busy: boolean;
  readonly onExport: (request: DataExportRequest) => void;
}) {
  const { t } = useTranslation('admin');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const disabled = busy || !confirmed || reason.trim().length < 10;
  const base = {
    dataset,
    scope: 'full' as const,
    reason,
    confirmed,
    ...(startDate === '' ? {} : { startDate }),
    ...(endDate === '' ? {} : { endDate }),
  };
  return (
    <Card asChild tone="destructive" className="space-y-3">
      <section>
        <CardTitle asChild>
          <h2>{t('exportFullTitle')}</h2>
        </CardTitle>
        <p className="text-sm text-muted-foreground">{t('exportFullDescription')}</p>
        <label className="grid gap-2 text-sm font-medium">
          {t('exportReason')}
          <Textarea
            value={reason}
            maxLength={500}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <label className="flex min-h-12 items-center gap-3 text-sm">
          <input
            type="checkbox"
            checked={confirmed}
            className="size-5"
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          {t('exportFullConfirm')}
        </label>
        <div className="flex flex-wrap gap-3">
          <ExportButton
            label={t('exportFullCsv')}
            disabled={disabled}
            onClick={() => onExport({ ...base, format: 'csv' })}
          />
          <ExportButton
            label={t('exportFullXlsx')}
            disabled={disabled}
            onClick={() => onExport({ ...base, format: 'xlsx' })}
          />
        </div>
      </section>
    </Card>
  );
}

type AuditRow = AuditLogPage['rows'][number];
type AuditForms = ReadonlyMap<string, AuditFormFacts>;
const NO_AUDIT_FORMS: AuditForms = new Map();

/**
 * The kind of each form a page's rows name, so a row opens the page where that
 * form is edited. A failed read leaves the titles without a link.
 */
async function fetchAuditForms(page: AuditLogPage): Promise<AuditForms> {
  const ids = [
    ...new Set(
      page.rows.filter((row) => row.target_type === 'custom_form').map((row) => row.target_id),
    ),
  ];
  if (ids.length === 0) return NO_AUDIT_FORMS;
  const { data, error } = await supabase
    .from('custom_forms')
    .select('id, kind, system_key')
    .in('id', ids);
  if (error) return NO_AUDIT_FORMS;
  return new Map(
    data.map((form) => [form.id, { id: form.id, kind: form.kind, systemKey: form.system_key }]),
  );
}

/** One page of the audit log with the forms its rows name. */
async function loadAuditPage(
  request: Parameters<typeof fetchAuditLogPage>[1],
): Promise<{ readonly page: AuditLogPage; readonly forms: AuditForms }> {
  const page = await fetchAuditLogPage(supabase, request);
  return { page, forms: await fetchAuditForms(page) };
}

/** What the row was done to: the type, then its name or title when it still exists. */
function AuditTarget({ row, forms }: { readonly row: AuditRow; readonly forms: AuditForms }) {
  const { t, i18n } = useTranslation('admin');
  const showValue = useAuditValueText();
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const title =
    row.target_title === null || row.target_title === undefined
      ? undefined
      : resolveLocalizedText(row.target_title, language)?.text;
  let name: ReactNode = null;
  if (row.target_missing === true)
    name = row.target_type === 'profile' ? t('auditPersonGone') : t('auditTargetGone');
  else if (row.target_is_participant === true && row.target_name)
    name = (
      <Link
        to="/participants/$participantId"
        params={{ participantId: row.target_id }}
        className="font-medium underline-offset-4 hover:underline"
      >
        {row.target_name}
      </Link>
    );
  else if (row.target_name) name = row.target_name;
  else if (title !== undefined) {
    const link = row.target_type === 'custom_form' ? auditFormLink(forms.get(row.target_id)) : null;
    name =
      link === null ? (
        title
      ) : (
        <Link {...link} className="font-medium underline-offset-4 hover:underline">
          {title}
        </Link>
      );
  }
  // A row the database names nothing for (a notification, a field, a screen) reads
  // the title or name stored in its changes, when it has one.
  const elementName = name === null ? auditElementName(row.changes) : null;
  if (elementName !== null) name = showValue(elementName);
  return (
    <div className="grid gap-0.5">
      <span className="text-xs text-muted-foreground">
        {t(auditTargetTypeLabelKey(row.target_type), { defaultValue: row.target_type })}
      </span>
      {name === null ? null : <span>{name}</span>}
    </div>
  );
}

function AuditTable({
  page,
  forms,
  isLoading,
}: {
  readonly page: AuditLogPage | null;
  readonly forms: AuditForms;
  readonly isLoading: boolean;
}) {
  const { t, i18n } = useTranslation('admin');
  const language = i18n.resolvedLanguage ?? 'ca';
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: MADRID_TIME_ZONE }),
    [language],
  );
  // 24-hour clock in every language: the club reads times that way.
  const timeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(language, {
        timeStyle: 'medium',
        hourCycle: 'h23',
        timeZone: MADRID_TIME_ZONE,
      }),
    [language],
  );
  if (page === null) return <p className="text-sm text-muted-foreground">{t('auditLoading')}</p>;
  if (page.rows.length === 0)
    return <p className="text-sm text-muted-foreground">{t('auditEmpty')}</p>;
  const cell = 'align-top break-words whitespace-normal';
  return (
    <TableCard aria-busy={isLoading} className={isLoading ? 'opacity-60' : undefined}>
      <Table className="table-fixed">
        <colgroup>
          <col className="w-36" />
          <col className="w-44" />
          <col className="w-56" />
          <col className="w-48" />
          <col />
        </colgroup>
        <TableHeader>
          <TableRow>
            <TableHead>{t('auditWhen')}</TableHead>
            <TableHead>{t('auditActor')}</TableHead>
            <TableHead>{t('auditAction')}</TableHead>
            <TableHead>{t('auditTarget')}</TableHead>
            <TableHead>{t('auditDetails')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {page.rows.map((row) => {
            const at = new Date(row.created_at);
            return (
              <TableRow key={row.id}>
                <TableCell className={cell}>
                  <time dateTime={row.created_at} className="grid">
                    <span>{dateFormatter.format(at)}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {timeFormatter.format(at)}
                    </span>
                  </time>
                </TableCell>
                <TableCell className={cell}>{row.actor_name || t('auditPersonGone')}</TableCell>
                <TableCell className={cell}>
                  {t(auditActionLabelKey(row.action), { defaultValue: row.action })}
                </TableCell>
                <TableCell className={cell}>
                  <AuditTarget row={row} forms={forms} />
                </TableCell>
                <TableCell className={cell}>
                  <AuditChanges changes={row.changes} fieldLabels={row.field_labels} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableCard>
  );
}

export function DataExportWorkspace({
  search,
  onSearchChange,
}: {
  readonly search: DataExportSearch;
  readonly onSearchChange: (search: DataExportSearch) => void;
}) {
  const { t } = useTranslation('admin');
  // Every export asks for a fresh authenticator code first (RAPP-235).
  const withStepUp = useStepUp();
  const [dataset, setDataset] = useState<DataExportRequest['dataset']>('participants');
  const [exportStart, setExportStart] = useState('');
  const [exportEnd, setExportEnd] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [auditPage, setAuditPage] = useState<AuditLogPage | null>(null);
  const [auditForms, setAuditForms] = useState<AuditForms>(NO_AUDIT_FORMS);
  const [auditError, setAuditError] = useState(false);
  const [auditLoading, setAuditLoading] = useState(true);
  const [actors, setActors] = useState<readonly AuditLogActor[]>([]);
  const startId = useId();
  const endId = useId();
  // The audit dates as typed (RAPP-1003): the address takes them only once the
  // period is usable, so a year typed digit by digit reloads nothing.
  const searchPeriod = { start: search.start ?? '', end: search.end ?? '' };
  const [typedPeriod, setTypedPeriod] = useState(searchPeriod);
  const [seenPeriod, setSeenPeriod] = useState(searchPeriod);
  // The address can change from outside (Back, a link). Follow it during render, so the
  // field in use keeps its focus.
  if (seenPeriod.start !== searchPeriod.start || seenPeriod.end !== searchPeriod.end) {
    setSeenPeriod(searchPeriod);
    setTypedPeriod(searchPeriod);
  }
  const periodIsReversed = isReversedPeriod(typedPeriod.start, typedPeriod.end);

  // The person filter's list. On failure it stays empty and the page still works.
  useEffect(() => {
    let cancelled = false;
    void safeAsync(() => fetchAuditLogActors(supabase)).then((result) => {
      if (!cancelled && result.ok) setActors(result.value);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const actionGroups = useMemo(
    () =>
      AUDIT_ACTION_GROUPS.map((group) => ({
        label: t(auditActionGroupLabelKey(group.key)),
        options: group.codes.map((code) => ({
          value: code,
          label: t(auditActionLabelKey(code), { defaultValue: code }),
        })),
      })),
    [t],
  );
  const targetTypeOptions = useMemo(
    () =>
      AUDIT_TARGET_TYPES.filter(
        (type) => type !== 'collaborating_entity' && type !== 'entity_referral',
      )
        .map((type) => ({ value: type, label: t(auditTargetTypeLabelKey(type)) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [t],
  );

  useEffect(() => {
    let cancelled = false;
    // The rows on screen stay until the new ones arrive, so the page keeps its height
    // and the reader keeps her place (RAPP-1003).
    setAuditLoading(true);
    setAuditError(false);
    void safeAsync(() =>
      loadAuditPage({
        ...(search.actor === undefined ? {} : { actorId: search.actor }),
        ...(search.action === undefined ? {} : { action: search.action }),
        ...(search.targetType === undefined ? {} : { targetType: search.targetType }),
        ...(search.target === undefined ? {} : { targetId: search.target }),
        ...(search.start === undefined ? {} : { startDate: search.start }),
        ...(search.end === undefined ? {} : { endDate: search.end }),
        ...(search.cursorAt === undefined ? {} : { cursorCreatedAt: search.cursorAt }),
        ...(search.cursorId === undefined ? {} : { cursorId: search.cursorId }),
      }),
    ).then((result) => {
      if (cancelled) return;
      setAuditLoading(false);
      if (result.ok) {
        setAuditPage(result.value.page);
        setAuditForms(result.value.forms);
      } else setAuditError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [search]);

  async function exportData(request: DataExportRequest) {
    setBusy(true);
    setNotice(null);
    const result = await safeAsync(async () => {
      const exportData = await withStepUp(() => createDataExport(supabase, request));
      const name = filename(exportData.dataset, exportData.scope);
      if (exportData.format === 'csv') downloadExportCsv(exportData, name);
      else await downloadExportXlsx(exportData, name);
      return exportData;
    });
    if (result.ok) {
      const exportData = result.value;
      setNotice(t('exportComplete', { count: exportData.rows.length }));
      const refreshed = await safeAsync(() => loadAuditPage({}));
      if (refreshed.ok) {
        setAuditPage(refreshed.value.page);
        setAuditForms(refreshed.value.forms);
      }
    } else {
      setNotice(result.error.code === 'AUTH-9' ? t('errors:AUTH-9') : t('exportFailed'));
    }
    setBusy(false);
  }

  // Every audit filter applies at once and starts again from the first page.
  function apply(next: Partial<DataExportSearch>) {
    onSearchChange({ ...search, ...next, cursorAt: undefined, cursorId: undefined });
  }

  // A date applies once the period is usable: each end empty or complete, in order.
  function applyPeriod(change: Partial<typeof typedPeriod>) {
    const next = { ...typedPeriod, ...change };
    setTypedPeriod(next);
    if (!isUsableOpenPeriod(next.start, next.end)) return;
    if (next.start === searchPeriod.start && next.end === searchPeriod.end) return;
    apply({ start: next.start || undefined, end: next.end || undefined });
  }

  return (
    <Page className="gap-8">
      <header className="space-y-2">
        <h1 className="text-xl font-semibold">{t('exportTitle')}</h1>
        <p className="text-sm text-muted-foreground">{t('exportDescription')}</p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <label className="grid gap-2 text-sm font-medium">
          {t('exportDataset')}
          <NativeSelect
            value={dataset}
            onChange={(event) => setDataset(event.target.value as DataExportRequest['dataset'])}
          >
            <option value="participants">{t('exportParticipants')}</option>
            <option value="custom_answers">{t('exportCustomAnswers')}</option>
            <option value="consents">{t('exportConsents')}</option>
            <option value="attendance">{t('exportAttendance')}</option>
            <option value="events">{t('exportEvents')}</option>
          </NativeSelect>
        </label>
        <label className="grid gap-2 text-sm font-medium">
          {t('filterStartDate')}
          <Input
            type="date"
            value={exportStart}
            onChange={(event) => setExportStart(event.target.value)}
          />
        </label>
        <label className="grid gap-2 text-sm font-medium">
          {t('filterEndDate')}
          <Input
            type="date"
            value={exportEnd}
            onChange={(event) => setExportEnd(event.target.value)}
          />
        </label>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <DefaultExportControls
          dataset={dataset}
          startDate={exportStart}
          endDate={exportEnd}
          busy={busy}
          onExport={(request) => void exportData(request)}
        />
        <FullExportControls
          dataset={dataset}
          startDate={exportStart}
          endDate={exportEnd}
          busy={busy}
          onExport={(request) => void exportData(request)}
        />
      </div>
      {notice === null ? null : (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      )}

      <section className="space-y-4">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t('auditTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('auditRetention')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="audit-filters">
          <FilterSelect
            label={t('auditActor')}
            value={search.actor ?? ''}
            allLabel={t('auditPersonAll')}
            options={actors.map((actor) => ({
              value: actor.id,
              label: actor.name || t('auditPersonGone'),
            }))}
            onSelect={(value) => apply({ actor: value || undefined })}
          />
          <FilterSelect
            label={t('auditAction')}
            value={search.action ?? ''}
            allLabel={t('auditActionAll')}
            options={[]}
            groups={actionGroups}
            onSelect={(value) => apply({ action: value || undefined })}
          />
          <FilterSelect
            label={t('auditTargetType')}
            value={search.targetType ?? ''}
            allLabel={t('auditTargetTypeAll')}
            options={targetTypeOptions}
            onSelect={(value) => apply({ targetType: value || undefined })}
          />
          <Field className="min-w-0">
            <FieldLabel htmlFor={startId}>{t('filterStartDate')}</FieldLabel>
            <Input
              id={startId}
              type="date"
              value={typedPeriod.start}
              onChange={(event) => applyPeriod({ start: event.target.value })}
            />
          </Field>
          <Field className="min-w-0">
            <FieldLabel htmlFor={endId}>{t('filterEndDate')}</FieldLabel>
            <Input
              id={endId}
              type="date"
              value={typedPeriod.end}
              aria-invalid={periodIsReversed ? true : undefined}
              onChange={(event) => applyPeriod({ end: event.target.value })}
            />
          </Field>
        </div>
        {search.target === undefined ? null : (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => apply({ target: undefined })}
              aria-label={t('auditClearTarget')}
            >
              {t('auditTargetFiltered')}
              <X aria-hidden data-icon="inline-end" />
            </Button>
          </div>
        )}
        {auditError ? (
          <p role="alert" className="text-sm text-destructive">
            {t('auditFailed')}
          </p>
        ) : (
          <AuditTable page={auditPage} forms={auditForms} isLoading={auditLoading} />
        )}
        {auditPage?.has_more &&
        auditPage.next_cursor_created_at !== null &&
        auditPage.next_cursor_id !== null ? (
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              onSearchChange({
                ...search,
                cursorAt: auditPage.next_cursor_created_at ?? undefined,
                cursorId: auditPage.next_cursor_id ?? undefined,
              })
            }
          >
            {t('auditNext')}
          </Button>
        ) : null}
      </section>
    </Page>
  );
}
