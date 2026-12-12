/**
 * What waits for the staff, counted for the dashboard menu (RAPP-1014): one
 * head count per queue she may open, read in parallel. The definitions match
 * the staff phone's Pendent list (today.ts, today-pending-list.tsx). Unread
 * chats are counted apart, live, by the messaging hooks.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from './errors';
import type { PermissionCode } from './permissions';
import type { Database } from './types/database';

type Client = SupabaseClient<Database>;

export const STAFF_ATTENTION_KINDS = [
  'incidents',
  'mentoring',
  'feedback',
  'forumReports',
  'galleryReports',
  'stories',
] as const;
export type StaffAttentionKind = (typeof STAFF_ATTENTION_KINDS)[number];
export type StaffAttentionCounts = Readonly<Record<StaffAttentionKind, number>>;

export const NO_STAFF_ATTENTION: StaffAttentionCounts = {
  incidents: 0,
  mentoring: 0,
  feedback: 0,
  forumReports: 0,
  galleryReports: 0,
  stories: 0,
};

/** The permissions that open each count; any one of them does. */
export const STAFF_ATTENTION_PERMISSIONS = {
  incidents: ['incidents.manage'],
  // A mentor's count is her own open requests: the row policy keeps the rest (RAPP-1045).
  mentoring: ['mentoring.manage', 'mentoring.manage_assigned'],
  feedback: ['feedback.view'],
  forumReports: ['forum.moderate'],
  galleryReports: ['gallery.moderate'],
  stories: ['knowledge.edit', 'knowledge.publish'],
} as const satisfies Record<StaffAttentionKind, readonly PermissionCode[]>;

/** The counts her permissions open, in a fixed order. */
export function staffAttentionKinds(
  permissions: ReadonlySet<PermissionCode>,
): readonly StaffAttentionKind[] {
  return STAFF_ATTENTION_KINDS.filter((kind) =>
    STAFF_ATTENTION_PERMISSIONS[kind].some((code: PermissionCode) => permissions.has(code)),
  );
}

/** A count as a badge shows it: nothing at zero, "99+" above 99. */
export function formatAttentionCount(count: number): string | null {
  if (count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}

type CountResult = {
  readonly count: number | null;
  readonly error: { readonly message: string } | null;
};

/** The head request of one queue: the count only, no row downloaded. */
function countRequest(
  client: Client,
  kind: StaffAttentionKind,
  signal: AbortSignal,
): PromiseLike<CountResult> {
  const head = { count: 'exact', head: true } as const;
  switch (kind) {
    case 'incidents':
      return client
        .rpc('list_staff_incident_reports', undefined, head)
        .eq('status', 'open')
        .abortSignal(signal);
    case 'mentoring':
      return client
        .from('mentoring_requests')
        .select('id', head)
        .eq('status', 'requested')
        .abortSignal(signal);
    case 'feedback':
      return client
        .from('feedback_submissions')
        .select('id', head)
        .eq('status', 'new')
        .abortSignal(signal);
    case 'forumReports':
      return client
        .rpc('list_forum_moderation_queue', undefined, head)
        .in('target_type', ['post', 'reply'])
        .abortSignal(signal);
    case 'galleryReports':
      return client.from('media_items').select('id', head).gt('flag_count', 0).abortSignal(signal);
    case 'stories':
      return client
        .from('knowledge_articles')
        .select('id', head)
        .eq('content_type', 'participant_story')
        .eq('story_status', 'submitted')
        .abortSignal(signal);
  }
}

/** One head request per kind, in parallel; a kind she was not given stays 0. */
export async function fetchStaffAttentionCounts(
  client: Client,
  kinds: readonly StaffAttentionKind[],
  signal: AbortSignal,
): Promise<StaffAttentionCounts> {
  const entries = await Promise.all(
    kinds.map(async (kind) => {
      const { count, error } = await countRequest(client, kind, signal);
      if (error) throw new AppError('DB-1', { message: error.message });
      return [kind, count ?? 0] as const;
    }),
  );
  return { ...NO_STAFF_ATTENTION, ...Object.fromEntries(entries) };
}
