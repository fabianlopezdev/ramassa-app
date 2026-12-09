/**
 * Staff lists read their rows again by themselves (RAPP-1013): every ten
 * seconds and when the tab comes back, never while the tab is hidden or a field
 * has focus, never while a navigation or a save loads, and the timer stops
 * with the page. A failed timer refresh keeps the rows on screen and logs
 * nothing, so the error page never replaces a list (RAPP-1013).
 */
import { afterEach, expect, test } from 'bun:test';
import {
  keepRowsOnFailedRefresh,
  LIVE_ROUTE_MS,
  liveRouteFilter,
  runQuietRefresh,
  startLiveRoute,
  type LiveLoaderArgs,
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

test('waits while the router loads a navigation or a save', () => {
  setVisibility('visible');
  const { timers, tick } = fakeTimers();
  let busy = true;
  let reloads = 0;
  startLiveRoute({ reload: () => reloads++, isBusy: () => busy, timers });
  tick();
  document.dispatchEvent(new Event('visibilitychange'));
  expect(reloads).toBe(0);
  busy = false;
  tick();
  expect(reloads).toBe(1);
});

test('a failed or cancelled timer refresh never rejects', async () => {
  await expect(
    runQuietRefresh(() => Promise.reject(new TypeError('Failed to fetch'))),
  ).resolves.toBeUndefined();
});

const page = (cause: LiveLoaderArgs['cause'], href = '/feedback'): LiveLoaderArgs => ({
  cause,
  location: { href },
});
const failure = () => Promise.reject(new TypeError('Failed to fetch'));

test('a failed timer refresh answers with the rows on screen', async () => {
  const liveRows = keepRowsOnFailedRefresh();
  await liveRows(page('enter'), async () => ['row 1']);
  let answer: readonly string[] | undefined;
  await runQuietRefresh(async () => {
    answer = await liveRows(page('stay'), failure);
  });
  expect(answer).toEqual(['row 1']);
});

test('a successful timer refresh shows the new rows and keeps them', async () => {
  const liveRows = keepRowsOnFailedRefresh();
  await liveRows(page('enter'), async () => ['row 1']);
  await runQuietRefresh(() => liveRows(page('stay'), async () => ['row 1', 'row 2']));
  let answer: readonly string[] | undefined;
  await runQuietRefresh(async () => {
    answer = await liveRows(page('stay'), failure);
  });
  expect(answer).toEqual(['row 1', 'row 2']);
});

test('a failure on entering the page still reaches the error page', async () => {
  const liveRows = keepRowsOnFailedRefresh();
  await liveRows(page('enter'), async () => ['row 1']);
  let caught: unknown = null;
  await runQuietRefresh(async () => {
    caught = await liveRows(page('enter'), failure).catch((error: unknown) => error);
  });
  expect(caught).toBeInstanceOf(TypeError);
});

test('a failed refresh after a staff action still reaches the error page', async () => {
  const liveRows = keepRowsOnFailedRefresh();
  await liveRows(page('enter'), async () => ['row 1']);
  await expect(liveRows(page('stay'), failure)).rejects.toBeInstanceOf(TypeError);
});

test('a failed timer refresh of another address keeps no rows from the first', async () => {
  const liveRows = keepRowsOnFailedRefresh();
  await liveRows(page('enter', '/forum'), async () => ['row 1']);
  let caught: unknown = null;
  await runQuietRefresh(async () => {
    caught = await liveRows(page('stay', '/forum?post=1'), failure).catch(
      (error: unknown) => error,
    );
  });
  expect(caught).toBeInstanceOf(TypeError);
});
