import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the seen-by card on the phone keeps its behaviour (RAPP-1048, RAPP-1059)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/seen-by.case.tsx`);
}, 30_000);
