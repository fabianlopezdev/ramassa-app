import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNetworkState } from 'expo-network';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchAttendanceOccurrencesForDay,
  fetchAttendanceOverview,
  fetchAttendanceSheet,
  mergeAttendanceSheetMark,
  orderAttendanceSessionsForMarking,
  subscribeToAttendance,
  upsertAttendanceMark,
  type AttendanceMark,
  type AttendanceOccurrenceListRow,
  type AttendanceOverviewRow,
  type AttendanceSheet,
  type AttendanceStatus,
} from '@ramassa/shared/attendance';
import { useAuth } from '@ramassa/shared/auth';
import type { AppErrorCode } from '@ramassa/shared/errors';
import { teamScreens } from './account-area';
import {
  createAttendanceOutbox,
  nextAttendanceOutboxMark,
  type AttendanceOutboxMark,
  type EnqueueAttendanceMark,
} from './attendance-outbox';
import { isNetworkStateOnline } from './network-status';
import { privateStorage } from './storage';
import { supabase } from './supabase';
import { useAccountAccess } from './use-account-access';

const SIGNED_OUT_QUERY_SCOPE = 'signed-out';

export const attendanceOccurrencesQueryKey = (userId: string) =>
  ['attendance-occurrences', userId] as const;
export const attendanceSheetsQueryKey = (userId: string) => ['attendance-sheet', userId] as const;
const attendanceSheetQueryKey = (userId: string, occurrenceId: string) =>
  [...attendanceSheetsQueryKey(userId), occurrenceId] as const;

export function useAttendanceOccurrences() {
  const { user } = useAuth();
  const { area, permissions } = useAccountAccess();
  const canReadAttendance = user !== null && area === 'team' && teamScreens(permissions).attendance;
  return useQuery<readonly AttendanceOccurrenceListRow[]>({
    queryKey: attendanceOccurrencesQueryKey(user?.id ?? SIGNED_OUT_QUERY_SCOPE),
    queryFn: ({ signal }) => fetchAttendanceOccurrencesForDay(supabase, new Date(), signal),
    enabled: canReadAttendance,
  });
}

/**
 * Every session of one activity with its marked count (RAPP-1064), past ones
 * included, from the read the dashboard's Assistència uses for an activity.
 * Only for who may mark. The key sits under the sessions' key, so the marks
 * this phone sends refresh it as they refresh Avui.
 */
export function useEventAttendanceSessions(eventId: string) {
  const { user } = useAuth();
  const { area, permissions } = useAccountAccess();
  const canMark = user !== null && area === 'team' && permissions.has('attendance.mark');
  return useQuery<readonly AttendanceOverviewRow[]>({
    queryKey: [
      ...attendanceOccurrencesQueryKey(user?.id ?? SIGNED_OUT_QUERY_SCOPE),
      'event',
      eventId,
    ],
    queryFn: ({ signal }) =>
      fetchAttendanceOverview(supabase, { q: '', status: 'all', event: eventId }, signal),
    select: (rows) => orderAttendanceSessionsForMarking(rows),
    enabled: canMark && eventId.length > 0,
  });
}

export function useAttendanceSheet(occurrenceId: string) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => attendanceSheetQueryKey(userId ?? SIGNED_OUT_QUERY_SCOPE, occurrenceId),
    [occurrenceId, userId],
  );
  const query = useQuery<AttendanceSheet>({
    queryKey,
    queryFn: ({ signal }) => fetchAttendanceSheet(supabase, occurrenceId, signal),
    enabled: userId !== null && occurrenceId.length > 0,
  });

  useEffect(() => {
    if (userId === null || occurrenceId.length === 0) return;
    return subscribeToAttendance(supabase, occurrenceId, (mark) => {
      queryClient.setQueryData<AttendanceSheet>(queryKey, (current) =>
        current === undefined ? current : mergeAttendanceSheetMark(current, mark),
      );
    });
  }, [occurrenceId, queryClient, queryKey, userId]);

  return query;
}

/**
 * `rejected`: the server refused the mark (RAPP-237). It stays on the sheet
 * with a plain reason and a retry until the person retries or removes it.
 */
export type AttendanceSyncState = 'pending' | 'retrying' | 'synced' | 'rejected';

export function useAttendanceMarker(occurrenceId: string) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const networkState = useNetworkState();
  const isOnline = isNetworkStateOnline(networkState);
  const queryClient = useQueryClient();
  const queryKey = useMemo(
    () => attendanceSheetQueryKey(userId ?? SIGNED_OUT_QUERY_SCOPE, occurrenceId),
    [occurrenceId, userId],
  );
  const [nextRetryAt, setNextRetryAt] = useState<string | null>(null);
  const outbox = useMemo(
    () => (userId === null ? null : createAttendanceOutbox(privateStorage, userId)),
    [userId],
  );
  const readPending = useCallback(() => {
    const byPlayer = new Map<string, AttendanceOutboxMark>();
    for (const entry of outbox?.list() ?? []) {
      if (entry.occurrenceId === occurrenceId) byPlayer.set(entry.playerId, entry);
    }
    return byPlayer;
  }, [occurrenceId, outbox]);
  const [pending, setPending] = useState<ReadonlyMap<string, AttendanceOutboxMark>>(
    () => new Map(),
  );

  useEffect(() => setPending(readPending()), [readPending]);

  const drain = useCallback(async () => {
    if (!isOnline || outbox === null || userId === null) return;
    const result = await outbox.drain(async (entry) => {
      const accepted = await sendAttendanceOutboxMark(entry);
      const acceptedQueryKey = attendanceSheetQueryKey(userId, accepted.occurrence_id);
      queryClient.setQueryData<AttendanceSheet>(acceptedQueryKey, (current) =>
        current === undefined ? current : mergeAttendanceSheetMark(current, accepted),
      );
    });
    if (result.sent > 0) {
      await queryClient.invalidateQueries({ queryKey: attendanceOccurrencesQueryKey(userId) });
    }
    setNextRetryAt(result.nextRetryAt);
    setPending(readPending());
  }, [isOnline, outbox, queryClient, readPending, userId]);

  useEffect(() => {
    if (isOnline) void drain();
  }, [drain, isOnline]);

  useEffect(() => {
    if (!isOnline || nextRetryAt === null) return;
    const timer = setTimeout(() => void drain(), Math.max(0, Date.parse(nextRetryAt) - Date.now()));
    return () => clearTimeout(timer);
  }, [drain, isOnline, nextRetryAt]);

  /** Queues one tap and shows it on the sheet at once. */
  const enqueue = useCallback(
    (input: EnqueueAttendanceMark, shownPunctual: boolean | null) => {
      if (userId === null || outbox === null) return;
      const entry = outbox.enqueue(input);
      setPending((current) => {
        const next = new Map(current);
        next.set(input.playerId, entry);
        return next;
      });
      const optimistic: AttendanceMark = {
        id: `local:${occurrenceId}:${input.playerId}`,
        occurrence_id: occurrenceId,
        player_id: input.playerId,
        status: input.status,
        punctual: input.status === 'present' ? shownPunctual : null,
        marked_by: userId,
        marked_at: input.markedAt,
        updated_at: input.markedAt,
      };
      queryClient.setQueryData<AttendanceSheet>(queryKey, (sheet) =>
        sheet === undefined ? sheet : mergeAttendanceSheetMark(sheet, optimistic),
      );
      if (isOnline) void drain();
    },
    [drain, isOnline, occurrenceId, outbox, queryClient, queryKey, userId],
  );

  const mark = useCallback(
    (playerId: string, current: AttendanceStatus | null, currentMarkedAt: string | null) => {
      const { status, markedAt } = nextAttendanceOutboxMark(
        readPending().get(playerId),
        current,
        currentMarkedAt,
      );
      // The cycle reaches Present from unmarked or Excused, where nothing was said.
      enqueue({ occurrenceId, playerId, status, markedAt }, null);
    },
    [enqueue, occurrenceId, readPending],
  );

  /** After Present, punctual or not; `null` takes the choice back (RAPP-1032). */
  const markPunctual = useCallback(
    (playerId: string, punctual: boolean | null, currentMarkedAt: string | null) => {
      const { markedAt } = nextAttendanceOutboxMark(
        readPending().get(playerId),
        'present',
        currentMarkedAt,
      );
      enqueue({ occurrenceId, playerId, status: 'present', markedAt, punctual }, punctual);
    },
    [enqueue, occurrenceId, readPending],
  );

  const syncStateFor = useCallback(
    (playerId: string): AttendanceSyncState => {
      const entry = pending.get(playerId);
      if (entry === undefined) return 'synced';
      if (entry.rejection != null) return 'rejected';
      return entry.attemptCount > 0 ? 'retrying' : 'pending';
    },
    [pending],
  );

  const rejectionFor = useCallback(
    (playerId: string): AppErrorCode | null => pending.get(playerId)?.rejection?.code ?? null,
    [pending],
  );

  const retryMark = useCallback(
    (playerId: string) => {
      const entry = pending.get(playerId);
      if (outbox === null || entry === undefined) return;
      outbox.retry(entry.id);
      setPending(readPending());
      if (isOnline) void drain();
    },
    [drain, isOnline, outbox, pending, readPending],
  );

  const discardMark = useCallback(
    (playerId: string) => {
      const entry = pending.get(playerId);
      if (outbox === null || entry === undefined || userId === null) return;
      outbox.discard(entry.id);
      setPending(readPending());
      // The sheet showed the refused mark optimistically; read the real one back.
      void queryClient.invalidateQueries({ queryKey });
    },
    [outbox, pending, queryClient, queryKey, readPending, userId],
  );

  return {
    mark,
    markPunctual,
    pendingMarks: pending,
    syncStateFor,
    rejectionFor,
    retryMark,
    discardMark,
  };
}

export async function sendAttendanceOutboxMark(
  entry: AttendanceOutboxMark,
): Promise<AttendanceMark> {
  return upsertAttendanceMark(supabase, {
    occurrenceId: entry.occurrenceId,
    playerId: entry.playerId,
    status: entry.status,
    markedAt: entry.markedAt,
    ...(entry.punctual === undefined ? {} : { punctual: entry.punctual }),
  });
}
