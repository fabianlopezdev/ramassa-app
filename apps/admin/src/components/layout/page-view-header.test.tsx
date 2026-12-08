import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('the list and the form of a menu entry share the header block (RAPP-999)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/page-view-header.case.tsx`);
}, 30_000);
