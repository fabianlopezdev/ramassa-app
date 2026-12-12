import { AnnouncementEditor } from '@/components/content/announcement-editor';
import { PreviewAsPlayer } from '@/components/content/preview-as-player';
import { SeenBy } from '@/components/content/seen-by';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  fetchAnnouncement,
  getAnnouncementLifecycle,
  isContentVisible,
} from '@ramassa/shared/announcements';
import { fetchSeenBy } from '@ramassa/shared/seen-by';

export const Route = createFileRoute('/_staff/content/announcements/$announcementId')({
  ssr: false,
  loader: async ({ params }) => {
    const announcement = await fetchAnnouncement(supabase, params.announcementId);
    // Who has opened it (RAPP-1048) is asked once players have it: a draft or
    // a scheduled avís has reached nobody yet. A failure leaves the page as it was.
    const lifecycle = getAnnouncementLifecycle({
      status: announcement.status,
      publishedAt: announcement.published_at,
      expiresAt: announcement.expires_at,
    });
    const seenBy =
      lifecycle === 'published' || lifecycle === 'expired'
        ? await fetchSeenBy(supabase, 'announcement', announcement.id).catch(() => null)
        : null;
    return { announcement, seenBy };
  },
  component: EditAnnouncementPage,
});

function EditAnnouncementPage() {
  const { announcement, seenBy } = Route.useLoaderData();
  const { t } = useTranslation('announcements');
  const navigate = useNavigate();
  const router = useRouter();
  return (
    <section>
      <div className="mx-4 mt-4 flex flex-wrap sm:mx-6 sm:mt-6 items-center justify-between gap-2">
        <Button asChild variant="link">
          <Link to="/content/announcements">{t('backToList')}</Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {seenBy === null ? null : (
            <SeenBy kind="announcement" seenBy={seenBy} publishedAt={announcement.published_at} />
          )}
          <PreviewAsPlayer
            target={`/announcement/${announcement.id}`}
            isVisibleToPlayers={isContentVisible({
              status: announcement.status,
              publishedAt: announcement.published_at,
              expiresAt: announcement.expires_at,
            })}
          />
        </div>
      </div>
      <AnnouncementEditor
        announcement={announcement}
        onSaved={async () => {
          await router.invalidate({ sync: true });
          await navigate({ to: '/content/announcements' });
        }}
      />
    </section>
  );
}
