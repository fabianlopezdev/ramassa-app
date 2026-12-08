/**
 * Where a field is asked, as small chips (RAPP-650): App (her onboarding),
 * Entity (the referral form) and Season (each re-registration). A field no
 * surface asks shows one dashed "Team only" chip: the team fills it in on her
 * page. Dades legals (RAPP-699) uses them too, with the app terms as a form.
 */

import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import type { ProfileSurface } from '@ramassa/shared/intake-builder';

/** A form that asks something: a surface of the Fitxa, or the app terms (RAPP-699). */
export type ChipSurface = ProfileSurface | 'terms';

export function SurfaceChips({
  surfaces,
  className,
}: {
  readonly surfaces: readonly ChipSurface[];
  readonly className?: string;
}) {
  const { t } = useTranslation('settings');
  // The entity form waits for the entities, so its chip does too (RAPP-997).
  const shown = surfaces.filter((surface) => ENTITIES_ENABLED || surface !== 'entity_form');
  return (
    <span className={cn('flex min-w-0 items-center gap-1', className)}>
      {shown.length === 0 ? (
        <Badge variant="outline" className="border-dashed text-muted-foreground">
          {t('profileLayout.surface.teamOnly')}
        </Badge>
      ) : (
        shown.map((surface) => (
          <Badge key={surface} variant="outline" className="text-muted-foreground">
            {t(`profileLayout.surface.${surface}`)}
          </Badge>
        ))
      )}
    </span>
  );
}
