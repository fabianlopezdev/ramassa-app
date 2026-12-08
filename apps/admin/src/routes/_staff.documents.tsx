/**
 * Organització › Documents interns (RAPP-64): the club's internal files. A
 * tab of Configuració until RAPP-1004; `/settings?tab=documents` still
 * forwards here, with its search.
 *
 * settings.documents opens it; the database checks the permission again on
 * every read and upload. `ssr: false` for the reason every staff screen gives
 * (the session lives in localStorage, ADR-005).
 */

import { RequireAuth } from '@/components/auth/require-auth';
import { InternalDocumentsPanel } from '@/components/documents/internal-documents-panel';
import { PhotoHandoffButton } from '@/components/settings/photo-handoff-dialog';
import { INTERNAL_DOCUMENTS_PERMISSIONS } from '@/lib/nav-items';
import { supabase } from '@/lib/supabase';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { z } from 'zod';
import { useAuth } from '@ramassa/shared/auth';
import {
  registerInternalDocument,
  searchInternalDocuments,
} from '@ramassa/shared/organization-settings';

export const Route = createFileRoute('/_staff/documents')({
  ssr: false,
  validateSearch: z.object({ q: z.string().max(120).optional().catch(undefined) }),
  loaderDeps: ({ search }) => ({ documentQuery: search.q ?? '' }),
  loader: async ({ deps }) => ({
    documents: await searchInternalDocuments(supabase, deps.documentQuery),
    documentQuery: deps.documentQuery,
  }),
  component: InternalDocumentsPage,
});

function InternalDocumentsPage() {
  return (
    <RequireAuth allow={['staff', 'admin']} anyPermission={INTERNAL_DOCUMENTS_PERMISSIONS}>
      <InternalDocumentsScreen />
    </RequireAuth>
  );
}

function InternalDocumentsScreen() {
  const data = Route.useLoaderData();
  const navigate = Route.useNavigate();
  const router = useRouter();
  const { session } = useAuth();

  async function refresh() {
    await router.invalidate({ sync: true });
  }

  return (
    <InternalDocumentsPanel
      documents={data.documents}
      documentQuery={data.documentQuery}
      accessToken={session?.access_token}
      photoHandoff={<PhotoHandoffButton onDone={refresh} />}
      onRegisterDocument={async (input) => {
        await registerInternalDocument(supabase, input);
        await refresh();
      }}
      onSearchDocuments={async (query) => {
        const trimmed = query.trim();
        await navigate({ search: { q: trimmed.length === 0 ? undefined : trimmed } });
      }}
    />
  );
}
