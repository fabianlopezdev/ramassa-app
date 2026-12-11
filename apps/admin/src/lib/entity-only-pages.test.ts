import { expect, test } from 'bun:test';
import { ENTITIES_ENABLED } from '@ramassa/shared/entities-rollout';
import { entityOnlyPageForward } from './entity-only-pages';

test('the service review queue forwards to Serveis while the entities wait (RAPP-1041)', () => {
  expect(ENTITIES_ENABLED).toBe(false);
  expect(entityOnlyPageForward('/content/services/reviews')).toBe('/content/services');
  expect(entityOnlyPageForward('/content/services/reviews/')).toBe('/content/services');
  expect(
    entityOnlyPageForward('/content/services/reviews/62000000-0000-4000-8600-000000000001'),
  ).toBe('/content/services');
});

test('turning the entities on opens the review queue again (RAPP-1041)', () => {
  expect(entityOnlyPageForward('/content/services/reviews', true)).toBeNull();
  expect(
    entityOnlyPageForward('/content/services/reviews/62000000-0000-4000-8600-000000000001', true),
  ).toBeNull();
});

test('the other Serveis pages stay open with the entities off (RAPP-1041)', () => {
  for (const path of [
    '/content/services',
    '/content/services/new',
    '/content/services/categories',
    '/content/services/62000000-0000-4000-8600-000000000001',
    '/content/services/reviewsheet',
  ]) {
    expect(entityOnlyPageForward(path, false)).toBeNull();
  }
});
