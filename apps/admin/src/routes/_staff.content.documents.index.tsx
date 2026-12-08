import { KnowledgeArticlesTable } from '@/components/content/knowledge-articles-table';
import { supabase } from '@/lib/supabase';
import { createFileRoute } from '@tanstack/react-router';
import { fetchKnowledgeArticles, knowledgeSearchSchema } from '@ramassa/shared/knowledge';

/** Documents, in Ajuda (RAPP-972, RAPP-999): the club's base documents. */
export const Route = createFileRoute('/_staff/content/documents/')({
  ssr: false,
  validateSearch: knowledgeSearchSchema,
  loaderDeps: ({ search }) => search,
  loader: ({ deps }) => fetchKnowledgeArticles(supabase, deps, { scope: 'documents' }),
  component: DocumentsPage,
});

function DocumentsPage() {
  return (
    <KnowledgeArticlesTable
      scope="documents"
      page={Route.useLoaderData()}
      search={Route.useSearch()}
    />
  );
}
