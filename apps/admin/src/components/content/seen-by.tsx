/**
 * Who has opened an avís (RAPP-1048), a story or a forum post (RAPP-1059),
 * wired to the database and the router: the chat button of a row opens her
 * conversation, with the same call the forum uses to write to a player from a
 * list. Only team members who may open the thing get the answer: the database
 * checks it.
 */
import { SeenByDialog } from '@/components/content/seen-by-dialog';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useNavigate } from '@tanstack/react-router';
import { useAuth } from '@ramassa/shared/auth';
import type { AppErrorCode } from '@ramassa/shared/errors';
import { contactForumAuthor } from '@ramassa/shared/forum';
import type { SeenBy as SeenByData, SeenByKind, UnseenPlayer } from '@ramassa/shared/seen-by';

export function SeenBy({
  kind,
  seenBy,
  publishedAt,
}: {
  readonly kind: SeenByKind;
  readonly seenBy: SeenByData;
  readonly publishedAt: string | null;
}) {
  const { permissions } = useAuth();
  const navigate = useNavigate();

  async function openChat(player: UnseenPlayer): Promise<AppErrorCode | null> {
    const result = await safeAsync(() => contactForumAuthor(supabase, player.participantId), {
      code: 'DB-1',
      context: { operation: 'seen-by-chat', kind },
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
    <SeenByDialog
      kind={kind}
      seenBy={seenBy}
      publishedAt={publishedAt}
      onOpenChat={permissions.has('messages.inbox') ? openChat : null}
    />
  );
}
