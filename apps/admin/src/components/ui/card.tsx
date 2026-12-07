import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import * as React from 'react';

/**
 * The dashboard's ONE card (RAPP-984): white on the warm page colour, the same
 * corner, border, padding and title size on every screen. Built from shadcn's
 * Card, so its parts (CardHeader, CardTitle, CardDescription, CardAction,
 * CardContent, CardFooter) work the way the shadcn docs show.
 *
 * A Card is a block box: layout classes passed in (grid, flex, gap, col-span,
 * width) apply as written, and the parts stack with 1rem between them. Its
 * look is fixed here, so screens pass layout only. The guard in card.test.tsx
 * fails when a screen draws a card by hand again.
 *
 * The soft shadow is the canvas lift of RAPP-631 (`--shadow-card` in
 * app.css), written here too so the Card does not depend on that rule.
 *
 * `asChild` renders the card as its only child, so a card keeps the element
 * its content needs (a `section` with `aria-labelledby`, a `form`, an `li`).
 */
const cardVariants = cva(
  'group/card rounded-xl border bg-card text-card-foreground shadow-(--shadow-card)',
  {
    variants: {
      padding: {
        default: 'p-5',
        /** The content runs to the edges: rows, a toolbar with its own padding. */
        none: '',
      },
      tone: {
        default: '',
        /** A card whose action cannot be undone: reject, delete, erase. */
        destructive: 'border-destructive/30',
      },
    },
    defaultVariants: {
      padding: 'default',
      tone: 'default',
    },
  },
);

type CardProps = React.ComponentProps<'div'> &
  VariantProps<typeof cardVariants> & {
    readonly asChild?: boolean;
  };

function Card({ className, padding, tone, asChild = false, ...props }: CardProps) {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp data-slot="card" className={cn(cardVariants({ padding, tone }), className)} {...props} />
  );
}

/**
 * The inline inset of a table card's first and last column. It matches the
 * Card's `p-5`, so a table's text lines up with every other card on the page
 * while its row dividers and hover band still run to the card's edges
 * (RAPP-987).
 */
const tableCardInset =
  '[&_td:first-child]:ps-5 [&_th:first-child]:ps-5 [&_td:last-child]:pe-5 [&_th:last-child]:pe-5';

/**
 * A table in a card. The card has no padding and clips the table to its
 * corners; the first and last column take the card's inset instead.
 * `Table` keeps its own sideways scroll and the tab stop it adds only when
 * the table overflows (RAPP-438).
 */
function TableCard({ className, ...props }: Omit<CardProps, 'padding'>) {
  return (
    <Card
      data-slot="table-card"
      padding="none"
      className={cn('min-w-0 overflow-hidden', tableCardInset, className)}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        '@container/card-header grid auto-rows-min items-start gap-1 not-first:mt-4 has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]',
        className,
      )}
      {...props}
    />
  );
}

/** The card's title. `asChild` keeps a real heading (`h2`, `h3`) and its id. */
function CardTitle({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<'div'> & { readonly asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp
      data-slot="card-title"
      className={cn('text-start text-base font-semibold', className)}
      {...props}
    />
  );
}

function CardDescription({
  className,
  asChild = false,
  ...props
}: React.ComponentProps<'div'> & { readonly asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'div';
  return (
    <Comp
      data-slot="card-description"
      className={cn('text-start text-sm text-muted-foreground', className)}
      {...props}
    />
  );
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-content" className={cn('not-first:mt-4', className)} {...props} />;
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-footer"
      className={cn('flex items-center gap-2 not-first:mt-4', className)}
      {...props}
    />
  );
}

export {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cardVariants,
  TableCard,
};
