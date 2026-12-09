import { StaffFeedbackInbox } from '@/components/feedback/staff-feedback-inbox';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { keepRowsOnFailedRefresh, useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import {
  fetchFeedbackMonthlyCounts,
  fetchStaffFeedbackSubmissions,
} from '@ramassa/shared/feedback';

/** A failed timer refresh keeps the rows on screen (RAPP-1013). */
const liveRows = keepRowsOnFailedRefresh();

export const Route = createFileRoute('/_staff/feedback')({
  ssr: false,
  loader: (args) =>
    liveRows(args, async ({ abortController }) => {
      const [submissions, monthlyCounts] = await Promise.all([
        fetchStaffFeedbackSubmissions(supabase, {}, abortController.signal),
        fetchFeedbackMonthlyCounts(supabase, abortController.signal),
      ]);
      return withMediaPlaceholders({ submissions, monthlyCounts });
    }),
  component: StaffFeedbackPage,
});

function StaffFeedbackPage() {
  useLiveRoute(Route.id);
  const { submissions, monthlyCounts } = Route.useLoaderData();
  return <StaffFeedbackInbox submissions={submissions} monthlyCounts={monthlyCounts} />;
}
