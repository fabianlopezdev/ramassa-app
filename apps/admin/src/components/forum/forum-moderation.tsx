import { AuthenticatedMediaImage } from '@/components/content/authenticated-media-image';
import { CategoryColorSelect } from '@/components/content/category-color-select';
import { CategoryListItem } from '@/components/content/category-manager-parts';
import { ForumAuthorLine } from '@/components/forum/forum-author-line';
import { ForumPostComposer } from '@/components/forum/forum-post-composer';
import { ForumPostList } from '@/components/forum/forum-post-list';
import { ForumThreadSheet, type ForumThread } from '@/components/forum/forum-thread-sheet';
import { Page, PageHeader } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { safeAsync } from '@/lib/observability';
import { usePersonCards } from '@/lib/person-cards';
import { adminClientEnv, supabase } from '@/lib/supabase';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { AppError } from '@ramassa/shared/errors';
import {
  contactForumAuthor,
  deleteForumCategory,
  moderateForumTarget,
  saveForumCategory,
  setForumPostCategory,
  setForumPostPinned,
  type ForumCategoryInput,
  type ForumCategoryRow,
  type ForumModerationAction,
  type ForumModerationQueueRow,
  type ForumPostRow,
} from '@ramassa/shared/forum';
import { resolveLocalizedText, SUPPORTED_LANGUAGES } from '@ramassa/shared/i18n';
import type { LanguageCode } from '@ramassa/shared/schemas';
import { SECTION_COLOR_CHOICES } from '@ramassa/shared/section-colors';
import { deleteMediaItem } from '@ramassa/shared/upload-client';

export type ForumPageView = 'posts' | 'reports';

export interface ForumModerationProps {
  readonly queue: readonly ForumModerationQueueRow[];
  readonly categories: readonly ForumCategoryRow[];
  /** Every post players see, pinned first then newest (RAPP-1008). */
  readonly posts: readonly ForumPostRow[];
  /** The thread open in the side sheet, or null when none is open. */
  readonly thread: ForumThread | null;
  readonly view: ForumPageView;
}

/**
 * The forum page (RAPP-1008): "Publicacions" shows the board as players read
 * it, where staff open a thread, publish and reply; "Denúncies" holds the
 * report queue. The category manager stays under both views.
 */
export function ForumModeration({ queue, categories, posts, thread, view }: ForumModerationProps) {
  const { t, i18n } = useTranslation(['forum', 'nav']);
  const { permissions } = useAuth();
  const authorIds = useMemo(() => queue.map((row) => row.author_id), [queue]);
  const cards = usePersonCards(authorIds);
  const router = useRouter();
  const navigate = useNavigate();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const { session } = useAuth();

  async function run(key: string, operation: () => Promise<void>) {
    setBusyKey(key);
    setErrorMessage(null);
    const result = await safeAsync(operation);
    setBusyKey(null);
    if (!result.ok) {
      setErrorMessage(t('moderationActionFailed'));
      return;
    }
    await router.invalidate();
  }

  async function moderate(row: ForumModerationQueueRow, action: ForumModerationAction) {
    if (action === 'delete' && !window.confirm(t('moderationDeleteConfirm'))) return;
    if (row.target_type === 'media' && action === 'delete') {
      await run(`${row.target_id}:${action}`, async () => {
        if (session === null || adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL === undefined) {
          throw new AppError('AUTH-2');
        }
        const result = await deleteMediaItem({
          mediaWorkerUrl: adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL,
          accessToken: session.access_token,
          mediaItemId: row.target_id,
        });
        if (!result.ok) throw result.error;
      });
      return;
    }
    await run(`${row.target_id}:${action}`, () =>
      moderateForumTarget(supabase, {
        targetType: row.target_type,
        targetId: row.target_id,
        action,
      }),
    );
  }

  async function contact(row: ForumModerationQueueRow) {
    setBusyKey(`${row.target_id}:contact`);
    setErrorMessage(null);
    const result = await safeAsync(() => contactForumAuthor(supabase, row.author_id));
    setBusyKey(null);
    if (!result.ok) {
      setErrorMessage(t('moderationActionFailed'));
      return;
    }
    await navigate({
      to: '/messages/$conversationId',
      params: { conversationId: result.value },
      search: { assigned: false, participant: 'all', q: '', unread: false },
    });
  }

  return (
    <Page>
      <PageHeader
        title={t('nav:staff.forum')}
        actions={
          permissions.has('forum.moderate') ? (
            <ForumPostComposer categories={categories} />
          ) : undefined
        }
      />
      <Tabs
        value={view}
        onValueChange={(next) =>
          void navigate({
            to: '/forum',
            search: (prev) => ({ ...prev, view: next as ForumPageView }),
            replace: true,
          })
        }
      >
        <TabsList variant="line">
          <TabsTrigger value="posts">{t('staffViewPosts')}</TabsTrigger>
          <TabsTrigger value="reports">
            {t('staffViewReports')}
            {queue.length > 0 ? <Badge variant="secondary">{queue.length}</Badge> : null}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="posts" className="pt-4">
          <ForumPostList posts={posts} categories={categories} />
        </TabsContent>
        <TabsContent value="reports" className="space-y-6 pt-4">
          <p className="text-start text-sm text-muted-foreground">
            {t('moderationCount', { count: queue.length })}
          </p>
          {errorMessage === null ? null : (
            <p role="alert" className="text-start text-sm text-destructive">
              {errorMessage}
            </p>
          )}
          {queue.length === 0 ? (
            <Card className="text-center">
              <p className="font-medium">{t('moderationEmptyTitle')}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t('moderationEmptyBody')}</p>
            </Card>
          ) : (
            <ol className="space-y-4">
              {queue.map((row) => {
                const category = categories.find((candidate) => candidate.id === row.category_id);
                const categoryLabel =
                  category === undefined
                    ? t('moderationUnknownCategory')
                    : (resolveLocalizedText(category.name, i18n.resolvedLanguage as LanguageCode)
                        ?.text ?? category.slug);
                return (
                  <Card asChild className="space-y-4" key={`${row.target_type}:${row.target_id}`}>
                    <li>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant="destructive">
                              {t('moderationFlags', { count: row.flag_count })}
                            </Badge>
                            <Badge variant="outline">
                              {t(`moderationTarget.${row.target_type}`)}
                            </Badge>
                            {row.target_type === 'media' ? null : (
                              <Badge variant="secondary">{categoryLabel}</Badge>
                            )}
                          </div>
                          <ForumAuthorLine
                            name={row.author_first_name ?? ''}
                            avatarKey={cards.get(row.author_id)?.avatarKey}
                            date={row.first_flagged_at}
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <ActionButton
                            label={t('moderationDismiss')}
                            busy={busyKey === `${row.target_id}:dismiss`}
                            onClick={() => void moderate(row, 'dismiss')}
                          />
                          <ActionButton
                            label={t('moderationHide')}
                            busy={busyKey === `${row.target_id}:hide`}
                            onClick={() => void moderate(row, 'hide')}
                          />
                          <ActionButton
                            label={t('moderationDelete')}
                            busy={busyKey === `${row.target_id}:delete`}
                            destructive
                            onClick={() => void moderate(row, 'delete')}
                          />
                          <ActionButton
                            label={t('moderationContact')}
                            busy={busyKey === `${row.target_id}:contact`}
                            onClick={() => void contact(row)}
                          />
                        </div>
                      </div>
                      <p className="whitespace-pre-wrap text-start text-sm">
                        {row.content ?? t('deletedTombstone')}
                      </p>
                      {row.target_type === 'media' && row.media_thumbnail_url !== null ? (
                        <AuthenticatedMediaImage
                          objectKeyOrUrl={row.media_thumbnail_url}
                          mediaWorkerUrl={adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL ?? ''}
                          accessToken={session?.access_token}
                          alt={row.content ?? t('moderationTarget.media')}
                          className="max-h-64 rounded-lg object-contain"
                        />
                      ) : null}
                      <div className="space-y-1 text-sm text-muted-foreground">
                        <p>
                          {t('moderationReasons')}:{' '}
                          {row.reasons.map((reason) => t(`flagReasons.${reason}`)).join(', ')}
                        </p>
                        {row.comments.map((comment, index) => (
                          <blockquote
                            key={`${row.target_id}:comment:${index}`}
                            className="border-s-2 border-border ps-3"
                          >
                            {comment}
                          </blockquote>
                        ))}
                      </div>
                      {row.target_type === 'post' ? (
                        <div className="flex flex-wrap items-end gap-3">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={busyKey !== null}
                            onClick={() =>
                              void run(`${row.target_id}:pin`, () =>
                                setForumPostPinned(supabase, row.target_id, !row.is_pinned),
                              )
                            }
                          >
                            {row.is_pinned ? t('moderationUnpin') : t('moderationPin')}
                          </Button>
                          <label className="space-y-1 text-sm font-medium">
                            <span>{t('moderationCategory')}</span>
                            <NativeSelect
                              value={row.category_id ?? ''}
                              disabled={busyKey !== null}
                              onChange={(event) =>
                                void run(`${row.target_id}:category`, () =>
                                  setForumPostCategory(supabase, row.target_id, event.target.value),
                                )
                              }
                            >
                              {categories.map((candidate) => (
                                <option key={candidate.id} value={candidate.id}>
                                  {resolveLocalizedText(
                                    candidate.name,
                                    i18n.resolvedLanguage as LanguageCode,
                                  )?.text ?? candidate.slug}
                                </option>
                              ))}
                            </NativeSelect>
                          </label>
                        </div>
                      ) : null}
                    </li>
                  </Card>
                );
              })}
            </ol>
          )}
        </TabsContent>
      </Tabs>
      <ForumCategoryManager categories={categories} />
      <ForumThreadSheet thread={thread} categories={categories} />
    </Page>
  );
}

function ActionButton({
  label,
  busy,
  destructive = false,
  onClick,
}: {
  readonly label: string;
  readonly busy: boolean;
  readonly destructive?: boolean;
  readonly onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant={destructive ? 'destructive' : 'outline'}
      disabled={busy}
      onClick={onClick}
    >
      {busy ? `${label}…` : label}
    </Button>
  );
}

/**
 * A forum category's colour comes from the shared section palette (RAPP-893);
 * `neutral` is the stored name for a category with no colour, where a new
 * category starts, as it does in the staff app.
 */
const FORUM_CATEGORY_NO_COLOR = 'neutral';

const emptyCategory = (): ForumCategoryInput => ({
  id: null,
  name: { ca: '', es: '', en: '', fr: '', ar: '', fa: '' },
  slug: '',
  icon: 'message-circle',
  color: FORUM_CATEGORY_NO_COLOR,
  sortOrder: 0,
});

function ForumCategoryManager({
  categories,
}: {
  readonly categories: readonly ForumCategoryRow[];
}) {
  const { t, i18n } = useTranslation('forum');
  const router = useRouter();
  const [draft, setDraft] = useState<ForumCategoryInput>(emptyCategory);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setIsSaving(true);
    setErrorMessage(null);
    const result = await safeAsync(() => saveForumCategory(supabase, draft));
    setIsSaving(false);
    if (!result.ok) {
      setErrorMessage(t('categorySaveFailed'));
      return;
    }
    setDraft(emptyCategory());
    await router.invalidate();
  }

  function edit(category: ForumCategoryRow) {
    setDraft({
      id: category.id,
      name: {
        ca: category.name.ca ?? '',
        es: category.name.es ?? '',
        en: category.name.en ?? '',
        fr: category.name.fr ?? '',
        ar: category.name.ar ?? '',
        fa: category.name.fa ?? '',
      },
      slug: category.slug,
      icon: category.icon,
      color: category.color,
      sortOrder: category.sort_order,
    });
  }

  async function remove(categoryId: string) {
    if (!window.confirm(t('categoryDeleteConfirm'))) return;
    setErrorMessage(null);
    const result = await safeAsync(() => deleteForumCategory(supabase, categoryId));
    if (!result.ok) {
      setErrorMessage(t('categoryDeleteFailed'));
      return;
    }
    await router.invalidate();
  }

  return (
    <section className="space-y-4 border-t border-border pt-6">
      <h2 className="text-start text-xl font-semibold">{t('categoryManagerTitle')}</h2>
      <ul className="flex flex-col gap-2" data-testid="forum-category-list">
        {categories.map((category) => (
          <CategoryListItem
            key={category.id}
            testId={`forum-category-row-${category.id}`}
            name={
              resolveLocalizedText(category.name, i18n.resolvedLanguage as LanguageCode)?.text ??
              category.slug
            }
            slug={category.slug}
            color={category.color}
          >
            <Button type="button" size="sm" variant="outline" onClick={() => edit(category)}>
              {t('categoryEdit')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              onClick={() => void remove(category.id)}
            >
              {t('categoryDelete')}
            </Button>
          </CategoryListItem>
        ))}
      </ul>
      <Card asChild className="grid gap-3 md:grid-cols-2">
        <form onSubmit={(event) => void submit(event)}>
          {SUPPORTED_LANGUAGES.map((language) => (
            <label key={language} className="space-y-1 text-sm font-medium">
              <span>{t('categoryName', { language: language.toUpperCase() })}</span>
              <Input
                required
                value={draft.name[language]}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    name: { ...current.name, [language]: event.target.value },
                  }))
                }
              />
            </label>
          ))}
          <CategoryField
            label={t('categorySlug')}
            value={draft.slug}
            onChange={(slug) => setDraft((current) => ({ ...current, slug }))}
          />
          <CategoryField
            label={t('categoryIcon')}
            value={draft.icon}
            onChange={(icon) => setDraft((current) => ({ ...current, icon }))}
          />
          <CategoryColorSelect
            value={draft.color}
            onChange={(color) => setDraft((current) => ({ ...current, color }))}
            testId="forum-category-color"
            choices={SECTION_COLOR_CHOICES}
            noneValue={FORUM_CATEGORY_NO_COLOR}
          />
          <label className="space-y-1 text-sm font-medium">
            <span>{t('categorySortOrder')}</span>
            <Input
              type="number"
              required
              value={draft.sortOrder}
              onChange={(event) =>
                setDraft((current) => ({ ...current, sortOrder: Number(event.target.value) }))
              }
            />
          </label>
          {errorMessage === null ? null : (
            <p role="alert" className="text-sm text-destructive md:col-span-2">
              {errorMessage}
            </p>
          )}
          <div className="flex gap-2 md:col-span-2">
            <Button type="submit" disabled={isSaving}>
              {draft.id === null ? t('categoryCreate') : t('categorySave')}
            </Button>
            {draft.id === null ? null : (
              <Button type="button" variant="outline" onClick={() => setDraft(emptyCategory())}>
                {t('cancel')}
              </Button>
            )}
          </div>
        </form>
      </Card>
    </section>
  );
}

function CategoryField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  return (
    <label className="space-y-1 text-sm font-medium">
      <span>{label}</span>
      <Input required value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}
