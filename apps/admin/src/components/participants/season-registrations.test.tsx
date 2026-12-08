import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('Temporades points to where a season is prepared when none is current', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/season-registrations.case.tsx`);
}, 30_000);
