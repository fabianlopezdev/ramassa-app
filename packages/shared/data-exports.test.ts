import { describe, expect, test } from 'bun:test';
import {
  attendanceListFieldsFor,
  attendanceListLabels,
  attendanceListScope,
  buildExportCsv,
  createAttendanceListExport,
  createDataExport,
  dataExportResponseSchema,
  fetchAuditLogActors,
  fetchAuditLogPage,
  labelAttendanceList,
  type AttendanceListField,
} from './data-exports';

const PARTICIPANT_EXPORT = {
  version: 1,
  export_id: '63000000-0000-4000-8100-000000000099',
  dataset: 'participants',
  scope: 'default',
  format: 'csv',
  generated_at: '2026-08-22T12:00:00Z',
  columns: ['first_name', 'last_name', 'city'],
  rows: [{ first_name: 'أمينة', last_name: 'Torelló', city: '=Granollers' }],
} as const;

describe('data export contract', () => {
  test('parses a typed export and rejects a row with a column it does not declare', () => {
    expect(dataExportResponseSchema.parse(PARTICIPANT_EXPORT).rows[0]?.first_name).toBe('أمينة');
    expect(() =>
      dataExportResponseSchema.parse({
        ...PARTICIPANT_EXPORT,
        rows: [{ ...PARTICIPANT_EXPORT.rows[0], document_number: 'X1234567L' }],
      }),
    ).toThrow();
  });

  test('builds UTF-8 BOM CSV with Arabic, Catalan accents, and spreadsheet-formula neutralization', () => {
    const csv = buildExportCsv(dataExportResponseSchema.parse(PARTICIPANT_EXPORT));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('أمينة');
    expect(csv).toContain('Torelló');
    expect(csv).toContain("'=Granollers");
    expect(new TextDecoder().decode(new TextEncoder().encode(csv))).toBe(
      csv.replace(/^\uFEFF/, ''),
    );
  });

  test('sends confirmation and reason only through the audited export RPC', async () => {
    let call: { name: string; args: unknown } | undefined;
    const rpc = async (name: string, args: unknown) => {
      call = { name, args };
      return { data: { ...PARTICIPANT_EXPORT, scope: 'full', format: 'xlsx' }, error: null };
    };

    await createDataExport({ rpc } as never, {
      dataset: 'participants',
      scope: 'full',
      format: 'xlsx',
      reason: 'Participant access request',
      confirmed: true,
    });

    expect(call).toEqual({
      name: 'create_data_export',
      args: {
        p_dataset: 'participants',
        p_scope: 'full',
        p_format: 'xlsx',
        p_start_date: null,
        p_end_date: null,
        p_reason: 'Participant access request',
        p_confirmed: true,
      },
    });
  });
});

test('audit viewer sends typed filters and cursor pagination to its RPC', async () => {
  let args: unknown;
  const rpc = async (_name: string, next: unknown) => {
    args = next;
    return {
      data: {
        rows: [],
        has_more: false,
        next_cursor_created_at: null,
        next_cursor_id: null,
      },
      error: null,
    };
  };

  await fetchAuditLogPage({ rpc } as never, {
    action: 'data_export.full',
    startDate: '2026-08-01',
    endDate: '2026-08-31',
  });

  expect(args).toEqual({
    p_actor_id: null,
    p_action: 'data_export.full',
    p_target_type: null,
    p_target_id: null,
    p_start_date: '2026-08-01',
    p_end_date: '2026-08-31',
    p_cursor_created_at: null,
    p_cursor_id: null,
    p_page_size: 50,
  });
});

const AUDIT_ROW = {
  id: '10030000-0000-4000-8200-000000000001',
  actor_id: '10030000-0000-4000-8100-000000000001',
  actor_name: 'Núria Auditora',
  action: 'profile.view_sensitive',
  target_type: 'profile',
  target_id: '10030000-0000-4000-8100-000000000003',
  changes: null,
  created_at: '2026-12-08T22:59:21+00:00',
} as const;

function pageRpc(rows: readonly unknown[]) {
  return async () => ({
    data: { rows, has_more: false, next_cursor_created_at: null, next_cursor_id: null },
    error: null,
  });
}

describe('audit log names (RAPP-1003)', () => {
  test('a page from before the migration still parses', async () => {
    const page = await fetchAuditLogPage({ rpc: pageRpc([AUDIT_ROW]) } as never);
    expect(page.rows[0]?.target_name).toBeUndefined();
    expect(page.rows[0]?.field_labels).toBeUndefined();
  });

  test('a page with names, titles and field labels parses', async () => {
    const row = {
      ...AUDIT_ROW,
      target_name: 'Amina Torelló',
      target_title: null,
      target_is_participant: true,
      target_missing: false,
      field_labels: { '10030000-0000-4000-8300-000000000001': { ca: 'Ciutat', es: 'Ciudad' } },
    };
    const page = await fetchAuditLogPage({ rpc: pageRpc([row]) } as never);
    expect(page.rows[0]).toMatchObject({
      target_name: 'Amina Torelló',
      target_is_participant: true,
      target_missing: false,
      field_labels: { '10030000-0000-4000-8300-000000000001': { ca: 'Ciutat' } },
    });
  });

  test('the actor list maps the rows of its RPC', async () => {
    let called = '';
    const rpc = async (name: string) => {
      called = name;
      return {
        data: [
          { id: '10030000-0000-4000-8100-000000000001', name: 'Núria Auditora' },
          { id: '10030000-0000-4000-8100-000000000004', name: '' },
        ],
        error: null,
      };
    };
    const actors = await fetchAuditLogActors({ rpc } as never);
    expect(called).toBe('get_audit_log_actors');
    expect(actors).toEqual([
      { id: '10030000-0000-4000-8100-000000000001', name: 'Núria Auditora' },
      { id: '10030000-0000-4000-8100-000000000004', name: '' },
    ]);
  });

  test('an actor list error becomes an app error', async () => {
    const rpc = async () => ({
      data: null,
      error: { message: 'audit viewer requires admin access' },
    });
    await expect(fetchAuditLogActors({ rpc } as never)).rejects.toMatchObject({ code: 'DB-1' });
  });
});

describe('a session attendance list (RAPP-1033)', () => {
  const OCCURRENCE = '10330000-0000-4000-8000-000000000001';
  const BIRTH = '10330000-0000-4000-8000-000000000002';
  const DOCUMENT = '10330000-0000-4000-8000-000000000003';
  const HEALTH = '10330000-0000-4000-8000-000000000004';
  const FIELDS: readonly AttendanceListField[] = [
    {
      id: BIRTH,
      label: { ca: 'Data de naixement', en: 'Date of birth' },
      privacy: 'personal',
      readPermission: null,
    },
    {
      id: DOCUMENT,
      label: { ca: 'Número de document' },
      privacy: 'sensitive',
      readPermission: null,
    },
    {
      id: HEALTH,
      label: { ca: 'Salut' },
      privacy: 'sensitive',
      readPermission: 'participants.view_health',
    },
  ];
  const LIST = {
    version: 1,
    export_id: '10330000-0000-4000-8000-000000000099',
    dataset: 'attendance_list',
    scope: 'full',
    format: 'csv',
    generated_at: '2026-12-12T10:00:00Z',
    columns: ['first_name', 'last_name', 'status', BIRTH, DOCUMENT],
    rows: [
      {
        first_name: 'Amina',
        last_name: 'Torelló',
        status: 'present',
        [BIRTH]: '1996-03-01',
        [DOCUMENT]: 'Y1234567Z',
      },
      { first_name: 'Sara', last_name: 'Vidal', status: null },
    ],
  } as const;

  test('offers each field by the export permissions, and health only with its own', () => {
    const ids = (codes: string[]) =>
      attendanceListFieldsFor(FIELDS, new Set(codes)).map((field) => field.id);
    expect(ids(['export.attendance'])).toEqual([]);
    expect(ids(['export.participants'])).toEqual([BIRTH]);
    expect(
      ids(['export.participants', 'export.participants_sensitive', 'participants.view_sensitive']),
    ).toEqual([BIRTH, DOCUMENT]);
    expect(
      ids([
        'export.participants_sensitive',
        'participants.view_sensitive',
        'participants.view_health',
      ]),
    ).toEqual([DOCUMENT, HEALTH]);
  });

  test('a list with a Sensitive field is a full export', () => {
    expect(attendanceListScope(FIELDS, [BIRTH])).toBe('default');
    expect(attendanceListScope(FIELDS, [BIRTH, DOCUMENT])).toBe('full');
  });

  test('goes through the one audited export function with its session and fields', async () => {
    let call: { name: string; args: unknown } | undefined;
    const rpc = async (name: string, args: unknown) => {
      call = { name, args };
      return { data: LIST, error: null };
    };
    const list = await createAttendanceListExport({ rpc } as never, {
      occurrenceId: OCCURRENCE,
      fieldIds: [BIRTH, DOCUMENT],
      presentOnly: true,
      scope: 'full',
      format: 'csv',
      reason: 'List asked by the venue',
      confirmed: true,
    });
    expect(list.dataset).toBe('attendance_list');
    expect(call).toEqual({
      name: 'create_data_export',
      args: {
        p_dataset: 'attendance_list',
        p_scope: 'full',
        p_format: 'csv',
        p_start_date: null,
        p_end_date: null,
        p_reason: 'List asked by the venue',
        p_confirmed: true,
        p_occurrence_id: OCCURRENCE,
        p_field_ids: [BIRTH, DOCUMENT],
        p_present_only: true,
      },
    });
  });

  test('a full list without its reason never reaches the database', async () => {
    let called = false;
    const rpc = async () => {
      called = true;
      return { data: LIST, error: null };
    };
    await expect(
      createAttendanceListExport({ rpc } as never, {
        occurrenceId: OCCURRENCE,
        fieldIds: [DOCUMENT],
        presentOnly: false,
        scope: 'full',
        format: 'csv',
        confirmed: true,
      }),
    ).rejects.toThrow();
    expect(called).toBe(false);
  });

  test('reads in the reader language: names, marks as words, fields by label', () => {
    const labels = attendanceListLabels(FIELDS, 'en', {
      firstName: 'First name',
      lastName: 'Last name',
      status: 'Status',
      statusValue: (status) => (status === 'present' ? 'Present' : status),
    });
    const labelled = labelAttendanceList(dataExportResponseSchema.parse(LIST), labels);
    expect(labelled.columns).toEqual([
      'First name',
      'Last name',
      'Status',
      'Date of birth',
      'Número de document',
    ]);
    expect(labelled.rows[0]?.Status).toBe('Present');
    expect(labelled.rows[1]?.Status).toBeNull();
    expect(buildExportCsv(labelled)).toContain('"Y1234567Z"');
  });

  test('two columns with one name both stay', () => {
    const labelled = labelAttendanceList(dataExportResponseSchema.parse(LIST), {
      column: () => 'Same',
      cell: (_column, value) => (value === null ? null : String(value)),
    });
    expect(labelled.columns).toEqual(['Same', 'Same (2)', 'Same (3)', 'Same (4)', 'Same (5)']);
  });
});
