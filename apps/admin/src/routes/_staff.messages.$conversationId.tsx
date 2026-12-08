import { StaffConversationDetail } from '@/components/messaging/conversation-manager';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { createFileRoute } from '@tanstack/react-router';
import { fetchConversation, fetchConversationPeer } from '@ramassa/shared/messaging';

export const Route = createFileRoute('/_staff/messages/$conversationId')({
  ssr: false,
  loader: async ({ params }) => {
    const conversation = await fetchConversation(supabase, params.conversationId);
    const peer = await fetchConversationPeer(supabase, conversation.userId);
    return withMediaPlaceholders({ conversation, peer });
  },
  component: StaffDirectConversation,
});

function StaffDirectConversation() {
  const { conversationId } = Route.useParams();
  const { conversation, peer } = Route.useLoaderData();
  return (
    <StaffConversationDetail
      conversationId={conversationId}
      conversation={conversation}
      peer={peer}
    />
  );
}
