import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

// A screen with one item open shows what l'equip tècnic changes while she reads
// it, through the shared live refresh (RAPP-1013, RAPP-1034).
const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

test('an open forum post asks again by itself, and the spinner is for her pull only', () => {
  const screen = read('app/(app)/forum/[id].tsx');
  expect(screen).toContain('useLiveRefresh(refresh);');
  expect(screen).toContain('usePullRefresh(refresh)');
  expect(screen).toContain('refreshing={isPulling && isOnline}');
  expect(screen).not.toContain('isRefetching');
});

test('an open avís, guide or story, and service ask again by themselves', () => {
  expect(read('app/(app)/announcement/[id].tsx')).toContain('useLiveRefresh(refetch);');
  expect(read('app/(app)/knowledge/[id].tsx')).toContain('useLiveRefresh(refetch);');
  expect(read('app/(app)/service/[id].tsx')).toContain('useLiveRefresh(serviceQuery.refetch);');
  // An open activity already asks through its own fresh hook (RAPP-883).
  expect(read('app/(app)/event/[id].tsx')).toContain('useFreshPlayerEvents()');
});
