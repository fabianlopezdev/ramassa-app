import { EventEditor } from '@/components/content/event-editor';
import { PreviewAsPlayer } from '@/components/content/preview-as-player';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';
import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { isContentVisible } from '@ramassa/shared/announcements';
import { useAuth } from '@ramassa/shared/auth';
import { fetchEvent, fetchEventCategories } from '@ramassa/shared/events';

export const Route = createFileRoute('/_staff/content/events/$eventId')({
  ssr: false,
  loader: async ({ params }) => {
    const [event, categories] = await Promise.all([
      fetchEvent(supabase, params.eventId),
      fetchEventCategories(supabase),
    ]);
    return { event, categories };
  },
  component: EditEventPage,
});

function EditEventPage() {
  const { event, categories } = Route.useLoaderData();
  const { t } = useTranslation('events');
  const navigate = useNavigate();
  const router = useRouter();
  const { permissions } = useAuth();
  const canOpenAttendance =
    permissions.has('attendance.mark') || permissions.has('attendance.reports');
  return (
    <section>
      <div className="mx-4 mt-4 flex flex-wrap sm:mx-6 sm:mt-6 items-center justify-between gap-2">
        <Button asChild variant="link">
          <Link to="/content/events">{t('backToList')}</Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {/* The attendance of its sessions, past ones included (RAPP-1033). */}
          {canOpenAttendance ? (
            <Button asChild variant="outline">
              <Link
                to="/attendance"
                search={{ q: '', status: 'all', event: event.id }}
                data-testid="event-attendance-link"
              >
                {t('nav:staff.attendance')}
              </Link>
            </Button>
          ) : null}
          <PreviewAsPlayer
            target={`/event/${event.id}`}
            isVisibleToPlayers={isContentVisible({
              status: event.status,
              publishedAt: event.published_at,
              expiresAt: event.expires_at,
            })}
          />
        </div>
      </div>
      <EventEditor
        event={event}
        categories={categories}
        onSaved={async () => {
          await router.invalidate({ sync: true });
          await navigate({ to: '/content/events' });
        }}
      />
    </section>
  );
}
