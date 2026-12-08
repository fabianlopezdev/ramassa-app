import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the gallery upload dialog keeps the app rules (RAPP-1009)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/gallery-upload-dialog.case.tsx`);
}, 30_000);
