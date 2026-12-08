import { describe, expect, it } from 'bun:test';
import { ENTITIES_ENABLED } from './entities-rollout';

describe('ENTITIES_ENABLED', () => {
  it('stays off until the entities roll out', () => {
    expect(
      ENTITIES_ENABLED,
      'entities wait for production (RAPP-970, RAPP-997); flip this test with the switch',
    ).toBe(false);
  });
});
