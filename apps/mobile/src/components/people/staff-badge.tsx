/**
 * The mark beside the name of someone from l'equip tècnic: a forum author
 * (RAPP-1008) and a sender in her chat (RAPP-1047). One badge for both, so the
 * word and the look stay the same wherever she meets the staff.
 */
import { Badge } from '@/components/layout/badge';
import { useTranslation } from 'react-i18next';

export function StaffBadge({
  tone = 'brandSoft',
  languageFontClass,
  testID,
}: {
  /** The light word on a brand panel; the soft tint everywhere else. */
  readonly tone?: 'brandSoft' | 'onBrand';
  readonly languageFontClass: string;
  readonly testID?: string;
}) {
  const { t } = useTranslation('forum');
  return (
    <Badge
      label={t('forum:staffBadge')}
      tone={tone}
      languageFontClass={languageFontClass}
      testID={testID}
    />
  );
}
