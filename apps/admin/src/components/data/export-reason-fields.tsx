import { Textarea } from '@/components/ui/textarea';
import { useTranslation } from 'react-i18next';

/** The shortest reason the database accepts for a full export. */
const EXPORT_REASON_MIN_LENGTH = 10;

/**
 * What a full export asks before it runs: the reason and the confirmation.
 * One piece for the Exportacions page and a session's attendance list
 * (RAPP-1033), so both ask the same thing in the same words.
 */
export function ExportReasonFields({
  reason,
  confirmed,
  onReasonChange,
  onConfirmedChange,
}: {
  readonly reason: string;
  readonly confirmed: boolean;
  readonly onReasonChange: (reason: string) => void;
  readonly onConfirmedChange: (confirmed: boolean) => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <>
      <label className="grid gap-2 text-sm font-medium">
        {t('exportReason')}
        <Textarea
          value={reason}
          maxLength={500}
          onChange={(event) => onReasonChange(event.target.value)}
        />
      </label>
      <label className="flex min-h-12 items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={confirmed}
          className="size-5"
          onChange={(event) => onConfirmedChange(event.target.checked)}
        />
        {t('exportFullConfirm')}
      </label>
    </>
  );
}

/** Whether a full export may run: confirmed, with a reason long enough. */
export function isExportReasonReady(reason: string, confirmed: boolean): boolean {
  return confirmed && reason.trim().length >= EXPORT_REASON_MIN_LENGTH;
}
