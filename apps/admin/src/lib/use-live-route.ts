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
  intervalMs = LIVE_ROUTE_MS,
  doc = document,
  timers = windowTimers,
}: {
  readonly reload: () => void;
  readonly intervalMs?: number;
  readonly doc?: Document;
  readonly timers?: LiveRouteTimers;
}): () => void {
  const refresh = () => {
    if (doc.visibilityState !== 'visible' || isEditing(doc)) return;
    reload();
  };
  const timer = timers.setInterval(refresh, intervalMs);
  doc.addEventListener('visibilitychange', refresh);
  return () => {
    timers.clearInterval(timer);
    doc.removeEventListener('visibilitychange', refresh);
  };
}

/** Selects only the matches of one route, so the rest of the page keeps its data. */
export function liveRouteFilter(routeId: string): (match: { readonly routeId: string }) => boolean {
  return (match) => match.routeId === routeId;
}

/**
 * A staff page that lists what players send reads it again while it is on
 * screen, and when the tab comes back, so a new row appears without a reload
 * (RAPP-1013). It waits while a field has focus. `router.invalidate` keeps the
 * shown rows until the loader answers, so nothing flickers.
 */
export function useLiveRoute(routeId: string, intervalMs = LIVE_ROUTE_MS): void {
  const router = useRouter();
  useEffect(
    () =>
      startLiveRoute({
        intervalMs,
        reload: () => {
          void router.invalidate({ filter: liveRouteFilter(routeId) });
        },
      }),
    [intervalMs, routeId, router],
  );
}
