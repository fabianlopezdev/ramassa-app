import { AttendanceOccurrenceReport } from '@/components/attendance/attendance-report';
import { supabase } from '@/lib/supabase';
import { createFileRoute } from '@tanstack/react-router';
import { fetchAttendanceSheet } from '@ramassa/shared/attendance';

export const Route = createFileRoute('/_staff/attendance/$occurrenceId')({
  ssr: false,
  loader: ({ params, abortController }) =>
    fetchAttendanceSheet(supabase, params.occurrenceId, abortController.signal),
  component: AttendanceSessionPage,
});

function AttendanceSessionPage() {
  return <AttendanceOccurrenceReport sheet={Route.useLoaderData()} />;
}
