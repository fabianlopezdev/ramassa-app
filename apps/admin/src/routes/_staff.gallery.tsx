import { GalleryModeration } from '@/components/gallery/gallery-moderation';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import { fetchMediaItems } from '@ramassa/shared/media';

export const Route = createFileRoute('/_staff/gallery')({
  ssr: false,
  loader: async ({ abortController }) =>
    withMediaPlaceholders({
      items: await fetchMediaItems(supabase, { signal: abortController.signal }),
    }),
  component: StaffGalleryPage,
});

function StaffGalleryPage() {
  useLiveRoute(Route.id);
  const { items } = Route.useLoaderData();
  return <GalleryModeration items={items} />;
}
