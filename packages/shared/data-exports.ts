import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AppError, databaseErrorCode } from './errors';
import { resolveLocalizedText } from './i18n/localized-content';
import type { LanguageCode } from './schemas/language';
import type { Database } from './types/database';

// `participants`: one row per player, one column per field (RAPP-662).
// `custom_answers`: every answer to every field (RAPP-307, RAPP-662), one row per answer.
// `consents`: every consent decision with the words she was shown (RAPP-614).
export const DATA_EXPORT_DATASETS = [
  'participants',
  'custom_answers',
  'consents',
  'attendance',
  'events',
] as const;
// One session's attendance list (RAPP-1033): asked from its attendance page,
// never chosen on the Exportacions page, so it is not in the list above.
export const ATTENDANCE_LIST_DATASET = 'attendance_list';
const DATA_EXPORT_RESPONSE_DATASETS = [...DATA_EXPORT_DATASETS, ATTENDANCE_LIST_DATASET] as const;
export const DATA_EXPORT_SCOPES = ['default', 'full'] as const;
export const DATA_EXPORT_FORMATS = ['csv', 'xlsx'] as const;

const exportCellSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const dataExportResponseSchema = z
  .object({
    version: z.literal(1),
    export_id: z.uuid(),
    dataset: z.enum(DATA_EXPORT_RESPONSE_DATASETS),
    scope: z.enum(DATA_EXPORT_SCOPES),
    format: z.enum(DATA_EXPORT_FORMATS),
    generated_at: z.iso.datetime({ offset: true }),
    columns: z.array(z.string().min(1)).min(1),
    rows: z.array(z.record(z.string(), exportCellSchema)),
  })
  // Which fields a scope holds is the database's call, by each field's level
  // (RAPP-662, D9): the default scope never holds a Sensitive field.
  .superRefine((exportData, context) => {
    for (const [rowIndex, row] of exportData.rows.entries()) {
      const unexpected = Object.keys(row).find((key) => !exportData.columns.includes(key));
      if (unexpected !== undefined) {
        context.addIssue({
          code: 'custom',
          path: ['rows', rowIndex, unexpected],
          message: 'Export row contains an undeclared column',
        });
      }
    }
  });

export type DataExport = z.infer<typeof dataExportResponseSchema>;

export const dataExportRequestSchema = z
  .object({
    dataset: z.enum(DATA_EXPORT_DATASETS),
    scope: z.enum(DATA_EXPORT_SCOPES),
    format: z.enum(DATA_EXPORT_FORMATS),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    reason: z.string().trim().max(500).optional(),
    confirmed: z.boolean().default(false),
  })
  .superRefine((request, context) => {
    if (
      request.startDate !== undefined &&
      request.endDate !== undefined &&
      request.startDate > request.endDate
    ) {
      context.addIssue({ code: 'custom', path: ['endDate'], message: 'Invalid export period' });
    }
    if (request.scope === 'full' && request.confirmed !== true) {
      context.addIssue({
        code: 'custom',
        path: ['confirmed'],
        message: 'Confirmation is required',
      });
    }
    if (request.scope === 'full' && (request.reason?.trim().length ?? 0) < 10) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required' });
    }
  });

export type DataExportRequest = z.input<typeof dataExportRequestSchema>;

function spreadsheetSafe(value: string): string {
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

function csvCell(value: unknown): string {
  const text = spreadsheetSafe(value === null || value === undefined ? '' : String(value));
  return `"${text.replaceAll('"', '""')}"`;
}

export function buildExportCsv(exportData: DataExport): string {
  const rows = [
    exportData.columns,
    ...exportData.rows.map((row) => exportData.columns.map((column) => row[column] ?? '')),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

type Client = SupabaseClient<Database>;
type RpcClient = Pick<Client, 'rpc'>;
type UntypedRpc = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ data: unknown; error: { message: string } | null }>;

export async function createDataExport(
  client: RpcClient,
  input: DataExportRequest,
): Promise<DataExport> {
  const request = dataExportRequestSchema.parse(input);
  const rpc = client.rpc.bind(client) as unknown as UntypedRpc;
  const { data, error } = await rpc('create_data_export', {
    p_dataset: request.dataset,
    p_scope: request.scope,
    p_format: request.format,
    p_start_date: request.startDate ?? null,
    p_end_date: request.endDate ?? null,
    p_reason: request.reason ?? null,
    p_confirmed: request.confirmed,
  });
  if (error !== null)
    throw new AppError(databaseErrorCode(error.message), { message: error.message });
  return dataExportResponseSchema.parse(data);
}

// A session's attendance list (RAPP-1033) ------------------------------------------------------

const localizedLabelSchema = z.record(z.string(), z.string());

/** One field of Dades de les jugadores a list can hold as a column. */
export interface AttendanceListField {
  readonly id: string;
  readonly label: Readonly<Record<string, string>>;
  readonly privacy: 'normal' | 'personal' | 'sensitive';
  readonly readPermission: string | null;
}

const attendanceListFieldRowSchema = z.object({
  id: z.uuid(),
  label: localizedLabelSchema,
  privacy: z.enum(['normal', 'personal', 'sensitive']),
  read_permission: z.string().nullable(),
  sort_order: z.number(),
  system_key: z.string().nullable(),
  section: z.object({ sort_order: z.number() }).nullable(),
});

/**
 * The fields of Dades de les jugadores in the order the team reads them,
 * without her names, which every list holds anyway.
 */
export async function fetchAttendanceListFields(
  client: Pick<Client, 'from'>,
  signal?: AbortSignal,
): Promise<readonly AttendanceListField[]> {
  let query = client
    .from('profile_fields')
    .select(
      'id, label, privacy, read_permission, sort_order, system_key, section:profile_sections(sort_order)',
    )
    .neq('kind', 'survey')
    .eq('is_archived', false)
    .not('section_id', 'is', null);
  if (signal !== undefined) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error !== null) throw new AppError('DB-1', { message: error.message });
  return z
    .array(attendanceListFieldRowSchema)
    .parse(data ?? [])
    .filter((row) => row.system_key !== 'first_name' && row.system_key !== 'last_name')
    .sort(
      (left, right) =>
        (left.section?.sort_order ?? 0) - (right.section?.sort_order ?? 0) ||
        left.sort_order - right.sort_order,
    )
    .map((row) => ({
      id: row.id,
      label: row.label,
      privacy: row.privacy,
      readPermission: row.read_permission,
    }));
}

/**
 * The fields a staff member may put in a list, by what the database lets her
 * export: Normal and Personal fields with the participants export, Sensitive
 * ones with the full participants export, and a field with a permission
 * of its own (health) only with that permission.
 */
export function attendanceListFieldsFor(
  fields: readonly AttendanceListField[],
  permissions: ReadonlySet<string>,
): readonly AttendanceListField[] {
  const mayExportSensitive =
    permissions.has('export.participants_sensitive') &&
    permissions.has('participants.view_sensitive');
  return fields.filter((field) => {
    if (field.readPermission !== null && !permissions.has(field.readPermission)) return false;
    return field.privacy === 'sensitive'
      ? mayExportSensitive
      : permissions.has('export.participants');
  });
}

/** A list with a Sensitive field is a full export, with its reason and confirmation. */
export function attendanceListScope(
  fields: readonly Pick<AttendanceListField, 'id' | 'privacy'>[],
  chosenIds: readonly string[],
): (typeof DATA_EXPORT_SCOPES)[number] {
  return fields.some((field) => field.privacy === 'sensitive' && chosenIds.includes(field.id))
    ? 'full'
    : 'default';
}

export const attendanceListRequestSchema = z
  .object({
    occurrenceId: z.uuid(),
    fieldIds: z.array(z.uuid()).max(100),
    presentOnly: z.boolean(),
    scope: z.enum(DATA_EXPORT_SCOPES),
    format: z.enum(DATA_EXPORT_FORMATS),
    reason: z.string().trim().max(500).optional(),
    confirmed: z.boolean().default(false),
  })
  .superRefine((request, context) => {
    if (request.scope === 'full' && request.confirmed !== true) {
      context.addIssue({
        code: 'custom',
        path: ['confirmed'],
        message: 'Confirmation is required',
      });
    }
    if (request.scope === 'full' && (request.reason?.trim().length ?? 0) < 10) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'A reason is required' });
    }
  });

export type AttendanceListRequest = z.input<typeof attendanceListRequestSchema>;

/**
 * A session's list through the audited export function: the database asks for
 * the authenticator code and the permission, and writes the audit line.
 */
export async function createAttendanceListExport(
  client: RpcClient,
  input: AttendanceListRequest,
): Promise<DataExport> {
  const request = attendanceListRequestSchema.parse(input);
  const rpc = client.rpc.bind(client) as unknown as UntypedRpc;
  const { data, error } = await rpc('create_data_export', {
    p_dataset: ATTENDANCE_LIST_DATASET,
    p_scope: request.scope,
    p_format: request.format,
    p_start_date: null,
    p_end_date: null,
    p_reason: request.reason ?? null,
    p_confirmed: request.confirmed,
    p_occurrence_id: request.occurrenceId,
    p_field_ids: request.fieldIds,
    p_present_only: request.presentOnly,
  });
  if (error !== null)
    throw new AppError(databaseErrorCode(error.message), { message: error.message });
  return dataExportResponseSchema.parse(data);
}

/**
 * The list as people read it: each column under its name in the reader's
 * language and each mark as a word. Two columns with one name keep both.
 */
export function labelAttendanceList(
  exportData: DataExport,
  labels: {
    readonly column: (column: string) => string;
    readonly cell: (column: string, value: string | number | boolean | null) => string | null;
  },
): DataExport {
  const seen = new Map<string, number>();
  const names = exportData.columns.map((column) => {
    const name = labels.column(column);
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${count})`;
  });
  return {
    ...exportData,
    columns: names,
    rows: exportData.rows.map((row) =>
      Object.fromEntries(
        exportData.columns.map((column, index) => [
          names[index]!,
          labels.cell(column, row[column] ?? null),
        ]),
      ),
    ),
  };
}

/** The words a list is labelled with, in the reader's language. */
export interface AttendanceListWords {
  readonly firstName: string;
  readonly lastName: string;
  readonly status: string;
  /** A mark as a word: present, absent, excused. */
  readonly statusValue: (status: string) => string;
}

/** How a session's list reads: its fixed columns by name, its fields by label. */
export function attendanceListLabels(
  fields: readonly Pick<AttendanceListField, 'id' | 'label'>[],
  language: LanguageCode,
  words: AttendanceListWords,
): Parameters<typeof labelAttendanceList>[1] {
  const fieldLabels = new Map(
    fields.map((field) => [
      field.id,
      resolveLocalizedText(field.label, language)?.text ?? field.label.ca ?? field.id,
    ]),
  );
  const fixed: Readonly<Record<string, string>> = {
    first_name: words.firstName,
    last_name: words.lastName,
    status: words.status,
  };
  return {
    column: (column) => fixed[column] ?? fieldLabels.get(column) ?? column,
    cell: (column, value) => {
      if (value === null) return null;
      if (column === 'status') return words.statusValue(String(value));
      return String(value);
    },
  };
}

export const auditLogFiltersSchema = z
  .object({
    actorId: z.uuid().optional(),
    action: z.string().trim().min(1).max(120).optional(),
    targetType: z.string().trim().min(1).max(120).optional(),
    targetId: z.uuid().optional(),
    startDate: z.iso.date().optional(),
    endDate: z.iso.date().optional(),
    cursorCreatedAt: z.iso.datetime({ offset: true }).optional(),
    cursorId: z.uuid().optional(),
    pageSize: z.number().int().min(1).max(100).default(50),
  })
  .superRefine((filters, context) => {
    if (
      filters.startDate !== undefined &&
      filters.endDate !== undefined &&
      filters.startDate > filters.endDate
    ) {
      context.addIssue({ code: 'custom', path: ['endDate'], message: 'Invalid audit period' });
    }
    if ((filters.cursorCreatedAt === undefined) !== (filters.cursorId === undefined)) {
      context.addIssue({ code: 'custom', path: ['cursorId'], message: 'Incomplete cursor' });
    }
  });

export type AuditLogFilters = z.input<typeof auditLogFiltersSchema>;

const auditLogPageSchema = z.object({
  rows: z.array(
    z.object({
      id: z.uuid(),
      actor_id: z.uuid(),
      actor_name: z.string(),
      action: z.string(),
      target_type: z.string(),
      target_id: z.uuid(),
      changes: z.record(z.string(), z.unknown()).nullable(),
      created_at: z.iso.datetime({ offset: true }),
      // Names and labels (RAPP-1003). `nullish` keeps a page from before the
      // migration parsing, so the dashboard may deploy first.
      target_name: z.string().nullish(),
      target_title: z.record(z.string(), z.string()).nullish(),
      target_is_participant: z.boolean().nullish(),
      target_missing: z.boolean().nullish(),
      field_labels: z.record(z.string(), z.record(z.string(), z.string())).nullish(),
    }),
  ),
  has_more: z.boolean(),
  next_cursor_created_at: z.iso.datetime({ offset: true }).nullable(),
  next_cursor_id: z.uuid().nullable(),
});

export type AuditLogPage = z.infer<typeof auditLogPageSchema>;

export async function fetchAuditLogPage(
  client: RpcClient,
  input: AuditLogFilters = {},
): Promise<AuditLogPage> {
  const filters = auditLogFiltersSchema.parse(input);
  const rpc = client.rpc.bind(client) as unknown as UntypedRpc;
  const { data, error } = await rpc('get_audit_log_page', {
    p_actor_id: filters.actorId ?? null,
    p_action: filters.action ?? null,
    p_target_type: filters.targetType ?? null,
    p_target_id: filters.targetId ?? null,
    p_start_date: filters.startDate ?? null,
    p_end_date: filters.endDate ?? null,
    p_cursor_created_at: filters.cursorCreatedAt ?? null,
    p_cursor_id: filters.cursorId ?? null,
    p_page_size: filters.pageSize,
  });
  if (error !== null) throw new AppError('DB-1', { message: error.message });
  return auditLogPageSchema.parse(data);
}

const auditLogActorsSchema = z.array(z.object({ id: z.uuid(), name: z.string() }));

export type AuditLogActor = z.infer<typeof auditLogActorsSchema>[number];

/** The people who appear as actors in the audit log, for the person filter (RAPP-1003). */
export async function fetchAuditLogActors(client: RpcClient): Promise<readonly AuditLogActor[]> {
  const rpc = client.rpc.bind(client) as unknown as UntypedRpc;
  const { data, error } = await rpc('get_audit_log_actors', {});
  if (error !== null) throw new AppError('DB-1', { message: error.message });
  return auditLogActorsSchema.parse(data);
}
