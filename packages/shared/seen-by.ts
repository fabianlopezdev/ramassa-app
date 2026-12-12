import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AppError, databaseErrorCode } from './errors';
import type { Database } from './types/database';

type Client = SupabaseClient<Database>;

/**
 * The things whose opens the app records and the team may count: an avís
 * (RAPP-1048), a story and a forum post (RAPP-1059).
 */
export type SeenByKind = 'announcement' | 'story' | 'forumPost';

/**
 * The texts of the `announcements` namespace that name the thing. Catalan,
 * Spanish and Arabic agree the word with it ("l'ha obert" for an avís, "l'ha
 * oberta" for a story or a post), so each kind has its own.
 */
export const SEEN_BY_TEXT_KEYS = {
  announcement: { meaning: 'seenByMeaning', notSeenTitle: 'notSeenTitle' },
  story: { meaning: 'seenByMeaningStory', notSeenTitle: 'notSeenTitleStory' },
  forumPost: { meaning: 'seenByMeaningPost', notSeenTitle: 'notSeenTitlePost' },
} as const satisfies Record<SeenByKind, { meaning: string; notSeenTitle: string }>;

export interface UnseenPlayer {
  readonly participantId: string;
  readonly fullName: string;
}

/**
 * Who has opened an avís, a story or a forum post, for the team. "Seen" means
 * she opened it in the app. `audienceCount` is the players it reached, and
 * `notSeen` lists those of them who have not opened it.
 */
export interface SeenBy {
  /** When this database started recording opens of this kind of thing. */
  readonly since: string;
  readonly audienceCount: number;
  readonly seenCount: number;
  readonly notSeen: readonly UnseenPlayer[];
}

const seenByResponseSchema = z.object({
  since: z.iso.datetime({ offset: true }),
  audience_count: z.number().int().nonnegative(),
  seen_count: z.number().int().nonnegative(),
  not_seen: z.array(z.object({ participant_id: z.uuid(), full_name: z.string() })),
});

function askSeenBy(client: Client, kind: SeenByKind, id: string) {
  const itemId = z.uuid().parse(id);
  switch (kind) {
    case 'announcement':
      return client.rpc('announcement_seen_by', { p_announcement_id: itemId });
    case 'story':
      return client.rpc('story_seen_by', { p_article_id: itemId });
    case 'forumPost':
      return client.rpc('forum_post_seen_by', { p_post_id: itemId });
  }
}

export async function fetchSeenBy(client: Client, kind: SeenByKind, id: string): Promise<SeenBy> {
  const { data, error } = await askSeenBy(client, kind, id);
  if (error) {
    throw new AppError(databaseErrorCode(error.message, error.code), { message: error.message });
  }
  const parsed = seenByResponseSchema.safeParse(data);
  if (!parsed.success) throw new AppError('DB-1', { message: 'unexpected seen by response' });
  return {
    since: parsed.data.since,
    audienceCount: parsed.data.audience_count,
    seenCount: parsed.data.seen_count,
    notSeen: parsed.data.not_seen.map((player) => ({
      participantId: player.participant_id,
      fullName: player.full_name,
    })),
  };
}

/**
 * Whether the thing reached any player the record counts. A thing that reached
 * nobody counted (it came before the record started, or before any player
 * joined) shows no count at all, since "0 of 0" reads as a fault (RAPP-1067).
 */
export function hasSeenByAudience(seenBy: Pick<SeenBy, 'audienceCount'>): boolean {
  return seenBy.audienceCount > 0;
}

/**
 * Whether the thing reached players before its opens were recorded, so the
 * team is told that the count starts later than the thing.
 */
export function isPublishedBeforeSeenRecord(
  publishedAt: string | null,
  seenRecordSince: string,
): boolean {
  return (
    publishedAt !== null && new Date(publishedAt).getTime() < new Date(seenRecordSince).getTime()
  );
}
