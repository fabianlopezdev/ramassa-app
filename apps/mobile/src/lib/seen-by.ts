/**
 * Who has opened an avís (RAPP-1048), a story or a forum post (RAPP-1059), on
 * the team's phone, and the chat with a player who has not. The database
 * checks the permission of each kind: `announcements.edit` or
 * `announcements.publish`, `knowledge.edit` or `knowledge.publish`, and
 * `forum.moderate`.
 */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@ramassa/shared/auth';
import { contactForumAuthor } from '@ramassa/shared/forum';
import { fetchSeenBy, type SeenByKind } from '@ramassa/shared/seen-by';
import { supabase } from './supabase';

/** Asked only once players have had the thing. */
export function useSeenBy(kind: SeenByKind, itemId: string, hasReachedPlayers: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['content', user?.id ?? 'signed-out', 'seen-by', kind, itemId],
    queryFn: () => fetchSeenBy(supabase, kind, itemId),
    enabled: user !== null && itemId.length > 0 && hasReachedPlayers,
  });
}

/** Opens the chat with a player, with the call the forum uses (RAPP-1048). */
export function useOpenPlayerChat() {
  return useMutation({
    mutationFn: (participantId: string) => contactForumAuthor(supabase, participantId),
  });
}
