import { useStepUp } from '@/components/auth/step-up';
import { ExportReasonFields, isExportReasonReady } from '@/components/data/export-reason-fields';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Field, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { downloadExportCsv, downloadExportXlsx } from '@/lib/data-export-download';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AttendanceStatus } from '@ramassa/shared/attendance';
import { useAuth } from '@ramassa/shared/auth';
import {
  attendanceListFieldsFor,
  attendanceListLabels,
  attendanceListScope,
  createAttendanceListExport,
  fetchAttendanceListFields,
  labelAttendanceList,
  type AttendanceListField,
  type DataExport,
} from '@ramassa/shared/data-exports';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';
import { attendanceStatusKey } from './attendance-status';

type ListAction = 'print' | 'csv' | 'xlsx';

interface Printable {
  readonly list: DataExport;
}

/**
 * A session's attendance list (RAPP-1033): staff choose the columns from Dades
 * de les jugadores and which players, then print it or download it. It is an
 * export like the ones on Exportacions, through the same database function:
 * the authenticator code first, the export permissions, a reason and a
 * confirmation once it holds a Sensitive field such as the document number,
 * and a line in the audit list.
 */
export function AttendanceListDialog({
  occurrenceId,
  title,
  subtitle,
  fileDate,
}: {
  readonly occurrenceId: string;
  readonly title: string;
  readonly subtitle: string;
  /** The session's day, for the file name. */
  readonly fileDate: string;
}) {
  const { t, i18n } = useTranslation('attendance');
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const { permissions } = useAuth();
  const withStepUp = useStepUp();
  const [open, setOpen] = useState(false);
  const [fields, setFields] = useState<readonly AttendanceListField[] | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [presentOnly, setPresentOnly] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [printable, setPrintable] = useState<Printable | null>(null);
  const labels = useMemo(
    () =>
      attendanceListLabels(fields ?? [], language, {
        firstName: t('listFirstName'),
        lastName: t('listLastName'),
        status: t('columnStatus'),
        statusValue: (status) => t(attendanceStatusKey(status as AttendanceStatus)),
      }),
    [fields, language, t],
  );

  // The fields load when the dialog first opens. On failure the list still
  // prints with the names and the marks.
  useEffect(() => {
    if (!open || fields !== null) return;
    const controller = new AbortController();
    void safeAsync(() => fetchAttendanceListFields(supabase, controller.signal)).then((result) => {
      if (!controller.signal.aborted) setFields(result.ok ? result.value : []);
    });
    return () => controller.abort();
  }, [fields, open]);

  // The printed list leaves the page as soon as the print dialog closes: it
  // can hold sensitive answers.
  useEffect(() => {
    if (printable === null) return;
    const clear = () => setPrintable(null);
    window.addEventListener('afterprint', clear, { once: true });
    window.print();
    return () => window.removeEventListener('afterprint', clear);
  }, [printable]);

  const offered = useMemo(
    () => attendanceListFieldsFor(fields ?? [], permissions),
    [fields, permissions],
  );
  const scope = attendanceListScope(offered, chosen);
  const ready = scope === 'default' || isExportReasonReady(reason, confirmed);

  function toggle(fieldId: string, checked: boolean) {
    setChosen((current) =>
      checked ? [...current, fieldId] : current.filter((id) => id !== fieldId),
    );
  }

  async function run(action: ListAction) {
    setOpen(false);
    setBusy(true);
    setNotice(null);
    const result = await safeAsync(async () => {
      const list = labelAttendanceList(
        await withStepUp(() =>
          createAttendanceListExport(supabase, {
            occurrenceId,
            fieldIds: [...chosen],
            presentOnly,
            scope,
            format: action === 'xlsx' ? 'xlsx' : 'csv',
            ...(scope === 'full' ? { reason, confirmed } : { confirmed: false }),
          }),
        ),
        labels,
      );
      const name = `ramassa-${t('listTitle')}-${fileDate}`;
      if (action === 'print') setPrintable({ list });
      else if (action === 'csv') downloadExportCsv(list, name);
      else await downloadExportXlsx(list, name);
    });
    if (result.ok) {
      if (scope === 'full') {
        setReason('');
        setConfirmed(false);
      }
    } else {
      setNotice(result.error.code === 'AUTH-9' ? t('errors:AUTH-9') : t('admin:exportFailed'));
    }
    setBusy(false);
  }

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            data-testid="attendance-list-open"
          >
            {t('listOpen')}
          </Button>
        </DialogTrigger>
        <DialogContent data-testid="attendance-list-dialog">
          <DialogTitle>{t('listTitle')}</DialogTitle>
          <FieldSet>
            <FieldLegend variant="label">{t('listPlayers')}</FieldLegend>
            <ToggleGroup
              type="single"
              variant="outline"
              value={presentOnly ? 'present' : 'all'}
              onValueChange={(next) => {
                if (next !== '') setPresentOnly(next === 'present');
              }}
              aria-label={t('listPlayers')}
              data-testid="attendance-list-players"
            >
              <ToggleGroupItem
                value="all"
                className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {t('listPlayersAll')}
              </ToggleGroupItem>
              <ToggleGroupItem
                value="present"
                className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
              >
                {t('listPlayersPresent')}
              </ToggleGroupItem>
            </ToggleGroup>
          </FieldSet>
          {offered.length === 0 ? null : (
            <FieldSet>
              <FieldLegend variant="label">{t('listColumns')}</FieldLegend>
              <div className="grid gap-2 sm:grid-cols-2" data-testid="attendance-list-fields">
                {offered.map((field) => {
                  const id = `attendance-list-field-${field.id}`;
                  return (
                    <Field key={field.id} orientation="horizontal">
                      <Checkbox
                        id={id}
                        checked={chosen.includes(field.id)}
                        onCheckedChange={(checked) => toggle(field.id, checked === true)}
                      />
                      <FieldLabel htmlFor={id} className="font-normal">
                        {resolveLocalizedText(field.label, language)?.text ?? field.label.ca}
                      </FieldLabel>
                    </Field>
                  );
                })}
              </div>
            </FieldSet>
          )}
          {scope === 'full' ? (
            <ExportReasonFields
              reason={reason}
              confirmed={confirmed}
              onReasonChange={setReason}
              onConfirmedChange={setConfirmed}
            />
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button type="button" disabled={!ready} onClick={() => void run('print')}>
              {t('listPrint')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!ready}
              onClick={() => void run('csv')}
            >
              {t('admin:exportCsv')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!ready}
              onClick={() => void run('xlsx')}
            >
              {t('admin:exportXlsx')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      {notice === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {notice}
        </p>
      )}
      {printable === null ? null : (
        <div className="attendance-print-list hidden print:block" data-testid="attendance-print">
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="mb-4 text-sm">{subtitle}</p>
          <Table>
            <TableHeader>
              <TableRow>
                {printable.list.columns.map((column) => (
                  <TableHead key={column}>{column}</TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {printable.list.rows.map((row, index) => (
                // A list has no id column; its order is the database's.
                <TableRow key={index}>
                  {printable.list.columns.map((column) => (
                    <TableCell key={column}>{row[column] ?? ''}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}
