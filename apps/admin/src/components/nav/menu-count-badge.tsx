import { SidebarMenuBadge } from '@/components/ui/sidebar';
import { cn } from '@/lib/utils';
import { formatAttentionCount } from '@ramassa/shared/staff-attention';

/**
 * A menu number (RAPP-1014): the sidebar's own badge, yellow on the navy like
 * the current-page marker, placed absolutely at the row's end so nothing moves
 * when it appears. It sits inside the row's `SidebarMenuItem`, right after its
 * `SidebarMenuButton`. In the icon rail the number cannot fit on a 32 px icon
 * without covering it, so a dot shows instead. Hidden from screen readers:
 * the row's own name says the number.
 */
export function MenuCountBadge({
  count,
  placement,
  testId = 'staff-nav-count',
}: {
  readonly count: number;
  /** `row`: an entry, at the row's end. `fold`: a folded row, before its chevron. */
  readonly placement: 'row' | 'fold';
  readonly testId?: string;
}) {
  const text = formatAttentionCount(count);
  if (text === null) return null;
  return (
    <>
      <SidebarMenuBadge
        aria-hidden="true"
        data-testid={testId}
        className={cn(
          'rounded-full bg-sidebar-primary text-sidebar-primary-foreground peer-hover/menu-button:text-sidebar-primary-foreground peer-data-active/menu-button:text-sidebar-primary-foreground peer-data-[size=default]/menu-button:top-2',
          placement === 'fold' && 'end-8',
        )}
      >
        {text}
      </SidebarMenuBadge>
      {placement === 'row' ? (
        <span
          aria-hidden="true"
          data-testid={`${testId}-dot`}
          className="pointer-events-none absolute end-0.5 top-0.5 hidden size-2 rounded-full bg-sidebar-primary ring-2 ring-sidebar group-data-[collapsible=icon]:block"
        />
      ) : null}
    </>
  );
}
