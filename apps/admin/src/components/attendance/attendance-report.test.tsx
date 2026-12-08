import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the attendance session page marks attendance (RAPP-1006)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/attendance-report.case.tsx`);
}, 30_000);
