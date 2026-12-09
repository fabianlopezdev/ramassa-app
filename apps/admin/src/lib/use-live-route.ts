import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';

/** How often an open staff page reads its rows again. */
export const LIVE_ROUTE_MS = 10_000;

/** A field, a select or an editable area has the keyboard, so staff are typing. */
function isEditing(doc: Document): boolean {
  const element = doc.activeElement;
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement ||
    (element instanceof HTMLElement && element.isContentEditable)
  );
}

export interface LiveRouteTimers {
  readonly setInterval: (callback: () => void, ms: number) => number;
  readonly clearInterval: (id: number) => void;
}

const windowTimers: LiveRouteTimers = {
  setInterval: (callback, ms) => window.setInterval(callback, ms),
  clearInterval: (id) => window.clearInterval(id),
};

/**
 * Reads the page's rows again every `intervalMs` and when the browser tab comes
 * back, while the tab is visible and no field has focus. Returns the cleanup.
 */
export function startLiveRoute({
  reload,
  isBusy = () => false,
  intervalMs = LIVE_ROUTE_MS,
  doc = document,
  timers = windowTimers,
}: {
  readonly reload: () => void;
  /** A navigation or a save is loading: the refresh waits for the next tick. */
  readonly isBusy?: () => boolean;
  readonly intervalMs?: number;
  readonly doc?: Document;
  readonly timers?: LiveRouteTimers;
}): () => void {
  const refresh = () => {
    if (doc.visibilityState !== 'visible' || isEditing(doc) || isBusy()) return;
    reload();
  };
  const timer = timers.setInterval(refresh, intervalMs);
  doc.addEventListener('visibilitychange', refresh);
  return () => {
    timers.clearInterval(timer);
    doc.removeEventListener('visibilitychange', refresh);
  };
}

/** How many timer refreshes are loading right now. */
let quietRefreshes = 0;

/**
 * Runs one timer refresh. While it loads, a live page's loader that fails
 * keeps the rows on screen (see `keepRowsOnFailedRefresh`). It never rejects,
 * so a failed or cancelled refresh logs nothing.
 */
export async function runQuietRefresh(reload: () => Promise<unknown>): Promise<void> {
  quietRefreshes += 1;
  try {
    await reload();
  } catch {
    // The rows on screen stay; the next tick reads them again.
  } finally {
    quietRefreshes -= 1;
  }
}

/** What a live page's loader is called with, as far as the keeper reads it. */
export interface LiveLoaderArgs {
  readonly cause: 'preload' | 'enter' | 'stay';
  readonly location: { readonly href: string };
}

/**
 * Keeps the rows of one live page. When a timer refresh of the same address
 * fails (a network drop, a request cancelled by the browser), the loader
 * answers with the rows already on screen, so the error page never replaces
 * the list. A failure on entering the page, or on a refresh after a staff
 * action, still reaches the error page with its retry button. Create one per
 * route, beside it: `loader: (args) => liveRows(args, async ({ deps }) => ...)`.
 */
export function keepRowsOnFailedRefresh() {
  let shown: { readonly href: string; readonly data: unknown } | null = null;
  return async <Args extends LiveLoaderArgs, Data>(
    args: Args,
    load: (args: Args) => Promise<Data>,
  ): Promise<Data> => {
    try {
      const data = await load(args);
      shown = { href: args.location.href, data };
      return data;
    } catch (error) {
      if (quietRefreshes > 0 && args.cause === 'stay' && shown?.href === args.location.href) {
        // The same loader stored it for the same address.
        return shown.data as Data;
      }
      throw error;
    }
  };
}

/** Selects only the matches of one route, so the rest of the page keeps its data. */
export function liveRouteFilter(routeId: string): (match: { readonly routeId: string }) => boolean {
  return (match) => match.routeId === routeId;
}

/**
 * A staff page that lists what players send reads it again while it is on
 * screen, and when the tab comes back, so a new row appears without a reload
 * (RAPP-1013). It waits while a field has focus and while the router loads a
 * navigation or a save, so it never races them. `router.invalidate` keeps the
 * shown rows until the loader answers, so nothing flickers, and a failed
 * refresh keeps them too when the loader is wrapped in
 * `keepRowsOnFailedRefresh`.
 */
export function useLiveRoute(routeId: string, intervalMs = LIVE_ROUTE_MS): void {
  const router = useRouter();
  useEffect(
    () =>
      startLiveRoute({
        intervalMs,
        isBusy: () => router.state.status !== 'idle',
        reload: () => {
          void runQuietRefresh(() => router.invalidate({ filter: liveRouteFilter(routeId) }));
        },
      }),
    [intervalMs, routeId, router],
  );
}
