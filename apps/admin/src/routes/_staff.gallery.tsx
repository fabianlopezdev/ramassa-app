import { GalleryModeration } from '@/components/gallery/gallery-moderation';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { keepRowsOnFailedRefresh, useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import { fetchMediaItems } from '@ramassa/shared/media';

/** A failed timer refresh keeps the rows on screen (RAPP-1013). */
const liveRows = keepRowsOnFailedRefresh();

export const Route = createFileRoute('/_staff/gallery')({
  ssr: false,
  loader: (args) =>
    liveRows(args, async ({ abortController }) =>
      withMediaPlaceholders({
        items: await fetchMediaItems(supabase, { signal: abortController.signal }),
      }),
    ),
  component: StaffGalleryPage,
});

function StaffGalleryPage() {
  useLiveRoute(Route.id);
  const { items } = Route.useLoaderData();
  return <GalleryModeration items={items} />;
}
