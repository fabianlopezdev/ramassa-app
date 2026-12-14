import { describe, expect, it } from 'bun:test';
import { loadInvites, outcomeOfError, type CreateOutcome, type InviteWriter } from './load';
import type { PlannedInvite } from './plan';

function invite(rowNumber: number): PlannedInvite {
  return {
    rowNumber,
    answerCount: 0,
    payload: {
      email: `row${rowNumber}@example.test`,
      first_name: 'A',
      last_name: 'B',
      reference_entity: null,
      referral_id: null,
      is_test_account: false,
      answers: {},
    },
  };
}

function writer(
  outcomes: Readonly<Record<string, CreateOutcome | Error>>,
): InviteWriter & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async createInvite(payload) {
      calls.push(payload.email);
      const outcome = outcomes[payload.email] ?? { kind: 'created' };
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
}

describe('loadInvites', () => {
  it('creates row by row and skips an address that already has an account', async () => {
    const fake = writer({ 'row3@example.test': { kind: 'already-account' } });
    const result = await loadInvites([invite(2), invite(3), invite(4)], fake);
    expect(result).toEqual({ created: [2, 4], alreadyAccount: [3], stopped: null, notTried: [] });
  });

  it('stops cleanly at the hourly ceiling and tries nothing after it', async () => {
    const fake = writer({ 'row3@example.test': { kind: 'rate-limited' } });
    const result = await loadInvites([invite(2), invite(3), invite(4)], fake);
    expect(fake.calls).toEqual(['row2@example.test', 'row3@example.test']);
    expect(result.stopped).toEqual({ rowNumber: 3, reason: 'rate-limited' });
    expect(result.notTried).toEqual([3, 4]);
  });

  it('stops on the first unexpected error, a network failure included', async () => {
    const failing = writer({
      'row2@example.test': {
        kind: 'failed',
        code: '23514',
        message: 'the answer does not fit the question',
      },
    });
    expect((await loadInvites([invite(2), invite(3)], failing)).stopped).toEqual({
      rowNumber: 2,
      reason: 'failed',
      code: '23514',
      message: 'the answer does not fit the question',
    });
    const offline = writer({ 'row3@example.test': new Error('fetch failed') });
    const result = await loadInvites([invite(2), invite(3), invite(4)], offline);
    expect(result.created).toEqual([2]);
    expect(result.stopped?.code).toBe('network');
    expect(offline.calls).toHaveLength(2);
  });
});

describe('outcomeOfError', () => {
  it("tells the database's expected refusals from failures", () => {
    expect(
      outcomeOfError({ code: '23505', message: 'this address already belongs to an account' }),
    ).toEqual({ kind: 'already-account' });
    expect(
      outcomeOfError({
        code: 'P0001',
        message:
          'rate limit reached for invite.create (30 in the last hour); wait before trying again',
      }),
    ).toEqual({
      kind: 'rate-limited',
    });
    expect(
      outcomeOfError({ code: '42501', message: 'inviting a participant is a staff action' }).kind,
    ).toBe('failed');
  });
});
