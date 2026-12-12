import { describe, expect, test } from 'bun:test';
import {
  fetchSeenBy,
  hasSeenByAudience,
  isPublishedBeforeSeenRecord,
  type SeenByKind,
} from './seen-by';

const ITEM = '10480000-0000-4000-8048-000000000002';
const PLAYER = '10480000-0000-4000-8000-000000000013';

function answeringClient(asked: { value: unknown }) {
  return {
    rpc: async (name: string, args: unknown) => {
      asked.value = { name, args };
      return {
        data: {
          since: '2026-11-18T12:00:00+00:00',
          audience_count: 20,
          seen_count: 14,
          not_seen: [{ participant_id: PLAYER, full_name: 'Carla Nova' }],
        },
        error: null,
      };
    },
  } as never;
}

describe('who has opened an avís, a story or a forum post (RAPP-1048, RAPP-1059)', () => {
  const calls: readonly (readonly [SeenByKind, string, Record<string, string>])[] = [
    ['announcement', 'announcement_seen_by', { p_announcement_id: ITEM }],
    ['story', 'story_seen_by', { p_article_id: ITEM }],
    ['forumPost', 'forum_post_seen_by', { p_post_id: ITEM }],
  ];

  for (const [kind, name, args] of calls) {
    test(`the team reads the count and the players who have not opened it: ${kind}`, async () => {
      const asked = { value: null as unknown };
      const seenBy = await fetchSeenBy(answeringClient(asked), kind, ITEM);
      expect(asked.value).toEqual({ name, args });
      expect(seenBy).toEqual({
        since: '2026-11-18T12:00:00+00:00',
        audienceCount: 20,
        seenCount: 14,
        notSeen: [{ participantId: PLAYER, fullName: 'Carla Nova' }],
      });
    });
  }

  test('a refusal is a permission error and an odd answer is a database error', async () => {
    await expect(
      fetchSeenBy(
        {
          rpc: async () => ({
            data: null,
            error: { message: 'STORIES/SEEN_BY_STAFF_ONLY', code: '42501' },
          }),
        } as never,
        'story',
        ITEM,
      ),
    ).rejects.toMatchObject({ code: 'AUTH-3' });
    await expect(
      fetchSeenBy(
        { rpc: async () => ({ data: { audience_count: 'many' }, error: null }) } as never,
        'forumPost',
        ITEM,
      ),
    ).rejects.toMatchObject({ code: 'DB-1' });
  });

  test('an id that is not a uuid is never sent', async () => {
    const asked = { value: null as unknown };
    await expect(fetchSeenBy(answeringClient(asked), 'story', 'not-an-id')).rejects.toThrow();
    expect(asked.value).toBeNull();
  });

  test('a thing that reached no counted player has no count to show (RAPP-1067)', () => {
    expect(hasSeenByAudience({ audienceCount: 0 })).toBe(false);
    expect(hasSeenByAudience({ audienceCount: 1 })).toBe(true);
  });

  test('a thing published before the record started is told apart', () => {
    const since = '2026-11-18T12:00:00+00:00';
    expect(isPublishedBeforeSeenRecord('2026-11-01T09:00:00+00:00', since)).toBe(true);
    expect(isPublishedBeforeSeenRecord('2026-12-01T09:00:00+00:00', since)).toBe(false);
    expect(isPublishedBeforeSeenRecord(null, since)).toBe(false);
  });
});
