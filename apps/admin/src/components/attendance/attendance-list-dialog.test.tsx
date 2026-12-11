import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('a session attendance list prints and downloads with chosen fields (RAPP-1033)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/attendance-list-dialog.case.tsx`);
}, 30_000);
