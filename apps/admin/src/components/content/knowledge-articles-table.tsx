import { actionsColumn, DataTable } from '@/components/data-table/data-table';
import { DataTablePager } from '@/components/data-table/data-table-pager';
import { Page } from '@/components/layout/page';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { TableCard } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';
import { purgeRemovedKnowledgeFilesQuietly } from '@/lib/knowledge-file-purge';
import {
  KNOWLEDGE_SCOPE_NEW,
  KNOWLEDGE_SCOPE_PATHS,
  KNOWLEDGE_SCOPE_TITLE,
} from '@/lib/knowledge-scope';
import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { Link, useNavigate, useRouter } from '@tanstack/react-router';
import type { ColumnDef } from '@tanstack/react-table';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getAnnouncementLifecycle } from '@ramassa/shared/announcements';
import { useAuth } from '@ramassa/shared/auth';
import type { AppErrorCode } from '@ramassa/shared/errors';
import { resolveLocalizedText } from '@ramassa/shared/i18n';
import {
  deleteKnowledgeArticle,
  hasKnowledgeFiles,
  KNOWLEDGE_PAGE_SIZE,
  knowledgeArticleFiles,
  transitionParticipantStory,
  type KnowledgeArticleListRow,
  type KnowledgeArticlePage,
  type KnowledgeSearch,
  type KnowledgeStaffScope,
} from '@ramassa/shared/knowledge';

export interface KnowledgeArticlesTableProps {
  readonly page: KnowledgeArticlePage;
  readonly search: KnowledgeSearch;
  /** Which of the three lists this is (RAPP-999): Guies, Històries or Documents. */
  readonly scope: KnowledgeStaffScope;
}

export function KnowledgeArticlesTable({ page, search, scope }: KnowledgeArticlesTableProps) {
  const { t } = useTranslation(['knowledge', 'errors', 'forum', 'playerServices']);
  const navigate = useNavigate();
  const listPath = KNOWLEDGE_SCOPE_PATHS[scope];
  const newKey = KNOWLEDGE_SCOPE_NEW[scope];
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AppErrorCode | null>(null);
  const { permissions } = useAuth();

  function applySearch(next: Partial<KnowledgeSearch>) {
    void navigate({ to: listPath, search: { ...search, page: 1, ...next } });
  }

  const mutateRow = useCallback(
    async (rowId: string, operation: () => Promise<void>) => {
      setBusyId(rowId);
      setErrorCode(null);
      const result = await safeAsync(
        async () => {
          await operation();
          await router.invalidate({ sync: true });
        },
        { code: 'DB-1', context: { operation: 'mutate-knowledge-resource' } },
      );
      if (!result.ok) setErrorCode(result.error.code);
      setBusyId(null);
    },
    [router],
  );

  const columns = useMemo<ColumnDef<KnowledgeArticleListRow, unknown>[]>(
    () => [
      {
        id: 'title',
        header: t('knowledge:columnTitle'),
        cell: ({ row }) => (
          <Link
            to="/content/knowledge/$articleId"
            params={{ articleId: row.original.id }}
            className="font-medium underline-offset-4 hover:underline"
            data-testid={`knowledge-link-${row.original.id}`}
          >
            {resolveLocalizedText(row.original.title, 'ca')?.text ??
              t('knowledge:contentUnavailable')}
          </Link>
        ),
      },
      {
        id: 'category',
        header: t('knowledge:columnCategory'),
        cell: ({ row }) => row.original.category.name.ca,
      },
      {
        id: 'type',
        header: t('knowledge:columnType'),
        cell: ({ row }) => typeLabel(row.original, t),
      },
      {
        id: 'status',
        header: t('knowledge:columnStatus'),
        cell: ({ row }) => <KnowledgeStatusBadge article={row.original} />,
      },
      {
        id: 'author',
        header: t('knowledge:columnAuthor'),
        cell: ({ row }) =>
          row.original.author_first_name === null
            ? t('knowledge:noAuthor')
            : t('knowledge:participantAttribution', { name: row.original.author_first_name }),
      },
      actionsColumn<KnowledgeArticleListRow>(t('knowledge:columnActions'), ({ row }) => (
        <>
          {row.original.story_status === 'submitted' ? (
            <Button
              type="button"
              size="sm"
              disabled={busyId === row.original.id}
              data-testid={`knowledge-start-review-${row.original.id}`}
              onClick={() =>
                void mutateRow(row.original.id, () =>
                  transitionParticipantStory(
                    supabase,
                    row.original.id,
                    'submitted',
                    'in_review',
                    null,
                  ),
                )
              }
            >
              {t('knowledge:startReview')}
            </Button>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="destructive"
            disabled={busyId === row.original.id}
            data-testid={`knowledge-delete-${row.original.id}`}
            onClick={() => {
              if (!window.confirm(t('knowledge:deleteConfirm'))) return;
              void mutateRow(row.original.id, async () => {
                await deleteKnowledgeArticle(supabase, row.original.id);
                // Its files leave storage too (RAPP-1076).
                await purgeRemovedKnowledgeFilesQuietly();
              });
            }}
          >
            {t('knowledge:delete')}
          </Button>
        </>
      )),
    ],
    [busyId, mutateRow, t],
  );

  const pages = Math.max(1, Math.ceil(page.total / KNOWLEDGE_PAGE_SIZE));
  return (
    <Page className="gap-4" data-testid="knowledge-table">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t(KNOWLEDGE_SCOPE_TITLE[scope])}</h1>
          <p className="text-sm text-muted-foreground">
            {t('knowledge:summary', { count: page.total })}
          </p>
        </div>
        <div className="flex gap-2">
          {scope === 'guides' && permissions.has('knowledge.edit') ? (
            <Button asChild variant="outline" size="lg">
              <Link to="/content/knowledge/categories">{t('knowledge:categoriesAction')}</Link>
            </Button>
          ) : null}
          {newKey === null ? null : (
            <Button asChild size="lg">
              <Link
                to="/content/knowledge/new"
                search={scope === 'documents' ? { scope: 'documents' } : {}}
              >
                {t(newKey)}
              </Link>
            </Button>
          )}
        </div>
      </header>
      {scope === 'stories' ? (
        <div className="grid gap-3 md:grid-cols-2">
          <label className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t('knowledge:filterStoryStatus')}</span>
            <NativeSelect
              id="knowledge-story-status-filter"
              name="knowledge-story-status-filter"
              data-testid="knowledge-story-status-filter"
              value={search.storyStatus}
              onChange={(event) =>
                applySearch({
                  storyStatus: event.target.value as KnowledgeSearch['storyStatus'],
                })
              }
            >
              <option value="all">{t('knowledge:filterAll')}</option>
              {(
                ['submitted', 'in_review', 'changes_requested', 'published', 'rejected'] as const
              ).map((status) => (
                <option key={status} value={status}>
                  {t(`knowledge:status${camelLabel(status)}`)}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
      ) : null}
      <TableCard>
        <DataTable
          columns={columns}
          rows={page.rows}
          sorting={[]}
          onSortingChange={() => undefined}
          empty={
            <div className="p-5">
              <p className="font-medium">{t('knowledge:emptyTitle')}</p>
              {scope === 'stories' ? (
                <>
                  <p className="text-sm text-muted-foreground">{t('knowledge:emptyBody')}</p>
                  <Button variant="outline" onClick={() => applySearch({ storyStatus: 'all' })}>
                    {t('knowledge:clearFilters')}
                  </Button>
                </>
              ) : null}
            </div>
          }
        />
      </TableCard>
      {errorCode === null ? null : (
        <p role="alert" className="text-sm text-destructive">
          {t(`errors:${errorCode}`)}
        </p>
      )}
      <DataTablePager
        page={search.page}
        pages={pages}
        onPageChange={(next) => void navigate({ to: listPath, search: { ...search, page: next } })}
      />
    </Page>
  );
}

function KnowledgeStatusBadge({ article }: { readonly article: KnowledgeArticleListRow }) {
  const { t } = useTranslation('knowledge');
  const status =
    article.story_status ??
    getAnnouncementLifecycle({
      status: article.is_published ? 'published' : 'draft',
      publishedAt: article.published_at,
      expiresAt: article.expires_at,
    });
  return (
    <Badge variant={status === 'rejected' || status === 'expired' ? 'outline' : 'secondary'}>
      {t(`status${camelLabel(status)}`)}
    </Badge>
  );
}

function camelLabel(value: string): string {
  return value
    .split('_')
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join('');
}

function typeLabel(article: KnowledgeArticleListRow, t: (key: string) => string): string {
  // A document can be an uploaded file (RAPP-1039).
  if (hasKnowledgeFiles(knowledgeArticleFiles(article))) return t('knowledge:typeFile');
  return t(`knowledge:type${camelLabel(article.content_type)}`);
}
