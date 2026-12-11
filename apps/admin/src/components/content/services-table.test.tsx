import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the Serveis header hides the proposals button while the entities wait (RAPP-1041)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/services-table.case.tsx`);
}, 30_000);

test('turning the entities on brings the proposals button back (RAPP-1041)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/services-table.entities-on.case.tsx`);
}, 30_000);
