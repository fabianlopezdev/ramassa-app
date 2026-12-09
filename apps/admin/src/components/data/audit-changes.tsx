/** The details of one audit row as labelled lines, with the raw rest on request (RAPP-1003). */
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  describeAuditChanges,
  type AuditLineLabel,
  type AuditShownValue,
} from '@/lib/audit-changes';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { resolveLocalizedText, type SupportedLanguage } from '@ramassa/shared/i18n';

type FieldLabels = Readonly<Record<string, Readonly<Record<string, string>>>> | null | undefined;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * How one value reads in the reader's language: a date as the Quan column
 * writes it, yes or no, a code by its label, localized text with the Catalan
 * fallback.
 */
export function useAuditValueText(): (value: AuditShownValue) => string {
  const { t, i18n } = useTranslation(['admin', 'settings', 'notifications', 'nav']);
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: MADRID_TIME_ZONE }),
    [language],
  );
  // A day without a time is the same day everywhere: read it at noon in UTC.
  const dayFormatter = useMemo(
    () => new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }),
    [language],
  );
  return (value) => {
    switch (value.kind) {
      case 'empty':
        return t('admin:auditValueEmpty');
      case 'text':
      case 'raw':
        return value.text;
      case 'localized':
        return resolveLocalizedText(value.text, language)?.text ?? t('admin:auditValueEmpty');
      case 'number':
        return String(value.value);
      case 'yesNo':
        return value.value ? t('admin:auditValueYes') : t('admin:auditValueNo');
      case 'date':
        return DATE_ONLY.test(value.value)
          ? dayFormatter.format(new Date(`${value.value}T12:00:00Z`))
          : dateFormatter.format(new Date(value.value));
      case 'code':
        return t(value.labelKey);
    }
  };
}

export function AuditChanges({
  changes,
  fieldLabels,
}: {
  readonly changes: Record<string, unknown> | null;
  readonly fieldLabels: FieldLabels;
}) {
  const { t, i18n } = useTranslation(['admin', 'settings', 'notifications', 'nav']);
  const language = (i18n.resolvedLanguage ?? 'ca') as SupportedLanguage;
  const show = useAuditValueText();
  // A profile field reads by its label only when the row carries one in a language.
  const fieldKeys = new Set(
    Object.entries(fieldLabels ?? {})
      .filter(([, label]) => resolveLocalizedText(label, language)?.text !== undefined)
      .map(([key]) => key),
  );
  const { lines, rest } = describeAuditChanges(changes, fieldKeys);
  if (lines.length === 0 && Object.keys(rest).length === 0) return null;

  function label(line: AuditLineLabel): string | null {
    if (line.kind === 'none') return null;
    if (line.kind === 'catalog') return t(line.labelKey);
    const fieldLabel = fieldLabels?.[line.key];
    return fieldLabel === undefined
      ? null
      : (resolveLocalizedText(fieldLabel, language)?.text ?? null);
  }

  return (
    <div className="grid gap-1">
      {lines.length === 0 ? null : (
        <dl className="grid gap-1 text-sm">
          {lines.map((line) => {
            const text = label(line.label);
            return (
              <div key={line.key} className="flex flex-wrap gap-x-1">
                {text === null ? null : <dt className="font-medium">{text}:</dt>}
                <dd>
                  {line.kind === 'diff'
                    ? `${show(line.old)} → ${show(line.new)}`
                    : line.kind === 'protected'
                      ? t('admin:auditDetailChanged')
                      : show(line.value)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {Object.keys(rest).length === 0 ? null : (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="link" size="sm" className="h-auto px-0">
              {t('admin:auditDetailsRaw')}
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
