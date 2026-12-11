/**
 * Who has opened an avís (RAPP-1048), wired to the database and the router:
 * the chat button of a row opens her conversation, with the same call the
 * forum uses to write to a player from a list. Only team members who may open
 * the avís get the answer: the database checks it.
 */
import { AnnouncementSeenByDialog } from '@/components/content/announcement-seen-by-dialog';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useNavigate } from '@tanstack/react-router';
import type {
  AnnouncementSeenBy as AnnouncementSeenByData,
  AnnouncementUnseenPlayer,
} from '@ramassa/shared/announcements';
import { useAuth } from '@ramassa/shared/auth';
import type { AppErrorCode } from '@ramassa/shared/errors';
import { contactForumAuthor } from '@ramassa/shared/forum';

export function AnnouncementSeenBy({
  seenBy,
  publishedAt,
}: {
  readonly seenBy: AnnouncementSeenByData;
  readonly publishedAt: string | null;
}) {
  const { permissions } = useAuth();
  const navigate = useNavigate();

  async function openChat(player: AnnouncementUnseenPlayer): Promise<AppErrorCode | null> {
    const result = await safeAsync(() => contactForumAuthor(supabase, player.participantId), {
      code: 'DB-1',
      context: { operation: 'announcement-seen-by-chat' },
    });
    if (!result.ok) return result.error.code;
    await navigate({
      to: '/messages/$conversationId',
      params: { conversationId: result.value },
      search: { assigned: false, participant: 'all', q: '', unread: false },
    });
    return null;
  }

  return (
    <AnnouncementSeenByDialog
      seenBy={seenBy}
      publishedAt={publishedAt}
      onOpenChat={permissions.has('messages.inbox') ? openChat : null}
    />
  );
}
