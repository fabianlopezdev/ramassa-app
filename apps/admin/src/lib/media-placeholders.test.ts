import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../tests/setup/run-isolated-test';

test('blurhashes load with the page in one request (RAPP-991)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/media-placeholders.case.ts`);
}, 30_000);
