import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useTranslation } from 'react-i18next';

export type PublishMode = 'draft' | 'now' | 'scheduled';

export interface ScheduledPublishFieldsProps {
  readonly fieldId?: string;
  readonly mode: PublishMode;
  readonly publishedAt: string;
  readonly expiresAt: string;
  readonly onModeChange: (mode: PublishMode) => void;
  readonly onPublishedAtChange: (value: string) => void;
  readonly onExpiresAtChange: (value: string) => void;
  readonly translationNamespace?: 'announcements' | 'knowledge' | 'services';
}

export function ScheduledPublishFields({
  fieldId = 'announcement',
  mode,
  publishedAt,
  expiresAt,
  onModeChange,
  onPublishedAtChange,
  onExpiresAtChange,
  translationNamespace = 'announcements',
}: ScheduledPublishFieldsProps) {
  const { t } = useTranslation(translationNamespace);

  return (
    <Card asChild className="grid gap-4 md:grid-cols-2">
      <fieldset>
        <legend className="px-1 text-sm font-medium">{t('modeLabel')}</legend>
        <label className="flex flex-col gap-2">
          <span className="text-sm font-medium">{t('modeLabel')}</span>
          <select
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
            data-testid={`${fieldId}-mode`}
            value={mode}
            onChange={(event) => onModeChange(event.target.value as PublishMode)}
          >
            <option value="draft">{t('modeDraft')}</option>
            <option value="now">{t('modeNow')}</option>
            <option value="scheduled">{t('modeScheduled')}</option>
          </select>
        </label>

        {mode === 'scheduled' ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('publishedAt')}</span>
            <Input
              type="datetime-local"
              data-testid={`${fieldId}-published-at`}
              value={publishedAt}
              onChange={(event) => onPublishedAtChange(event.target.value)}
            />
          </label>
        ) : null}

        {mode !== 'draft' ? (
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('expiresAt')}</span>
            <Input
              type="datetime-local"
              data-testid={`${fieldId}-expires-at`}
              value={expiresAt}
              onChange={(event) => onExpiresAtChange(event.target.value)}
            />
          </label>
        ) : null}
      </fieldset>
    </Card>
  );
}
