import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../tests/setup/run-isolated-test';

test('one photo of several is removed alone from the team gallery (RAPP-1036)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/team-gallery.case.tsx`);
}, 30_000);
