import { cn } from '@/lib/utils';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';

/**
 * The dashed placeholder a page shows where its list or cards will be once
 * there is something to show (RAPP-984). One look for every page; pass layout
 * only (text alignment, flex, gap). `asChild` keeps the element the message
 * needs, such as a `p`.
 */
export function EmptyState({
  className,
  asChild = false,
  ...props
}: ComponentProps<'div'> & { readonly asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp
      data-slot="empty-state"
      className={cn('rounded-xl border border-dashed p-8', className)}
      {...props}
    />
  );
}
