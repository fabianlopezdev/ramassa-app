import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { tokens } from '@ramassa/shared/tokens';

/** The official white identification, for the club's saturated sidebar (RAPP-1011). */
export const FUNDING_LOGO_SRC = '/images/generalitat-drets-socials-blanc.png';

/**
 * The funder's mark at the foot of the sidebar (RAPP-1011): "Projecte finançat
 * per" above the Generalitat's Drets Socials i Inclusió identification, a grant
 * obligation (RAPP-64). The visible line is hidden from screen readers so the
 * full sentence is read once, through the image's text alternative. The file
 * keeps its official proportions and colours (object-contain, no filter) and
 * is never mirrored in Arabic or Farsi; only its alignment follows the side.
 */
export function FundingCredit({ className }: { readonly className?: string }) {
  const { t } = useTranslation('common');
  return (
    <div
      className={cn('flex flex-col items-start gap-1.5', className)}
      data-testid="generalitat-funding-credit"
    >
      <p
        aria-hidden="true"
        className="text-xs font-medium uppercase tracking-wide text-sidebar-foreground/80"
      >
        {t('fundedBy')}
      </p>
      <img
        src={FUNDING_LOGO_SRC}
        alt={t('fundingAcknowledgment')}
        style={{ height: tokens.fundingLogo.sidebarHeight }}
        className="w-auto max-w-full object-contain object-left rtl:object-right"
      />
    </div>
  );
}
