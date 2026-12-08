/**
 * What an entry on her activity timeline opens (X5), for a reader who may
 * open it. `participant_activity()` returns each entry's own id, so the
 * session, conversation or activity behind it is read on tap, through reads
 * the reader's permissions already allow. Entries with no target, or a target
 * the reader may not open, open nothing.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Href } from 'expo-router';
import type { Database } from '@ramassa/shared';
import { AppError } from '@ramassa/shared/errors';
import type { ParticipantActivityKind } from '@ramassa/shared/participants';
import type { PermissionCode } from '@ramassa/shared/permissions';
import { teamScreens } from './account-area';

export type ActivityTarget =
  | 'attendance-sheet'
  | 'conversation'
  | 'event'
  | 'feedback-inbox'
  | 'forum-post'
  | 'mentoring-queue'
  | 'incident-queue';

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function activityTarget(
  kind: ParticipantActivityKind,
  permissions: ReadonlySet<PermissionCode>,
): ActivityTarget | null {
  const screens = teamScreens(permissions);
  if (kind === 'attendance') return screens.attendance ? 'attendance-sheet' : null;
  if (kind === 'message') return screens.messages ? 'conversation' : null;
  if (kind === 'event_signup') return screens.events ? 'event' : null;
  if (kind === 'feedback') return screens.feedback ? 'feedback-inbox' : null;
  // A hidden post opens only for moderators, so the forum opens for them alone.
  if (kind === 'forum_post') return screens.forumModeration ? 'forum-post' : null;
  if (kind === 'mentoring') return screens.mentoring ? 'mentoring-queue' : null;
  if (kind === 'incident') return screens.incidents ? 'incident-queue' : null;
  return null;
}

export function activityTargetRoute(target: ActivityTarget, targetId: string | null): Href | null {
  // The inboxes and queues take no item: each opens with every entry listed.
  if (target === 'feedback-inbox') return '/team-feedback' as Href;
  if (target === 'mentoring-queue') return '/team-mentoring' as Href;
  if (target === 'incident-queue') return '/team-incidents' as Href;
  if (targetId === null || !uuidPattern.test(targetId)) return null;
  if (target === 'attendance-sheet') return `/attendance/${targetId}` as Href;
  if (target === 'conversation') return `/messages/${targetId}` as Href;
  if (target === 'forum-post') return `/forum/${targetId}` as Href;
  return `/content-event/${targetId}` as Href;
}

function readFailure(message: string): never {
  throw new AppError('DB-1', { message });
}

/** The id the target's route needs, or null when there is none to read. */
export async function resolveActivityTargetId(
  client: SupabaseClient<Database>,
  target: ActivityTarget,
  entryId: string,
  participantId: string,
): Promise<string | null> {
  if (target === 'attendance-sheet') {
    const { data, error } = await client
      .from('attendance')
      .select('occurrence_id')
      .eq('id', entryId)
      .maybeSingle();
    if (error !== null) readFailure(error.message);
    return data?.occurrence_id ?? null;
  }
  if (target === 'conversation') {
    // One conversation per woman (conversations_user_unique).
    const { data, error } = await client
      .from('conversations')
      .select('id')
      .eq('user_id', participantId)
      .maybeSingle();
    if (error !== null) readFailure(error.message);
    return data?.id ?? null;
  }
  if (target === 'event') {
    const { data, error } = await client
      .from('event_signups')
      .select('event_id')
      .eq('id', entryId)
      .maybeSingle();
    if (error !== null) readFailure(error.message);
    return data?.event_id ?? null;
  }
  if (target === 'forum-post') {
    // A post opens itself; a reply opens the post it answers.
    const { data, error } = await client
      .from('forum_replies')
      .select('post_id')
      .eq('id', entryId)
      .maybeSingle();
    if (error !== null) readFailure(error.message);
    return data?.post_id ?? entryId;
  }
  return null;
}
