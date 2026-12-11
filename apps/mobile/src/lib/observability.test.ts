import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../tests/setup/run-isolated-test';

// The suite stubs @sentry/react-native with mock.module, so it runs in its own
// process to keep the stub out of the other test files (RAPP-222).
test('Sentry breadcrumbs lose query strings and IDs (RAPP-1054)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/observability.case.ts`);
}, 30_000);
