import { KnowledgeArticlesTable } from '@/components/content/knowledge-articles-table';
import { supabase } from '@/lib/supabase';
import { createFileRoute } from '@tanstack/react-router';
import { fetchKnowledgeArticles, knowledgeSearchSchema } from '@ramassa/shared/knowledge';

/** Històries, in Comunitat (RAPP-999): the stories players send. */
export const Route = createFileRoute('/_staff/content/stories/')({
  ssr: false,
  validateSearch: knowledgeSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => fetchKnowledgeArticles(supabase, deps, { scope: 'stories' }),
  component: StoriesPage,
});

function StoriesPage() {
  return (
    <KnowledgeArticlesTable
      scope="stories"
      page={Route.useLoaderData()}
      search={Route.useSearch()}
    />
  );
}
