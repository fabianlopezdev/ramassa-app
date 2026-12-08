import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../tests/setup/run-isolated-test';

test('a dashboard image upload checks, compresses and stores (RAPP-1008)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/upload-image.case.ts`);
}, 30_000);
