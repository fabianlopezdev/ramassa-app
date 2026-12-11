/** The Serveis header case with the entities switch turned on (RAPP-1041). */
import { expect, mock, test } from 'bun:test';

mock.module('@ramassa/shared/entities-rollout', () => ({ ENTITIES_ENABLED: true }));
await import('./services-table.case');

test('this run has the entities switch on', async () => {
  const { ENTITIES_ENABLED } = await import('@ramassa/shared/entities-rollout');
  expect(ENTITIES_ENABLED).toBe(true);
});
