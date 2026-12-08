/** The details of one audit row as labelled lines, with the raw rest on request (RAPP-1003). */
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { describeAuditChanges, isLocalizedText } from '@/lib/audit-changes';
import { useTranslation } from 'react-i18next';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';

export function AuditChanges({
  changes,
  fieldLabels,
}: {
  readonly changes: Record<string, unknown> | null;
  readonly fieldLabels:
    Readonly<Record<string, Readonly<Record<string, string>>>> | null | undefined;
}) {
  const { t, i18n } = useTranslation('admin');
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const { lines, rest } = describeAuditChanges(changes);
  if (lines.length === 0 && Object.keys(rest).length === 0) return null;

  function label(key: string): string {
    const fieldLabel = fieldLabels?.[key];
    if (fieldLabel !== undefined) {
      const text = resolveLocalizedText(fieldLabel, language)?.text;
      if (text !== undefined) return text;
    }
    return t(`auditFields.${key}`, { defaultValue: key });
  }

  function show(value: unknown): string {
    if (value === null || value === undefined || value === '') return t('auditValueEmpty');
    if (value === true) return t('auditValueYes');
    if (value === false) return t('auditValueNo');
    if (typeof value === 'string' || typeof value === 'number') return String(value);
    if (isLocalizedText(value))
      return resolveLocalizedText(value, language)?.text ?? t('auditValueEmpty');
    return JSON.stringify(value);
  }

  return (
    <div className="grid gap-1">
      {lines.length === 0 ? null : (
        <dl className="grid gap-1 text-sm">
          {lines.map((line) => (
            <div key={line.key} className="flex flex-wrap gap-x-1">
              {line.key === '' ? null : <dt className="font-medium">{label(line.key)}:</dt>}
              <dd>
                {line.kind === 'diff'
                  ? `${show(line.old)} → ${show(line.new)}`
                  : line.kind === 'protected'
                    ? t('auditDetailChanged')
                    : show(line.value)}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {Object.keys(rest).length === 0 ? null : (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="link" size="sm" className="h-auto px-0">
              {t('auditDetailsRaw')}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="text-xs break-all whitespace-pre-wrap">
              {JSON.stringify(rest, null, 2)}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
