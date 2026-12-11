import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('one photo of several is deleted alone on the gallery page (RAPP-1036)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/gallery-moderation.case.tsx`);
}, 30_000);
