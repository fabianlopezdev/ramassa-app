/**
 * A session's attendance list (RAPP-1033): staff choose the columns and the
 * players, and the list goes through the audited export function after the
 * authenticator code. A Sensitive field asks for the reason first.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import * as dataExports from '@ramassa/shared/data-exports';

const OCCURRENCE = '10330000-0000-4000-8000-000000000001';
const BIRTH = '10330000-0000-4000-8000-000000000002';
const DOCUMENT = '10330000-0000-4000-8000-000000000003';
let permissions = new Set<string>();

const fetchAttendanceListFields = mock(
  async (): Promise<readonly dataExports.AttendanceListField[]> => [
    {
      id: BIRTH,
      label: { ca: 'Data de naixement', en: 'Date of birth' },
      privacy: 'personal',
      readPermission: null,
    },
    {
      id: DOCUMENT,
      label: { ca: 'Número de document', en: 'Document number' },
      privacy: 'sensitive',
      readPermission: null,
    },
  ],
);
const createAttendanceListExport = mock(
  async (
    _client: unknown,
    input: dataExports.AttendanceListRequest,
  ): Promise<dataExports.DataExport> => ({
    version: 1,
    export_id: '10330000-0000-4000-8000-000000000099',
    dataset: 'attendance_list',
    scope: input.scope,
    format: input.format,
    generated_at: '2026-12-12T10:00:00Z',
    columns: ['first_name', 'last_name', 'status', ...input.fieldIds],
    rows: [{ first_name: 'Amina', last_name: 'Torelló', status: 'present' }],
  }),
);
const downloadExportCsv = mock((...args: [dataExports.DataExport, string]) => void args);
const stepUp = mock(async (run: () => Promise<unknown>) => run());

mock.module('@/lib/supabase', () => ({ supabase: {} }));
mock.module('@ramassa/shared/data-exports', () => ({
  ...dataExports,
  fetchAttendanceListFields,
  createAttendanceListExport,
}));
mock.module('@/lib/data-export-download', () => ({
  downloadExportCsv,
  downloadExportXlsx: async () => undefined,
}));
mock.module('@ramassa/shared/auth', () => ({ useAuth: () => ({ permissions }) }));
mock.module('@/components/auth/step-up', () => ({ useStepUp: () => stepUp }));
const { AttendanceListDialog } = await import('./attendance-list-dialog');

function renderDialog() {
  return render(
    <I18nextProvider i18n={createAdminI18n('en')}>
      <AttendanceListDialog
        occurrenceId={OCCURRENCE}
        title="Training"
        subtitle="12 December 2026"
        fileDate="2026-12-12"
      />
    </I18nextProvider>,
  );
}

test('a list with personal fields downloads after the authenticator code', async () => {
  permissions = new Set(['export.attendance', 'export.participants']);
  const view = renderDialog();
  fireEvent.click(view.getByTestId('attendance-list-open'));
  const dialog = await view.findByTestId('attendance-list-dialog');
  const fields = await within(dialog).findByTestId('attendance-list-fields');
  expect(within(fields).queryByText('Document number')).toBeNull();
  fireEvent.click(within(fields).getByLabelText('Date of birth'));
  fireEvent.click(within(dialog).getByRole('radio', { name: 'Present only' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Download CSV' }));

  await waitFor(() => expect(downloadExportCsv).toHaveBeenCalledTimes(1));
  expect(stepUp).toHaveBeenCalled();
  expect(createAttendanceListExport.mock.calls[0]![1]).toMatchObject({
    occurrenceId: OCCURRENCE,
    fieldIds: [BIRTH],
    presentOnly: true,
    scope: 'default',
    format: 'csv',
  });
  const [list] = downloadExportCsv.mock.calls[0]!;
  expect(list.columns).toEqual(['First name', 'Last name', 'Status', 'Date of birth']);
  expect(list.rows[0]?.Status).toBe('Present');
  view.unmount();
});

test('the document number asks for the reason and confirmation of a full export', async () => {
  permissions = new Set([
    'export.attendance',
    'export.participants',
    'export.participants_sensitive',
    'participants.view_sensitive',
  ]);
  createAttendanceListExport.mockClear();
  const view = renderDialog();
  fireEvent.click(view.getByTestId('attendance-list-open'));
  const dialog = await view.findByTestId('attendance-list-dialog');
  const fields = await within(dialog).findByTestId('attendance-list-fields');
  fireEvent.click(within(fields).getByLabelText('Document number'));
  const download = within(dialog).getByRole('button', { name: 'Download CSV' });
  expect(download.hasAttribute('disabled')).toBe(true);

  fireEvent.change(within(dialog).getByRole('textbox'), {
    target: { value: 'List asked by the venue' },
  });
  fireEvent.click(within(dialog).getByRole('checkbox', { name: /confirm/i }));
  expect(download.hasAttribute('disabled')).toBe(false);
  fireEvent.click(download);

  await waitFor(() => expect(createAttendanceListExport).toHaveBeenCalledTimes(1));
  expect(createAttendanceListExport.mock.calls[0]![1]).toMatchObject({
    fieldIds: [DOCUMENT],
    scope: 'full',
    reason: 'List asked by the venue',
    confirmed: true,
  });
  view.unmount();
});
