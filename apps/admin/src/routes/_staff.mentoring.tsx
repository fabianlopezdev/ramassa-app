import { StaffMentoringQueue } from '@/components/mentoring/staff-mentoring-queue';
import { supabase } from '@/lib/supabase';
import { keepRowsOnFailedRefresh, useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import { fetchMentoringStaff, fetchStaffMentoringRequests } from '@ramassa/shared/mentoring';

/** A failed timer refresh keeps the rows on screen (RAPP-1013). */
const liveRows = keepRowsOnFailedRefresh();

export const Route = createFileRoute('/_staff/mentoring')({
  ssr: false,
  loader: (args) =>
    liveRows(args, async ({ abortController }) => {
      const [requests, staff] = await Promise.all([
        fetchStaffMentoringRequests(supabase, abortController.signal),
        // Who takes mentoring; a mentor reads only herself (RAPP-1045).
        fetchMentoringStaff(supabase, abortController.signal),
      ]);
      return { requests, staff };
    }),
  component: StaffMentoringPage,
});

function StaffMentoringPage() {
  useLiveRoute(Route.id);
  const { requests, staff } = Route.useLoaderData();
  return <StaffMentoringQueue requests={requests} staff={staff} />;
}
