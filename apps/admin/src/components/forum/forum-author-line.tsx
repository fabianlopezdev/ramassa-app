import { PersonAvatar } from '@/components/participants/person-avatar';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * Who wrote a forum message and when (RAPP-1008): her photo, her first name
 * (RAPP-912) and the date. The report queue, the post list and the thread
 * show the author the same way.
 */
export function ForumAuthorLine({
  name,
  avatarKey,
  date,
}: {
  readonly name: string;
  readonly avatarKey: string | null | undefined;
  /** ISO timestamp. */
  readonly date: string;
}) {
  const { i18n } = useTranslation('forum');
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'ca', {
        dateStyle: 'short',
        timeStyle: 'short',
      }),
    [i18n.resolvedLanguage],
  );
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <PersonAvatar name={name} avatarKey={avatarKey} />
        <p className="text-sm font-medium">{name}</p>
      </div>
      <p className="text-xs text-muted-foreground">{formatter.format(new Date(date))}</p>
    </div>
  );
}
