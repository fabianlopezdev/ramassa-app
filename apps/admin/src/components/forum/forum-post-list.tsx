import { AuthenticatedMediaImage } from '@/components/content/authenticated-media-image';
import { ForumAuthorLine } from '@/components/forum/forum-author-line';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { usePersonCards } from '@/lib/person-cards';
import { adminClientEnv } from '@/lib/supabase';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import type { ForumCategoryRow, ForumPostRow } from '@ramassa/shared/forum';
import { resolveLocalizedText } from '@ramassa/shared/i18n';
import type { LanguageCode } from '@ramassa/shared/schemas';

/** A category's name in the reader's language, or null when it is unknown. */
export function forumCategoryName(
  categories: readonly ForumCategoryRow[],
  categoryId: string | null,
  language: string | undefined,
): string | null {
  const category = categories.find((candidate) => candidate.id === categoryId);
  if (category === undefined) return null;
  return resolveLocalizedText(category.name, language as LanguageCode)?.text ?? category.slug;
}

/**
 * Every post players see on Comunitat, in their order: pinned first, then
 * newest (RAPP-1008). A post opens its thread in the side sheet.
 */
export function ForumPostList({
  posts,
  categories,
}: {
  readonly posts: readonly ForumPostRow[];
  readonly categories: readonly ForumCategoryRow[];
}) {
  const { t, i18n } = useTranslation('forum');
  const { session } = useAuth();
  const authorIds = useMemo(() => posts.map((post) => post.author_id), [posts]);
  const cards = usePersonCards(authorIds);

  if (posts.length === 0) {
    return (
      <Card className="text-center">
        <p className="font-medium">{t('emptyTitle')}</p>
      </Card>
    );
  }

  return (
    <ol className="space-y-4" data-testid="forum-post-list">
      {posts.map((post) => {
        const categoryLabel =
          forumCategoryName(categories, post.category_id, i18n.resolvedLanguage) ??
          t('moderationUnknownCategory');
        return (
          <Card asChild className="relative space-y-3 hover:bg-muted/40" key={post.id}>
            <li>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <ForumAuthorLine
                  name={post.author_first_name}
                  avatarKey={cards.get(post.author_id)?.avatarKey}
                  date={post.created_at}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="secondary">{categoryLabel}</Badge>
                  {post.is_pinned ? <Badge variant="outline">{t('pinned')}</Badge> : null}
                </div>
              </div>
              <p dir="auto" className="line-clamp-3 whitespace-pre-wrap text-start text-sm">
                {post.content ?? t('deletedTombstone')}
              </p>
              {post.image_url === null ? null : (
                <AuthenticatedMediaImage
                  objectKeyOrUrl={post.image_url}
                  mediaWorkerUrl={adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL ?? ''}
                  accessToken={session?.access_token}
                  alt={post.content ?? t('detailTitle')}
                  className="max-h-40 rounded-lg object-cover"
                />
              )}
              <p className="text-sm text-muted-foreground">
                {t('repliesCount', { count: post.reply_count })}
              </p>
              {/* The link covers the whole card, so a click anywhere opens the thread. */}
              <Link
                to="/forum"
                search={(prev) => ({ ...prev, post: post.id })}
                aria-label={t('openPost', { name: post.author_first_name })}
                className="absolute inset-0 rounded-[inherit] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              />
            </li>
          </Card>
        );
      })}
    </ol>
  );
}
