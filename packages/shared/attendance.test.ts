import { describe, expect, test } from 'bun:test';
import {
  attendanceOverviewSearchSchema,
  buildAttendanceOverview,
  buildAttendanceSheet,
  calculateAttendanceRate,
  fetchAttendanceOccurrencesForDay,
  fetchAttendanceOverview,
  filterAttendanceOverview,
  mergeAttendanceMark,
  mergeAttendanceMarks,
  mergeAttendanceSheetMark,
  nextAttendanceMarkedAt,
  nextAttendanceStatus,
  orderAttendanceSessionsForMarking,
  type AttendanceMark,
} from './attendance';

describe('attendance reporting rates', () => {
  test('excludes excused marks from the denominator', () => {
    expect(calculateAttendanceRate({ present: 2, absent: 1, excused: 7 })).toBe(66.67);
  });

  test('returns zero when every mark is excused or there are no marks', () => {
    expect(calculateAttendanceRate({ present: 0, absent: 0, excused: 3 })).toBe(0);
    expect(calculateAttendanceRate({ present: 0, absent: 0, excused: 0 })).toBe(0);
  });
});

const occurrence = {
  id: 'occurrence-1',
  event_id: 'event-1',
  starts_at: '2026-08-09T16:00:00.000Z',
  ends_at: '2026-08-09T17:30:00.000Z',
};
const event = {
  id: 'event-1',
  title: { ca: 'Sessió d’entrenament', es: 'Sesión de entrenamiento' },
  location: 'Camp Municipal',
};
const profiles = [
  { id: 'player-1', first_name: 'Amina', last_name: 'Hassan', is_active: true },
  { id: 'player-2', first_name: 'Fatima', last_name: 'Zahra', is_active: false },
  { id: 'player-3', first_name: 'Oksana', last_name: 'Melnyk', is_active: true },
] as const;

function mark(overrides: Partial<AttendanceMark> = {}): AttendanceMark {
  return {
    id: 'mark-1',
    occurrence_id: 'occurrence-1',
    player_id: 'player-1',
    status: 'present',
    marked_by: 'coach-1',
    marked_at: '2026-08-09T12:00:00.000Z',
    updated_at: '2026-08-09T12:00:01.000Z',
    ...overrides,
  };
}

describe('attendance status cycle', () => {
  test('one tap advances unmarked, present, absent, and excused in the field order', () => {
    expect(nextAttendanceStatus(null)).toBe('present');
    expect(nextAttendanceStatus('present')).toBe('absent');
    expect(nextAttendanceStatus('absent')).toBe('excused');
    expect(nextAttendanceStatus('excused')).toBe('present');
  });

  test('the tap clock stays monotonic when the device clock stalls or moves backwards', () => {
    expect(
      nextAttendanceMarkedAt('2026-08-09T09:00:00.000Z', new Date('2026-08-09T08:00:00Z')),
    ).toBe('2026-08-09T09:00:00.001Z');
    expect(nextAttendanceMarkedAt(null, new Date('2026-08-09T10:00:00Z'))).toBe(
      '2026-08-09T10:00:00.000Z',
    );
  });
});

describe('attendance conflict resolution', () => {
  test('does not merge a mark from another occurrence into the visible sheet', () => {
    const sheet = buildAttendanceSheet({
      occurrence,
      event,
      profiles,
      signups: [],
      marks: [mark()],
    });
    const otherOccurrenceMark = mark({
      id: 'mark-other-occurrence',
      occurrence_id: 'occurrence-2',
      status: 'absent',
      marked_at: '2026-08-09T12:01:00.000Z',
    });

    expect(mergeAttendanceSheetMark(sheet, otherOccurrenceMark)).toBe(sheet);
  });

  test('the later device timestamp wins even when messages arrive out of order', () => {
    const deviceA: AttendanceMark = {
      id: 'mark-1',
      occurrence_id: 'occurrence-1',
      player_id: 'player-1',
      status: 'present',
      marked_by: 'coach-a',
      marked_at: '2026-08-09T09:00:00.000Z',
      updated_at: '2026-08-09T09:00:01.000Z',
    };
    const deviceB: AttendanceMark = {
      ...deviceA,
      status: 'excused',
      marked_by: 'coach-b',
      marked_at: '2026-08-09T09:00:05.000Z',
      updated_at: '2026-08-09T09:00:06.000Z',
    };

    expect(mergeAttendanceMark(deviceA, deviceB)).toEqual(deviceB);
    expect(mergeAttendanceMark(deviceB, deviceA)).toEqual(deviceB);
  });

  test('a realtime payload updates only its participant and preserves sheet order', () => {
    const first: AttendanceMark = {
      id: 'mark-1',
      occurrence_id: 'occurrence-1',
      player_id: 'player-1',
      status: 'present',
      marked_by: 'coach-a',
      marked_at: '2026-08-09T09:00:00.000Z',
      updated_at: '2026-08-09T09:00:01.000Z',
    };
    const second: AttendanceMark = {
      ...first,
      id: 'mark-2',
      player_id: 'player-2',
    };
    const realtimeUpdate: AttendanceMark = {
      ...second,
      status: 'absent',
      marked_by: 'coach-b',
      marked_at: '2026-08-09T09:01:00.000Z',
      updated_at: '2026-08-09T09:01:01.000Z',
    };

    expect(mergeAttendanceMarks([first, second], realtimeUpdate)).toEqual([first, realtimeUpdate]);
  });

  test('a server echo replaces its equal-clock optimistic shell without changing first-writer ties', () => {
    const optimistic = mark({ id: 'local:occurrence-1:player-1' });
    const accepted = mark({ id: 'server-mark', updated_at: '2026-08-09T12:00:02.000Z' });
    expect(mergeAttendanceMark(optimistic, accepted)).toEqual(accepted);
    expect(mergeAttendanceMark(accepted, { ...accepted, id: 'other-server-mark' })).toEqual(
      accepted,
    );
  });

  test('equivalent UTC timestamp encodings still replace an optimistic shell', () => {
    const optimistic = mark({
      id: 'local:occurrence-1:player-1',
      marked_at: '2026-08-09T12:00:00.000Z',
    });
    const accepted = mark({
      id: 'server-mark',
      marked_at: '2026-08-09T12:00:00+00:00',
      updated_at: '2026-08-09T12:00:02+00:00',
    });

    expect(mergeAttendanceMark(optimistic, accepted)).toEqual(accepted);
  });
});

describe('attendance sheet participants', () => {
  test('combines the active roster with confirmed or interested signups and orders signups first', () => {
    const sheet = buildAttendanceSheet({
      occurrence,
      event,
      profiles,
      signups: [
        { player_id: 'player-2', state: 'confirmed' },
        { player_id: 'player-3', state: 'cancelled' },
      ],
      marks: [],
    });

    expect(sheet.participants.map((participant) => participant.id)).toEqual([
      'player-2',
      'player-1',
      'player-3',
    ]);
    expect(sheet.participants[0]?.signed_up).toBe(true);
    expect(sheet.participants[2]?.signed_up).toBe(false);
  });

  test('keeps only the newest mark per participant', () => {
    const older = mark({ player_id: 'player-1', marked_at: '2026-08-09T10:00:00.000Z' });
    const newer = mark({
      id: 'mark-newer',
      player_id: 'player-1',
      status: 'excused',
      marked_at: '2026-08-09T10:01:00.000Z',
    });
    const sheet = buildAttendanceSheet({
      occurrence,
      event,
      profiles,
      signups: [],
      marks: [newer, older],
    });

    expect(sheet.participants[0]?.mark?.status).toBe('excused');
  });
});

describe('attendance overview', () => {
  const rows = buildAttendanceOverview({
    occurrences: [
      occurrence,
      { ...occurrence, id: 'occurrence-2', event_id: 'event-2' },
      { ...occurrence, id: 'occurrence-3', event_id: 'event-3' },
    ],
    events: [
      event,
      { ...event, id: 'event-2', title: { ca: 'Partit amistós' } },
      { ...event, id: 'event-3', title: { ca: 'Taller complet' } },
    ],
    profiles,
    signups: [],
    marks: [
      mark({ player_id: 'player-1' }),
      mark({ id: 'mark-2', occurrence_id: 'occurrence-3', player_id: 'player-1' }),
      mark({ id: 'mark-3', occurrence_id: 'occurrence-3', player_id: 'player-3' }),
    ],
  });

  test('derives empty, in-progress, and complete from independent expected counts', () => {
    expect(rows.map((row) => [row.state, row.marked_count, row.expected_count])).toEqual([
      ['in_progress', 1, 2],
      ['empty', 0, 2],
      ['complete', 2, 2],
    ]);
  });

  test('normalizes accents and filters status from URL-safe search state', () => {
    const search = attendanceOverviewSearchSchema.parse({ q: 'sessio', status: 'in_progress' });
    expect(filterAttendanceOverview(rows, search).map((row) => row.occurrence_id)).toEqual([
      'occurrence-1',
    ]);
  });

  test('one activity keeps only its own sessions, and a bad activity id is dropped', () => {
    const eventId = '33000000-0000-4000-8000-000000000001';
    const withEvent = buildAttendanceOverview({
      occurrences: [occurrence, { ...occurrence, id: 'occurrence-2', event_id: eventId }],
      events: [event, { ...event, id: eventId }],
      profiles,
      signups: [],
      marks: [],
    });
    const search = attendanceOverviewSearchSchema.parse({ event: eventId });
    expect(filterAttendanceOverview(withEvent, search).map((row) => row.occurrence_id)).toEqual([
      'occurrence-2',
    ]);
    expect(attendanceOverviewSearchSchema.parse({ event: 'not-an-id' }).event).toBeUndefined();
  });

  test('hostile or unknown search values are data, never executable filter syntax', () => {
    const search = attendanceOverviewSearchSchema.parse({
      q: '<img src=x onerror=alert(1)>',
      status: 'not-a-state',
    });
    expect(search.status).toBe('all');
    expect(filterAttendanceOverview(rows, search)).toEqual([]);
  });
});

describe('fetchAttendanceOverview', () => {
  const eventId = '33000000-0000-4000-8000-000000000001';
  type Call = { readonly table: string; readonly filters: string[] };

  /** A client that answers each table with its rows and records the filters asked for. */
  function stubClient(tables: Readonly<Record<string, readonly unknown[]>>) {
    const calls: Call[] = [];
    const client = {
      from: (table: string) => {
        const call: Call = { table, filters: [] };
        calls.push(call);
        const builder = {
          select: () => builder,
          order: () => builder,
          abortSignal: () => builder,
          gte: () => builder,
          lt: () => builder,
          eq: (column: string, value: unknown) => {
            call.filters.push(`${column}=${String(value)}`);
            return builder;
          },
          in: (column: string, values: readonly unknown[]) => {
            call.filters.push(`${column} in ${values.join(',')}`);
            return builder;
          },
          then: (resolve: (value: unknown) => unknown) =>
            resolve({ data: tables[table] ?? [], error: null }),
        };
        return builder;
      },
      rpc: () => ({
        abortSignal() {
          return this;
        },
        then: (resolve: (value: unknown) => unknown) => resolve({ data: [], error: null }),
      }),
    };
    return { client: client as never, calls };
  }

  test("one activity asks only for its sessions, its sign-ups and those sessions' marks", async () => {
    const session = { ...occurrence, id: 'occurrence-9', event_id: eventId };
    const { client, calls } = stubClient({
      event_occurrences: [session],
      events: [{ ...event, id: eventId }],
      profiles,
      attendance: [mark({ occurrence_id: 'occurrence-9', player_id: 'player-1' })],
    });
    const rows = await fetchAttendanceOverview(
      client,
      attendanceOverviewSearchSchema.parse({ event: eventId }),
    );
    expect(rows.map((row) => [row.occurrence_id, row.marked_count, row.expected_count])).toEqual([
      ['occurrence-9', 1, 2],
    ]);
    const filtersOf = (table: string) => calls.find((call) => call.table === table)?.filters;
    expect(filtersOf('event_occurrences')).toEqual([`event_id=${eventId}`]);
    expect(filtersOf('events')).toEqual([`id=${eventId}`]);
    expect(filtersOf('event_signups')).toEqual([`event_id=${eventId}`]);
    expect(filtersOf('attendance')).toEqual(['occurrence_id in occurrence-9']);
  });

  test('an activity without sessions reads no marks', async () => {
    const { client, calls } = stubClient({ profiles });
    const rows = await fetchAttendanceOverview(
      client,
      attendanceOverviewSearchSchema.parse({ event: eventId }),
    );
    expect(rows).toEqual([]);
    expect(calls.some((call) => call.table === 'attendance')).toBe(false);
  });

  test("Avui's sessions carry their activity's category icon, or none", async () => {
    const { client } = stubClient({
      event_occurrences: [occurrence, { ...occurrence, id: 'occurrence-2', event_id: 'event-2' }],
      events: [
        { ...event, category: { icon: 'graduation-cap' } },
        { ...event, id: 'event-2' },
      ],
    });
    const rows = await fetchAttendanceOccurrencesForDay(client, new Date('2026-12-14T09:00:00Z'));
    expect(rows.map((row) => row.event.category)).toEqual([{ icon: 'graduation-cap' }, null]);
  });

  test('the whole overview keeps reading every session and mark unfiltered', async () => {
    const { client, calls } = stubClient({
      event_occurrences: [occurrence],
      events: [event],
      profiles,
      attendance: [mark({ player_id: 'player-1' })],
    });
    const rows = await fetchAttendanceOverview(client, attendanceOverviewSearchSchema.parse({}));
    expect(rows.map((row) => row.occurrence_id)).toEqual(['occurrence-1']);
    expect(calls.find((call) => call.table === 'attendance')?.filters).toEqual([]);
    expect(calls.find((call) => call.table === 'event_occurrences')?.filters).toEqual([]);
  });
});

describe('orderAttendanceSessionsForMarking', () => {
  const session = (id: string, startsAt: string) => ({
    occurrence_id: id,
    event_id: 'event-1',
    title: { ca: 'Entrenament' },
    location: 'Camp',
    starts_at: startsAt,
    ends_at: null,
    expected_count: 0,
    marked_count: 0,
    state: 'empty' as const,
  });

  test("today's session leads, then the past newest first, then the coming ones soonest first", () => {
    // 14 Dec 2026, 10:00 in Madrid (UTC+1).
    const now = new Date('2026-12-14T09:00:00Z');
    const rows = [
      session('next-month', '2027-01-11T17:00:00Z'),
      session('last-week', '2026-12-07T17:00:00Z'),
      session('tonight', '2026-12-14T22:30:00Z'),
      session('next-week', '2026-12-21T17:00:00Z'),
      session('two-weeks-ago', '2026-11-30T17:00:00Z'),
    ];
    expect(orderAttendanceSessionsForMarking(rows, now).map((row) => row.occurrence_id)).toEqual([
      'tonight',
      'last-week',
      'two-weeks-ago',
      'next-week',
      'next-month',
    ]);
    expect(rows[0]!.occurrence_id).toBe('next-month');
  });

  test('a session just after midnight in Madrid belongs to the next day', () => {
    const now = new Date('2026-12-14T09:00:00Z');
    // 15 Dec 2026, 00:30 in Madrid.
    const rows = [
      session('tomorrow', '2026-12-14T23:30:00Z'),
      session('today', '2026-12-14T08:00:00Z'),
    ];
    expect(orderAttendanceSessionsForMarking(rows, now).map((row) => row.occurrence_id)).toEqual([
      'today',
      'tomorrow',
    ]);
  });
});
