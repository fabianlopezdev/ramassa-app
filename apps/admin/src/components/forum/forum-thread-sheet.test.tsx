import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the forum thread sheet answers in two levels (RAPP-1008)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/forum-thread-sheet.case.tsx`);
}, 30_000);
