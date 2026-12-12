import { ForumModeration } from '@/components/forum/forum-moderation';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { keepRowsOnFailedRefresh, useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import {
  fetchForumCategories,
  fetchForumModerationQueue,
  fetchForumPost,
  fetchForumPosts,
  fetchForumReplies,
} from '@ramassa/shared/forum';
import { fetchSeenBy } from '@ramassa/shared/seen-by';

/**
 * The forum page has two views (RAPP-1008): every post players see, and the
 * reports waiting for a moderator. `post` keeps an open thread in the address,
 * so a reload or a shared link opens it again.
 */
const forumSearchSchema = z.object({
  view: z.enum(['posts', 'reports']).optional().catch(undefined),
  post: z.uuid().optional().catch(undefined),
});

/** A failed timer refresh keeps the rows on screen (RAPP-1013). */
const liveRows = keepRowsOnFailedRefresh();

export const Route = createFileRoute('/_staff/forum')({
  ssr: false,
  validateSearch: forumSearchSchema,
  loaderDeps: ({ search }) => ({ post: search.post }),
  loader: (args) =>
    liveRows(args, async ({ deps }) => {
      const [queue, categories, posts, thread] = await Promise.all([
        fetchForumModerationQueue(supabase),
        fetchForumCategories(supabase),
        fetchForumPosts(supabase),
        deps.post === undefined
          ? Promise.resolve(null)
          : Promise.all([
              fetchForumPost(supabase, deps.post),
              fetchForumReplies(supabase, deps.post),
              // Who has opened the post (RAPP-1059): forum moderators only, so
              // a refusal or a failure shows nothing.
              fetchSeenBy(supabase, 'forumPost', deps.post).catch(() => null),
            ])
              .then(([post, replies, seenBy]) => ({ post, replies, seenBy }))
              // A post that is gone or out of reach opens nothing.
              .catch(() => null),
      ]);
      return withMediaPlaceholders({ queue, categories, posts, thread });
    }),
  component: StaffForumPage,
});

function StaffForumPage() {
  useLiveRoute(Route.id);
  const { queue, categories, posts, thread } = Route.useLoaderData();
  const search = Route.useSearch();
  return (
    <ForumModeration
      queue={queue}
      categories={categories}
      posts={posts}
      thread={thread}
      view={search.view ?? 'posts'}
    />
  );
}
