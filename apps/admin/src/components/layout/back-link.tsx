/**
 * The link back to the page a detail page was opened from (RAPP-1006): an
 * arrow and the page's name, aligned with the heading under it. The
 * participant record and the attendance session page share it.
 */
import { Link, type LinkProps } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';

export function BackLink({
  to,
  children,
}: {
  readonly to: LinkProps['to'];
  readonly children: ReactNode;
}) {
  return (
    <Link
      to={to}
      data-slot="back-link"
      className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
    >
      <ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />
      {children}
    </Link>
  );
}
