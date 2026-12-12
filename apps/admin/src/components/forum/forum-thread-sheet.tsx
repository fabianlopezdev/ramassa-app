import { AuthenticatedMediaImage } from '@/components/content/authenticated-media-image';
import { SeenBy } from '@/components/content/seen-by';
import { ForumAuthorLine } from '@/components/forum/forum-author-line';
import { forumCategoryName } from '@/components/forum/forum-post-list';
import { ErrorNotice } from '@/components/layout/error-notice';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Sheet, SheetContent, SheetFooter, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Textarea } from '@/components/ui/textarea';
import { safeAsync } from '@/lib/observability';
import { usePersonCards } from '@/lib/person-cards';
import { adminClientEnv, supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import {
  createForumReply,
  type ForumCategoryRow,
  type ForumPostRow,
  type ForumReplyRow,
} from '@ramassa/shared/forum';
import { buildReplyThread } from '@ramassa/shared/forum-thread';
import { useLanguage } from '@ramassa/shared/i18n';
import { FORUM_REPLY_MAX_LENGTH, forumReplyInputSchema } from '@ramassa/shared/schemas';
import type { SeenBy as SeenByData } from '@ramassa/shared/seen-by';

export interface ForumThread {
  readonly post: ForumPostRow;
  readonly replies: readonly ForumReplyRow[];
  /** Who has opened the post (RAPP-1059); null when it may not be asked. */
  readonly seenBy: SeenByData | null;
}

interface ReplyTarget {
  /** The message "Respon" was pressed on: the post's id or the answer's id. */
  readonly messageId: string;
  readonly name: string;
  readonly parentReplyId: string | null;
}

/**
 * One post with its answers in two levels, as players read it (RAPP-1008,
 * RAPP-884). A holder of `forum.moderate` answers the post or any answer;
 * an answer to a second-level answer joins its first-level parent, the app's
 * rule. Hidden answers are left out here; they live in the reports view.
 */
export function ForumThreadSheet({
  thread,
  categories,
}: {
  readonly thread: ForumThread | null;
  readonly categories: readonly ForumCategoryRow[];
}) {
  const { t, i18n } = useTranslation(['forum', 'errors']);
  const { language } = useLanguage();
  const { session, permissions } = useAuth();
  const navigate = useNavigate();
  const router = useRouter();
  const canWrite = permissions.has('forum.moderate');
  const [target, setTarget] = useState<ReplyTarget | null>(null);
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [emptyText, setEmptyText] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const readable = useMemo(
    () =>
      (thread?.replies ?? []).filter(
        (reply) => reply.visibility === 'visible' || reply.visibility === 'deleted',
      ),
    [thread],
  );
  const entries = useMemo(() => buildReplyThread(readable), [readable]);
  const authorIds = useMemo(
    () => (thread === null ? [] : [thread.post.author_id, ...readable.map((r) => r.author_id)]),
    [thread, readable],
  );
  const cards = usePersonCards(authorIds);

  function close() {
    setTarget(null);
    setContent('');
    setErrorCode(null);
    void navigate({ to: '/forum', search: (prev) => ({ ...prev, post: undefined }) });
  }

  function choose(next: ReplyTarget) {
    setTarget(next);
    setEmptyText(false);
    setErrorCode(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (thread === null || target === null) return;
    const parsed = forumReplyInputSchema.safeParse({
      postId: thread.post.id,
      content,
      parentReplyId: target.parentReplyId,
      contentLanguage: language,
    });
    if (!parsed.success) {
      setEmptyText(true);
      return;
    }
    setEmptyText(false);
    setErrorCode(null);
    setBusy(true);
    const result = await safeAsync(() => createForumReply(supabase, parsed.data));
    setBusy(false);
    if (!result.ok) {
      setErrorCode(result.error.code);
      return;
    }
    setContent('');
    setTarget(null);
    await router.invalidate();
  }

  function replyButton(next: ReplyTarget) {
    return (
      <Button type="button" variant="outline" size="sm" onClick={() => choose(next)}>
        {t('reply')}
      </Button>
    );
  }

  function answer(reply: ForumReplyRow, level: 1 | 2) {
    const selected = target?.messageId === reply.id;
    return (
      <div
        className={cn('space-y-2 rounded-lg p-2', selected ? 'bg-primary/10' : null)}
        data-testid={`forum-thread-reply-${reply.id}`}
      >
        <ForumAuthorLine
          name={reply.author_first_name}
          avatarKey={cards.get(reply.author_id)?.avatarKey}
          date={reply.created_at}
        />
        <p dir="auto" className="whitespace-pre-wrap text-start text-sm">
          {reply.visibility === 'deleted' || reply.content === null
            ? t('deletedTombstone')
            : reply.content}
        </p>
        {canWrite && reply.visibility === 'visible'
          ? replyButton({
              messageId: reply.id,
              name: reply.author_first_name,
              parentReplyId: level === 1 ? reply.id : reply.parent_reply_id,
            })
          : null}
      </div>
    );
  }

  const post = thread?.post ?? null;
  const seenBy = thread?.seenBy ?? null;
  const categoryLabel =
    post === null ? null : forumCategoryName(categories, post.category_id, i18n.resolvedLanguage);

  return (
    <Sheet
      open={thread !== null}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="w-full overflow-y-auto sm:max-w-xl"
      >
        <SheetHeader>
          <SheetTitle>{t('detailTitle')}</SheetTitle>
        </SheetHeader>
        {post === null ? null : (
          <div className="flex flex-col gap-6 px-4">
            <article
              className={cn(
                'space-y-3 rounded-lg p-2',
                target?.messageId === post.id ? 'bg-primary/10' : null,
              )}
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <ForumAuthorLine
                  name={post.author_first_name}
                  avatarKey={cards.get(post.author_id)?.avatarKey}
                  date={post.created_at}
                />
                <div className="flex flex-wrap items-center gap-2">
                  {seenBy === null ? null : (
                    <SeenBy kind="forumPost" seenBy={seenBy} publishedAt={post.created_at} />
                  )}
                  {post.is_pinned ? <Badge variant="outline">{t('pinned')}</Badge> : null}
                  {categoryLabel === null ? null : (
                    <Badge variant="secondary">{categoryLabel}</Badge>
                  )}
                </div>
              </div>
              <p dir="auto" className="whitespace-pre-wrap text-start text-sm">
                {post.visibility === 'deleted' || post.content === null
                  ? t('deletedTombstone')
                  : post.content}
              </p>
              {post.image_url === null || post.visibility === 'deleted' ? null : (
                <AuthenticatedMediaImage
                  objectKeyOrUrl={post.image_url}
                  mediaWorkerUrl={adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL ?? ''}
                  accessToken={session?.access_token}
                  alt={post.content ?? t('detailTitle')}
                  className="w-full rounded-lg object-cover"
                />
              )}
              {canWrite && post.visibility === 'visible'
                ? replyButton({
                    messageId: post.id,
                    name: post.author_first_name,
                    parentReplyId: null,
                  })
                : null}
            </article>
            {entries.length === 0 ? (
              <p
                className="text-start text-sm text-muted-foreground"
                data-testid="forum-thread-no-replies"
              >
                {t('noReplies')}
              </p>
            ) : null}
            <ol className="space-y-4" data-testid="forum-thread-replies">
              {entries.map((entry) => (
                <li key={entry.reply.id} className="space-y-3">
                  {answer(entry.reply, 1)}
                  {entry.children.length === 0 ? null : (
                    <ol className="ms-8 space-y-3 border-s ps-4">
                      {entry.children.map((child) => (
                        <li key={child.id}>{answer(child, 2)}</li>
                      ))}
                    </ol>
                  )}
                </li>
              ))}
            </ol>
          </div>
        )}
        {target === null || !canWrite ? null : (
          <SheetFooter className="border-t border-border">
            <form
              className="flex flex-col gap-3"
              noValidate
              onSubmit={(event) => void submit(event)}
            >
              <Field>
                <FieldLabel htmlFor="forum-reply-text">
                  {t('replyingTo', { name: target.name })}
                </FieldLabel>
                <Textarea
                  id="forum-reply-text"
                  dir="auto"
                  rows={3}
                  maxLength={FORUM_REPLY_MAX_LENGTH}
                  placeholder={t('replyPlaceholder')}
                  value={content}
                  aria-invalid={emptyText}
                  onChange={(event) => setContent(event.target.value)}
                />
                <p className="text-end text-sm text-muted-foreground tabular-nums">
                  {t('charactersRemaining', { count: FORUM_REPLY_MAX_LENGTH - content.length })}
                </p>
                {emptyText ? <FieldError>{t('contentRequired')}</FieldError> : null}
              </Field>
              {errorCode === null ? null : (
                <ErrorNotice>
                  {t('replyFailed')} {t(`errors:${errorCode}`)}
                </ErrorNotice>
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {busy ? t('replying') : t('reply')}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setTarget(null);
                    setContent('');
                    setEmptyText(false);
                    setErrorCode(null);
                  }}
                >
                  {t('cancel')}
                </Button>
              </div>
            </form>
          </SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
