import { RequireAuth } from '@/components/auth/require-auth';
import { ORGANIZATION_BRANDING_CHANGED_EVENT } from '@/components/branding/organization-branding-provider';
import { OrganizationSettingsPanel } from '@/components/settings/organization-settings-panel';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { MOVED_SETTINGS_TABS } from '@/lib/moved-settings-tabs';
import { SETTINGS_PERMISSIONS } from '@/lib/nav-items';
import { supabase } from '@/lib/supabase';
import { createFileRoute, useRouter } from '@tanstack/react-router';
import { z } from 'zod';
import { useAuth } from '@ramassa/shared/auth';
import {
  fetchOrganizationSettings,
  saveOrganizationSettings,
} from '@ramassa/shared/organization-settings';

export const Route = createFileRoute('/_staff/settings')({
  ssr: false,
  // The tabs that became pages (Fitxa, the old Questions tab, referral form,
  // team, entities, the authorization since RAPP-694, the internal documents
  // since RAPP-1004) stay valid here, with the entity and the document search,
  // so the staff layout can forward their old links before this page loads
  // (RAPP-654, RAPP-656).
  validateSearch: z.object({
    q: z.string().max(120).optional().catch(undefined),
    tab: z.enum(MOVED_SETTINGS_TABS).optional().catch(undefined),
    entity: z.uuid().optional().catch(undefined),
  }),
  // The panel reads her permissions from the session for its field rules
  // (RAPP-231); the database refuses a change without them.
  // The identity document note is edited on its Onboarding screen only (RAPP-714).
  loader: async () =>
    withMediaPlaceholders({ organization: await fetchOrganizationSettings(supabase) }),
  component: SettingsPage,
});

function SettingsPage() {
  return (
    <RequireAuth allow={['staff', 'admin']} anyPermission={SETTINGS_PERMISSIONS}>
      <OrganizationSettingsScreen />
    </RequireAuth>
  );
}

function OrganizationSettingsScreen() {
  const data = Route.useLoaderData();
  const router = useRouter();
  const { session, permissions } = useAuth();

  async function refresh() {
    await router.invalidate({ sync: true });
  }

  return (
    <OrganizationSettingsPanel
      organization={data.organization}
      permissions={permissions}
      accessToken={session?.access_token}
      onSaveOrganization={async (input) => {
        await saveOrganizationSettings(supabase, input);
        window.dispatchEvent(new Event(ORGANIZATION_BRANDING_CHANGED_EVENT));
        await refresh();
      }}
    />
  );
}
