import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the forum post composer keeps the app rules (RAPP-1008)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/forum-post-composer.case.tsx`);
}, 30_000);
