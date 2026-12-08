import { KnowledgeArticlesTable } from '@/components/content/knowledge-articles-table';
import { supabase } from '@/lib/supabase';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { fetchKnowledgeArticles, knowledgeSearchSchema } from '@ramassa/shared/knowledge';

/** Guies, in Ajuda (RAPP-999): every guide but the base documents. */
export const Route = createFileRoute('/_staff/content/knowledge/')({
  ssr: false,
  validateSearch: knowledgeSearchSchema,
  // The stories had a filter here; they have their own page now (RAPP-999).
  beforeLoad: ({ search }) => {
    if (search.kind === 'stories') {
      throw redirect({
        to: '/content/stories',
        search: { kind: 'all', storyStatus: search.storyStatus, page: search.page },
        replace: true,
      });
    }
  },
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => fetchKnowledgeArticles(supabase, deps, { scope: 'guides' }),
  component: GuidesPage,
});

function GuidesPage() {
  return (
    <KnowledgeArticlesTable
      scope="guides"
      page={Route.useLoaderData()}
      search={Route.useSearch()}
    />
  );
}
