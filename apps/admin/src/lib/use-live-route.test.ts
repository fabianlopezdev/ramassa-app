/**
 * Staff lists read their rows again by themselves (RAPP-1013): every ten
 * seconds and when the tab comes back, never while the tab is hidden or a field
 * has focus, and the timer stops with the page.
 */
import { afterEach, expect, test } from 'bun:test';
import {
  LIVE_ROUTE_MS,
  liveRouteFilter,
  startLiveRoute,
  type LiveRouteTimers,
} from './use-live-route';

function fakeTimers() {
  const intervals = new Map<number, { readonly callback: () => void; readonly ms: number }>();
  let nextId = 1;
  const timers: LiveRouteTimers = {
    setInterval: (callback, ms) => {
      const id = nextId++;
      intervals.set(id, { callback, ms });
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id);
    },
  };
  const tick = () => {
    for (const { callback } of intervals.values()) callback();
  };
  return { intervals, timers, tick };
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
}

afterEach(() => {
  setVisibility('visible');
  document.body.innerHTML = '';
});

test('reads the rows again every ten seconds while the tab is visible', () => {
  setVisibility('visible');
  const { intervals, timers, tick } = fakeTimers();
  let reloads = 0;
  startLiveRoute({ reload: () => reloads++, timers });
  expect([...intervals.values()].map(({ ms }) => ms)).toEqual([LIVE_ROUTE_MS]);
  expect(LIVE_ROUTE_MS).toBe(10_000);
  tick();
  expect(reloads).toBe(1);
});

test('reads the rows again when the tab comes back', () => {
  setVisibility('visible');
  const { timers } = fakeTimers();
  let reloads = 0;
  startLiveRoute({ reload: () => reloads++, timers });
  document.dispatchEvent(new Event('visibilitychange'));
  expect(reloads).toBe(1);
});

test('waits while the tab is hidden', () => {
  setVisibility('hidden');
  const { timers, tick } = fakeTimers();
  let reloads = 0;
  startLiveRoute({ reload: () => reloads++, timers });
  tick();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(reloads).toBe(0);
});

test('waits while a field has focus, so a typed value stays', () => {
  setVisibility('visible');
  const input = document.createElement('input');
  document.body.append(input);
  input.focus();
  const { timers, tick } = fakeTimers();
  let reloads = 0;
  startLiveRoute({ reload: () => reloads++, timers });
  tick();
  expect(reloads).toBe(0);
  input.blur();
  tick();
  expect(reloads).toBe(1);
});

test('stops the timer and the tab listener with the page', () => {
  setVisibility('visible');
  const { intervals, timers } = fakeTimers();
  let reloads = 0;
  const stop = startLiveRoute({ reload: () => reloads++, timers });
  stop();
  expect(intervals.size).toBe(0);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(reloads).toBe(0);
});

test('invalidates only the matches of its own route', () => {
  const filter = liveRouteFilter('/_staff/feedback');
  expect(filter({ routeId: '/_staff/feedback' })).toBe(true);
  expect(filter({ routeId: '/_staff' })).toBe(false);
  expect(filter({ routeId: '/_staff/mentoring' })).toBe(false);
});
