import { KnowledgeEditor } from '@/components/content/knowledge-editor';
import { Button } from '@/components/ui/button';
import { KNOWLEDGE_SCOPE_BACK, KNOWLEDGE_SCOPE_PATHS } from '@/lib/knowledge-scope';
import { supabase } from '@/lib/supabase';
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { fetchKnowledgeCategories } from '@ramassa/shared/knowledge';

export const Route = createFileRoute('/_staff/content/knowledge/new')({
  ssr: false,
  // The list it was started from (RAPP-999): a document starts in the base documents.
  validateSearch: z.object({
    scope: z.enum(['guides', 'documents']).optional().catch(undefined),
  }),
  loader: () => fetchKnowledgeCategories(supabase),
  component: NewKnowledgePage,
});

function NewKnowledgePage() {
  const { t } = useTranslation('knowledge');
  const navigate = useNavigate();
  const router = useRouter();
  const categories = Route.useLoaderData();
  const scope = Route.useSearch().scope ?? 'guides';
  const listPath = KNOWLEDGE_SCOPE_PATHS[scope];
  const defaultCategory =
    scope === 'documents'
      ? categories.find((category) => category.is_base_documents)
      : (categories.find((category) => !category.is_base_documents) ?? categories[0]);
  return (
    <section>
      <Button asChild variant="link" className="mx-4 mt-4 sm:mx-6 sm:mt-6">
        <Link to={listPath}>{t(KNOWLEDGE_SCOPE_BACK[scope])}</Link>
      </Button>
      <KnowledgeEditor
        categories={categories}
        defaultCategoryId={defaultCategory?.id}
        onSaved={async () => {
          await router.invalidate({ sync: true });
          await navigate({ to: listPath });
        }}
      />
    </section>
  );
}
