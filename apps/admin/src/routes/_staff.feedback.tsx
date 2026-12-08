import { StaffFeedbackInbox } from '@/components/feedback/staff-feedback-inbox';
import { withMediaPlaceholders } from '@/lib/media-placeholders';
import { supabase } from '@/lib/supabase';
import { useLiveRoute } from '@/lib/use-live-route';
import { createFileRoute } from '@tanstack/react-router';
import {
  fetchFeedbackMonthlyCounts,
  fetchStaffFeedbackSubmissions,
} from '@ramassa/shared/feedback';

export const Route = createFileRoute('/_staff/feedback')({
  ssr: false,
  loader: async ({ abortController }) => {
    const [submissions, monthlyCounts] = await Promise.all([
      fetchStaffFeedbackSubmissions(supabase, {}, abortController.signal),
      fetchFeedbackMonthlyCounts(supabase, abortController.signal),
    ]);
    return withMediaPlaceholders({ submissions, monthlyCounts });
  },
  component: StaffFeedbackPage,
});

function StaffFeedbackPage() {
  useLiveRoute(Route.id);
  const { submissions, monthlyCounts } = Route.useLoaderData();
  return <StaffFeedbackInbox submissions={submissions} monthlyCounts={monthlyCounts} />;
}
