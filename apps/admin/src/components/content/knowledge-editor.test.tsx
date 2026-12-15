import { test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../../tests/setup/run-isolated-test';

test('a document holds a file per language and can notify the players (RAPP-1076, RAPP-1077)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/knowledge-editor.case.tsx`);
}, 30_000);
