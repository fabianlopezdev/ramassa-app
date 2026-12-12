import { TZDate } from '@date-fns/tz';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addDays, format } from 'date-fns';
import { z } from 'zod';
import { AppError, databaseErrorCode } from './errors';
import {
  MADRID_TIME_ZONE,
  toUtcInstant,
  type EventCategoryIcon,
  type EventLocalizedText,
} from './events';
import { realtimeTopic } from './lib/realtime-topic';
import { withShownNames } from './participants/shown-names';
import type { Database } from './types/database';

export const ATTENDANCE_STATUSES = ['present', 'absent', 'excused'] as const;
export const ATTENDANCE_OVERVIEW_STATES = ['empty', 'in_progress', 'complete'] as const;

export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export type AttendanceOverviewState = (typeof ATTENDANCE_OVERVIEW_STATES)[number];
type Client = SupabaseClient<Database>;

/**
 * One server-accepted mark. `marked_at` is the writer's intent timestamp and
 * is the sole conflict clock; `updated_at` is operational metadata only.
 */
export interface AttendanceMark {
  readonly id: string;
  readonly occurrence_id: string;
  readonly player_id: string;
  readonly status: AttendanceStatus;
  /**
   * After a Present mark, whether she came on time (RAPP-1032): `true`
   * punctual, `false` not punctual, `null` not said. Absent and excused
   * marks carry none; a mark read before the column existed has none either.
   */
  readonly punctual?: boolean | null;
  readonly marked_by: string | null;
  readonly marked_at: string;
  readonly updated_at: string;
}

export function nextAttendanceStatus(status: AttendanceStatus | null): AttendanceStatus {
  if (status === null || status === 'excused') return 'present';
  return status === 'present' ? 'absent' : 'excused';
}

export function nextAttendanceMarkedAt(current: string | null, now = new Date()): string {
  const currentTime = current === null ? Number.NEGATIVE_INFINITY : Date.parse(current);
  return new Date(Math.max(now.getTime(), currentTime + 1)).toISOString();
}

/** Last-writer-wins by the timestamp generated when the coach tapped. */
export function mergeAttendanceMark(
  existing: AttendanceMark,
  incoming: AttendanceMark,
): AttendanceMark {
  const existingMarkedAt = Date.parse(existing.marked_at);
  const incomingMarkedAt = Date.parse(incoming.marked_at);
  if (incomingMarkedAt > existingMarkedAt) return incoming;
  if (incomingMarkedAt === existingMarkedAt && existing.id.startsWith('local:')) {
    return incoming;
  }
  return existing;
}

export function mergeAttendanceMarks(
  marks: readonly AttendanceMark[],
  incoming: AttendanceMark,
): readonly AttendanceMark[] {
  const index = marks.findIndex((mark) => mark.player_id === incoming.player_id);
  if (index === -1) return [...marks, incoming];
  const merged = mergeAttendanceMark(marks[index]!, incoming);
  if (merged === marks[index]) return marks;
  const next = [...marks];
  next[index] = merged;
  return next;
}

export interface AttendanceOccurrence {
  readonly id: string;
  readonly event_id: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
}

export interface AttendanceEvent {
  readonly id: string;
  readonly title: EventLocalizedText;
  readonly location: string;
}

export interface AttendanceProfile {
  readonly id: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly is_active: boolean;
}

export interface AttendanceSignup {
  readonly player_id: string;
  readonly state: string;
}

export interface AttendanceParticipant extends AttendanceProfile {
  readonly signed_up: boolean;
  readonly mark: AttendanceMark | null;
}

export interface AttendanceSheet {
  readonly occurrence: AttendanceOccurrence;
  readonly event: AttendanceEvent;
  readonly participants: readonly AttendanceParticipant[];
}

export interface AttendanceOccurrenceListRow extends AttendanceOccurrence {
  /** With its category's icon, so Avui shows what kind of activity each session is (RAPP-1064). */
  readonly event: AttendanceEvent & {
    readonly category: { readonly icon: EventCategoryIcon } | null;
  };
}

export interface AttendanceReportRow {
  readonly attendance_id: string;
  readonly occurrence_id: string;
  readonly event_id: string;
  readonly category_id: string;
  readonly player_id: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly status: AttendanceStatus;
  /** Staff read it (RAPP-1032); the player's own history never asks for it. */
  readonly punctual?: boolean | null;
  readonly marked_at: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly event_title: EventLocalizedText;
  readonly event_location: string;
  readonly category_name: EventLocalizedText;
  readonly category_color: string;
}

export interface AttendanceTotals {
  readonly present_count: number;
  readonly absent_count: number;
  readonly excused_count: number;
  readonly marked_count: number;
  readonly attendance_rate: number;
}

export interface AttendanceParticipantStats extends AttendanceTotals {
  readonly player_id: string;
  readonly first_name: string;
  readonly last_name: string;
  readonly latest_occurrence_at: string | null;
  /** Staff read them (RAPP-1032); the player's own totals never ask for them. */
  readonly punctual_count?: number;
  readonly not_punctual_count?: number;
}

export interface AttendanceCategoryStats extends AttendanceTotals {
  readonly category_id: string;
  readonly category_name: EventLocalizedText;
  readonly category_color: string;
  readonly event_count: number;
  readonly occurrence_count: number;
  readonly latest_occurrence_at: string | null;
}

export interface AttendancePeriodStats extends AttendanceTotals {
  readonly period_start: string;
  readonly event_count: number;
  readonly occurrence_count: number;
}

export interface AttendanceDashboardData {
  readonly overall: AttendanceTotals;
  readonly categories: readonly AttendanceCategoryStats[];
  readonly periods: readonly AttendancePeriodStats[];
}

export function calculateAttendanceRate(counts: {
  readonly present: number;
  readonly absent: number;
  readonly excused: number;
}): number {
  const considered = counts.present + counts.absent;
  if (considered === 0) return 0;
  return Math.round((counts.present / considered) * 10_000) / 100;
}

interface AttendanceSheetSource {
  readonly occurrence: AttendanceOccurrence;
  readonly event: AttendanceEvent;
  readonly profiles: readonly AttendanceProfile[];
  readonly signups: readonly AttendanceSignup[];
  readonly marks: readonly AttendanceMark[];
}

function newestMarksByPlayer(marks: readonly AttendanceMark[]): Map<string, AttendanceMark> {
  const newest = new Map<string, AttendanceMark>();
  for (const mark of marks) {
    const current = newest.get(mark.player_id);
    newest.set(mark.player_id, current === undefined ? mark : mergeAttendanceMark(current, mark));
  }
  return newest;
}

function expectedParticipantIds(
  profiles: readonly AttendanceProfile[],
  signups: readonly AttendanceSignup[],
): ReadonlySet<string> {
  const expected = new Set(
    profiles.filter((profile) => profile.is_active).map((profile) => profile.id),
  );
  for (const signup of signups) {
    if (signup.state !== 'cancelled') expected.add(signup.player_id);
  }
  return expected;
}

export function buildAttendanceSheet(source: AttendanceSheetSource): AttendanceSheet {
  const activeSignupIds = new Set(
    source.signups
      .filter((signup) => signup.state !== 'cancelled')
      .map((signup) => signup.player_id),
  );
  const expected = expectedParticipantIds(source.profiles, source.signups);
  const marks = newestMarksByPlayer(source.marks);
  const participants = source.profiles
    .filter((profile) => expected.has(profile.id))
    .map((profile) => ({
      ...profile,
      signed_up: activeSignupIds.has(profile.id),
      mark: marks.get(profile.id) ?? null,
    }))
    // `map` already created a new array, so an in-place sort is both immutable
    // with respect to the caller and compatible with the app's Hermes runtime.
    .sort((left, right) => {
      if (left.signed_up !== right.signed_up) return left.signed_up ? -1 : 1;
      return `${left.first_name}\u0000${left.last_name}`.localeCompare(
        `${right.first_name}\u0000${right.last_name}`,
      );
    });
  return { occurrence: source.occurrence, event: source.event, participants };
}

/** Merge one accepted or realtime mark only into the sheet it belongs to. */
export function mergeAttendanceSheetMark(
  sheet: AttendanceSheet,
  incoming: AttendanceMark,
): AttendanceSheet {
  if (incoming.occurrence_id !== sheet.occurrence.id) return sheet;
  let changed = false;
  const participants = sheet.participants.map((participant) => {
    if (participant.id !== incoming.player_id) return participant;
    const mark =
      participant.mark === null ? incoming : mergeAttendanceMark(participant.mark, incoming);
    if (mark === participant.mark) return participant;
    changed = true;
    return { ...participant, mark };
  });
  return changed ? { ...sheet, participants } : sheet;
}

export interface AttendanceOverviewRow {
  readonly occurrence_id: string;
  readonly event_id: string;
  readonly title: EventLocalizedText;
  readonly location: string;
  readonly starts_at: string;
  readonly ends_at: string | null;
  readonly expected_count: number;
  readonly marked_count: number;
  readonly state: AttendanceOverviewState;
}

interface AttendanceOverviewSource {
  readonly occurrences: readonly AttendanceOccurrence[];
  readonly events: readonly AttendanceEvent[];
  readonly profiles: readonly AttendanceProfile[];
  readonly signups: readonly (AttendanceSignup & { readonly event_id?: string })[];
  readonly marks: readonly AttendanceMark[];
}

export function buildAttendanceOverview(
  source: AttendanceOverviewSource,
): readonly AttendanceOverviewRow[] {
  const events = new Map(source.events.map((event) => [event.id, event]));
  return source.occurrences.flatMap((occurrence) => {
    const event = events.get(occurrence.event_id);
    if (event === undefined) return [];
    const signups = source.signups.filter((signup) => signup.event_id === occurrence.event_id);
    const expected = expectedParticipantIds(source.profiles, signups);
    const marked = new Set(
      source.marks
        .filter((mark) => mark.occurrence_id === occurrence.id && expected.has(mark.player_id))
        .map((mark) => mark.player_id),
    ).size;
    const state: AttendanceOverviewState =
      marked === 0 ? 'empty' : marked >= expected.size ? 'complete' : 'in_progress';
    return [
      {
        occurrence_id: occurrence.id,
        event_id: occurrence.event_id,
        title: event.title,
        location: event.location,
        starts_at: occurrence.starts_at,
        ends_at: occurrence.ends_at,
        expected_count: expected.size,
        marked_count: marked,
        state,
      },
    ];
  });
}

export const attendanceOverviewSearchSchema = z.object({
  q: z.string().trim().max(200).catch('').default(''),
  status: z
    .enum(['all', ...ATTENDANCE_OVERVIEW_STATES])
    .catch('all')
    .default('all'),
  // One activity's sessions, opened from its page in Activitats (RAPP-1033).
  event: z.uuid().optional().catch(undefined),
});
export type AttendanceOverviewSearch = z.infer<typeof attendanceOverviewSearchSchema>;

function normalizedSearchValue(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();
}

export function filterAttendanceOverview(
  rows: readonly AttendanceOverviewRow[],
  search: AttendanceOverviewSearch,
): readonly AttendanceOverviewRow[] {
  const needle = normalizedSearchValue(search.q);
  return rows.filter((row) => {
    if (search.event !== undefined && row.event_id !== search.event) return false;
    if (search.status !== 'all' && row.state !== search.status) return false;
    if (needle.length === 0) return true;
    const content = [...Object.values(row.title), row.location].join(' ');
    return normalizedSearchValue(content).includes(needle);
  });
}

const OCCURRENCE_COLUMNS = 'id, event_id, starts_at, ends_at';
const EVENT_COLUMNS = 'id, title, location';
const EVENT_WITH_CATEGORY_ICON_COLUMNS = `${EVENT_COLUMNS}, category:event_categories!events_category_same_org(icon)`;
const PROFILE_COLUMNS = 'id, first_name, last_name, is_active';
const SIGNUP_COLUMNS = 'event_id, player_id, state';
const MARK_COLUMNS =
  'id, occurrence_id, player_id, status, punctual, marked_by, marked_at, updated_at';

/** The start of the club's day and of the next one, as UTC instants. */
function madridDayRange(now: Date): { readonly from: string; readonly until: string } {
  const madridNow = new TZDate(now, MADRID_TIME_ZONE);
  const localDay = format(madridNow, 'yyyy-MM-dd');
  const untilDay = format(addDays(madridNow, 1), 'yyyy-MM-dd');
  return { from: toUtcInstant(`${localDay}T00:00`), until: toUtcInstant(`${untilDay}T00:00`) };
}

/**
 * One activity's sessions in the order the team marks them on the phone
 * (RAPP-1064): today's and the past ones first, newest on top, so the session
 * at the pitch leads; then the coming ones, soonest first.
 */
export function orderAttendanceSessionsForMarking(
  rows: readonly AttendanceOverviewRow[],
  now = new Date(),
): readonly AttendanceOverviewRow[] {
  const endOfToday = Date.parse(madridDayRange(now).until);
  const startsAt = (row: AttendanceOverviewRow) => Date.parse(row.starts_at);
  const started = rows.filter((row) => startsAt(row) < endOfToday);
  const coming = rows.filter((row) => startsAt(row) >= endOfToday);
  // `filter` made new arrays, so sorting them in place leaves the caller's rows alone.
  return [
    ...started.sort((left, right) => startsAt(right) - startsAt(left)),
    ...coming.sort((left, right) => startsAt(left) - startsAt(right)),
  ];
}

export async function fetchAttendanceOccurrencesForDay(
  client: Client,
  now = new Date(),
  signal?: AbortSignal,
): Promise<readonly AttendanceOccurrenceListRow[]> {
  const { from, until } = madridDayRange(now);
  let occurrencesQuery = client
    .from('event_occurrences')
    .select(OCCURRENCE_COLUMNS)
    .gte('starts_at', from)
    .lt('starts_at', until)
    .order('starts_at', { ascending: true });
  let eventsQuery = client
    .from('events')
    .select(EVENT_WITH_CATEGORY_ICON_COLUMNS)
    .eq('status', 'published');
  if (signal !== undefined) {
    occurrencesQuery = occurrencesQuery.abortSignal(signal);
    eventsQuery = eventsQuery.abortSignal(signal);
  }
  const [occurrencesResult, eventsResult] = await Promise.all([occurrencesQuery, eventsQuery]);
  const error = occurrencesResult.error ?? eventsResult.error;
  if (error) throw new AppError('DB-1', { message: error.message });
  const events = new Map(
    ((eventsResult.data ?? []) as unknown as AttendanceOccurrenceListRow['event'][]).map(
      (event) => [event.id, { ...event, category: event.category ?? null }],
    ),
  );
  return ((occurrencesResult.data ?? []) as AttendanceOccurrence[]).flatMap((occurrence) => {
    const event = events.get(occurrence.event_id);
    return event === undefined ? [] : [{ ...occurrence, event }];
  });
}

export async function fetchAttendanceSheet(
  client: Client,
  occurrenceId: string,
  signal?: AbortSignal,
): Promise<AttendanceSheet> {
  let occurrenceQuery = client
    .from('event_occurrences')
    .select(OCCURRENCE_COLUMNS)
    .eq('id', occurrenceId);
  if (signal !== undefined) occurrenceQuery = occurrenceQuery.abortSignal(signal);
  const occurrenceResult = await occurrenceQuery.single();
  if (occurrenceResult.error)
    throw new AppError('DB-1', { message: occurrenceResult.error.message });
  const occurrence = occurrenceResult.data as AttendanceOccurrence;

  let eventQuery = client.from('events').select(EVENT_COLUMNS).eq('id', occurrence.event_id);
  let profilesQuery = client.from('profiles').select(PROFILE_COLUMNS).eq('role', 'player');
  let signupsQuery = client
    .from('event_signups')
    .select(SIGNUP_COLUMNS)
    .eq('event_id', occurrence.event_id);
  let marksQuery = client
    .from('attendance')
    .select(MARK_COLUMNS)
    .eq('occurrence_id', occurrence.id);
  if (signal !== undefined) {
    eventQuery = eventQuery.abortSignal(signal);
    profilesQuery = profilesQuery.abortSignal(signal);
    signupsQuery = signupsQuery.abortSignal(signal);
    marksQuery = marksQuery.abortSignal(signal);
  }
  const [eventResult, profilesResult, signupsResult, marksResult] = await Promise.all([
    eventQuery.single(),
    profilesQuery,
    signupsQuery,
    marksQuery,
  ]);
  const failed = [eventResult, profilesResult, signupsResult, marksResult].find(
    (result) => result.error !== null,
  );
  if (failed?.error) throw new AppError('DB-1', { message: failed.error.message });
  return buildAttendanceSheet({
    occurrence,
    event: eventResult.data as unknown as AttendanceEvent,
    // Her names at the level the reader may read (RAPP-693).
    profiles: await withShownNames(
      client,
      (profilesResult.data ?? []) as AttendanceProfile[],
      signal,
    ),
    signups: (signupsResult.data ?? []) as AttendanceSignup[],
    marks: (marksResult.data ?? []) as unknown as AttendanceMark[],
  });
}

/**
 * The sessions of the attendance overview with their counts. With an
 * activity in the search (RAPP-1033), every request asks for that activity's
 * rows only, so the phone's activity page (RAPP-1064) loads its own sessions
 * and their marks without the whole season's.
 */
export async function fetchAttendanceOverview(
  client: Client,
  search: AttendanceOverviewSearch,
  signal?: AbortSignal,
): Promise<readonly AttendanceOverviewRow[]> {
  const eventId = search.event;
  let occurrencesQuery = client
    .from('event_occurrences')
    .select(OCCURRENCE_COLUMNS)
    .order('starts_at', { ascending: false });
  let eventsQuery = client.from('events').select(EVENT_COLUMNS);
  let profilesQuery = client.from('profiles').select(PROFILE_COLUMNS).eq('role', 'player');
  let signupsQuery = client.from('event_signups').select(SIGNUP_COLUMNS);
  if (eventId !== undefined) {
    occurrencesQuery = occurrencesQuery.eq('event_id', eventId);
    eventsQuery = eventsQuery.eq('id', eventId);
    signupsQuery = signupsQuery.eq('event_id', eventId);
  }
  if (signal !== undefined) {
    occurrencesQuery = occurrencesQuery.abortSignal(signal);
    eventsQuery = eventsQuery.abortSignal(signal);
    profilesQuery = profilesQuery.abortSignal(signal);
    signupsQuery = signupsQuery.abortSignal(signal);
  }
  const marksFor = (occurrenceIds?: readonly string[]) => {
    let marksQuery = client.from('attendance').select(MARK_COLUMNS);
    if (occurrenceIds !== undefined) marksQuery = marksQuery.in('occurrence_id', occurrenceIds);
    if (signal !== undefined) marksQuery = marksQuery.abortSignal(signal);
    return marksQuery;
  };
  const [occurrencesResult, eventsResult, profilesResult, signupsResult, allMarksResult] =
    await Promise.all([
      occurrencesQuery,
      eventsQuery,
      profilesQuery,
      signupsQuery,
      // The whole overview reads every mark at once.
      eventId === undefined ? marksFor() : null,
    ]);
  const occurrences = (occurrencesResult.data ?? []) as AttendanceOccurrence[];
  // One activity's marks are read by its own sessions, once those are known.
  const marksResult =
    allMarksResult ??
    (occurrences.length === 0
      ? { data: [], error: null }
      : await marksFor(occurrences.map((occurrence) => occurrence.id)));
  const failed = [occurrencesResult, eventsResult, profilesResult, signupsResult, marksResult].find(
    (result) => result.error !== null,
  );
  if (failed?.error) throw new AppError('DB-1', { message: failed.error.message });
  const marks = (marksResult.data ?? []) as unknown as AttendanceMark[];
  return filterAttendanceOverview(
    buildAttendanceOverview({
      occurrences,
      events: (eventsResult.data ?? []) as unknown as AttendanceEvent[],
      profiles: await withShownNames(
        client,
        (profilesResult.data ?? []) as AttendanceProfile[],
        signal,
      ),
      signups: (signupsResult.data ?? []) as (AttendanceSignup & { event_id: string })[],
      marks,
    }),
    search,
  );
}

const REPORT_COLUMNS =
  'attendance_id, occurrence_id, event_id, category_id, player_id, first_name, last_name, status, marked_at, starts_at, ends_at, event_title, event_location, category_name, category_color';
const PARTICIPANT_STATS_COLUMNS =
  'player_id, first_name, last_name, present_count, absent_count, excused_count, marked_count, attendance_rate, latest_occurrence_at';
// Punctuality is for staff (RAPP-1032): only their reads ask for it.
const STAFF_REPORT_COLUMNS =
  'attendance_id, occurrence_id, event_id, category_id, player_id, first_name, last_name, status, punctual, marked_at, starts_at, ends_at, event_title, event_location, category_name, category_color';
const STAFF_PARTICIPANT_STATS_COLUMNS =
  'player_id, first_name, last_name, present_count, absent_count, excused_count, marked_count, attendance_rate, latest_occurrence_at, punctual_count, not_punctual_count';
const CATEGORY_STATS_COLUMNS =
  'category_id, category_name, category_color, event_count, occurrence_count, present_count, absent_count, excused_count, marked_count, attendance_rate, latest_occurrence_at';
const PERIOD_STATS_COLUMNS =
  'period_start, event_count, occurrence_count, present_count, absent_count, excused_count, marked_count, attendance_rate';

function normalizeTotals(row: {
  readonly present_count: number | null;
  readonly absent_count: number | null;
  readonly excused_count: number | null;
  readonly marked_count: number | null;
  readonly attendance_rate: number | null;
}): AttendanceTotals {
  return {
    present_count: row.present_count ?? 0,
    absent_count: row.absent_count ?? 0,
    excused_count: row.excused_count ?? 0,
    marked_count: row.marked_count ?? 0,
    attendance_rate: row.attendance_rate ?? 0,
  };
}

export async function fetchAttendanceHistory(
  client: Client,
  playerId: string,
  options: {
    readonly limit?: number;
    readonly signal?: AbortSignal;
    /** The team's read, with punctuality (RAPP-1032). */
    readonly forStaff?: boolean;
  } = {},
): Promise<readonly AttendanceReportRow[]> {
  let query = client
    .from('attendance_report_rows')
    .select(options.forStaff === true ? STAFF_REPORT_COLUMNS : REPORT_COLUMNS)
    .eq('player_id', playerId)
    .order('starts_at', { ascending: false })
    .limit(options.limit ?? 20);
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return (data ?? []) as unknown as AttendanceReportRow[];
}

export async function fetchAttendanceParticipantStats(
  client: Client,
  playerId: string,
  signal?: AbortSignal,
  /** The team's read, with the punctuality counts (RAPP-1032). */
  forStaff = false,
): Promise<AttendanceParticipantStats | null> {
  let query = client
    .from('attendance_participant_stats')
    // One row type for both reads: a player's row has no counts, and they stay out below.
    .select(
      (forStaff
        ? STAFF_PARTICIPANT_STATS_COLUMNS
        : PARTICIPANT_STATS_COLUMNS) as typeof STAFF_PARTICIPANT_STATS_COLUMNS,
    )
    .eq('player_id', playerId);
  if (signal !== undefined) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw new AppError('DB-1', { message: error.message });
  if (data === null) return null;
  const row = data;
  return {
    player_id: row.player_id!,
    first_name: row.first_name!,
    last_name: row.last_name!,
    latest_occurrence_at: row.latest_occurrence_at,
    ...normalizeTotals(row),
    ...(forStaff
      ? {
          punctual_count: row.punctual_count ?? 0,
          not_punctual_count: row.not_punctual_count ?? 0,
        }
      : {}),
  };
}

export async function fetchAttendanceDashboard(
  client: Client,
  signal?: AbortSignal,
): Promise<AttendanceDashboardData> {
  let categoriesQuery = client
    .from('attendance_category_stats')
    .select(CATEGORY_STATS_COLUMNS)
    .order('latest_occurrence_at', { ascending: false });
  let periodsQuery = client
    .from('attendance_period_stats')
    .select(PERIOD_STATS_COLUMNS)
    .order('period_start', { ascending: false });
  if (signal !== undefined) {
    categoriesQuery = categoriesQuery.abortSignal(signal);
    periodsQuery = periodsQuery.abortSignal(signal);
  }
  const [categoriesResult, periodsResult] = await Promise.all([categoriesQuery, periodsQuery]);
  const error = categoriesResult.error ?? periodsResult.error;
  if (error) throw new AppError('DB-1', { message: error.message });

  const categories: AttendanceCategoryStats[] = (categoriesResult.data ?? []).map((row) => ({
    category_id: row.category_id!,
    category_name: row.category_name as unknown as EventLocalizedText,
    category_color: row.category_color!,
    event_count: row.event_count ?? 0,
    occurrence_count: row.occurrence_count ?? 0,
    latest_occurrence_at: row.latest_occurrence_at,
    ...normalizeTotals(row),
  }));
  const allPeriods: AttendancePeriodStats[] = (periodsResult.data ?? []).map((row) => ({
    period_start: row.period_start!,
    event_count: row.event_count ?? 0,
    occurrence_count: row.occurrence_count ?? 0,
    ...normalizeTotals(row),
  }));
  const summed = allPeriods.reduce(
    (totals, period) => ({
      present: totals.present + period.present_count,
      absent: totals.absent + period.absent_count,
      excused: totals.excused + period.excused_count,
    }),
    { present: 0, absent: 0, excused: 0 },
  );
  return {
    overall: {
      present_count: summed.present,
      absent_count: summed.absent,
      excused_count: summed.excused,
      marked_count: summed.present + summed.absent + summed.excused,
      attendance_rate: calculateAttendanceRate(summed),
    },
    categories,
    periods: allPeriods.slice(0, 12).reverse(),
  };
}

export async function upsertAttendanceMark(
  client: Client,
  input: {
    readonly occurrenceId: string;
    readonly playerId: string;
    readonly status: AttendanceStatus;
    readonly markedAt: string;
    /**
     * Sent only when staff chose punctuality (RAPP-1032). A tap on a status
     * alone leaves it out: the database clears it when the mark leaves
     * Present.
     */
    readonly punctual?: boolean | null;
  },
): Promise<AttendanceMark> {
  const mark = {
    attendance_occurrence_id: input.occurrenceId,
    attendance_player_id: input.playerId,
    attendance_status: input.status,
    attendance_marked_at: input.markedAt,
  };
  const { data, error } =
    input.punctual === undefined
      ? await client.rpc('mark_attendance', mark)
      : await client.rpc('mark_attendance', {
          ...mark,
          attendance_punctual: input.status === 'present' ? input.punctual : null,
        });
  // A refusal keeps its own code, so the offline outbox shows it (RAPP-237).
  if (error)
    throw new AppError(databaseErrorCode(error.message, error.code), { message: error.message });
  return data as unknown as AttendanceMark;
}

export function subscribeToAttendance(
  client: Client,
  occurrenceId: string,
  onMark: (mark: AttendanceMark) => void,
): () => void {
  const channel = client
    .channel(realtimeTopic(`attendance:${occurrenceId}`))
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'attendance',
        filter: `occurrence_id=eq.${occurrenceId}`,
      },
      (payload) => {
        if (payload.eventType !== 'DELETE') onMark(payload.new as AttendanceMark);
      },
    )
    .subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}
