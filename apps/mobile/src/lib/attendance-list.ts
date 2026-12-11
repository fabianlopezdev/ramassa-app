/**
 * A session's attendance list on the phone (RAPP-1033), as the dashboard's
 * print and download: the staff member chooses the columns and which players,
 * the database asks for the authenticator code and the export permissions,
 * and writes the audit line. The list becomes a CSV for the share sheet, and
 * the file is deleted from the phone afterwards. Kept in memory: a list can
 * hold sensitive answers.
 */
import { useStepUp } from '@/components/auth/step-up';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useAuth } from '@ramassa/shared/auth';
import {
  buildExportCsv,
  createAttendanceListExport,
  fetchAttendanceListFields,
  labelAttendanceList,
  type AttendanceListRequest,
} from '@ramassa/shared/data-exports';
import { shareFile } from './share-file';
import { supabase } from './supabase';

const SIGNED_OUT = 'signed-out';

export function useAttendanceListFields(enabled: boolean) {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['team', user?.id ?? SIGNED_OUT, 'attendance-list-fields'],
    queryFn: ({ signal }) => fetchAttendanceListFields(supabase, signal),
    enabled: user !== null && enabled,
  });
}

export function useAttendanceListShare(dialogTitle: string) {
  const withStepUp = useStepUp();
  return useMutation({
    mutationFn: async ({
      request,
      labels,
      fileName,
    }: {
      readonly request: Omit<AttendanceListRequest, 'format'>;
      readonly labels: Parameters<typeof labelAttendanceList>[1];
      readonly fileName: string;
    }) => {
      const list = await withStepUp(() =>
        createAttendanceListExport(supabase, { ...request, format: 'csv' }),
      );
      await shareFile({
        name: `${fileName}.csv`,
        content: buildExportCsv(labelAttendanceList(list, labels)),
        mimeType: 'text/csv',
        uti: 'public.comma-separated-values-text',
        dialogTitle,
      });
      return list.rows.length;
    },
  });
}
