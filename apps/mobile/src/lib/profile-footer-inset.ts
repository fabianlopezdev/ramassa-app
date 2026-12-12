import { tokens } from '@ramassa/shared/tokens';

/**
 * How the profile frame keeps its column and its footer clear of the bottom of
 * the phone (RAPP-877, RAPP-1026).
 *
 * On iOS the scroll view already clears the home indicator by itself, and the
 * footer reaches into that space to a small gap above the thin indicator.
 *
 * On Android the app draws edge to edge, so the bottom inset is the system
 * navigation bar: the three buttons, or the gesture handle. Nothing may sit
 * under it, because the bar draws over the text. The column ends above the bar,
 * and a footer keeps a small gap above it.
 */
export type ProfileFooterInset = {
  /** Padding at the end of the scroll column, or none. */
  readonly paddingBottom: number | undefined;
  /** How far the footer reaches down into the bottom inset (iOS only). */
  readonly footerTuck: number;
};

export function profileFooterInset({
  os,
  bottomInset,
  hasFooter,
}: {
  readonly os: string | undefined;
  readonly bottomInset: number;
  readonly hasFooter: boolean;
}): ProfileFooterInset {
  if (os === 'android') {
    return {
      paddingBottom: hasFooter ? bottomInset + tokens.spacing.sm : bottomInset,
      footerTuck: 0,
    };
  }
  return {
    paddingBottom: undefined,
    footerTuck: hasFooter ? Math.max(0, bottomInset - tokens.spacing.md) : 0,
  };
}
