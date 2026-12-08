import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the audit date filters wait for a usable period (RAPP-1003)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/data-export-workspace.case.tsx`);
}, 30_000);
