import { safeAsync } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  mergeAttendanceSheetMark,
  nextAttendanceMarkedAt,
  subscribeToAttendance,
  upsertAttendanceMark,
  type AttendanceParticipant,
  type AttendanceSheet,
  type AttendanceStatus,
} from '@ramassa/shared/attendance';
import type { AppErrorCode } from '@ramassa/shared/errors';

function without<Value>(map: ReadonlyMap<string, Value>, key: string): ReadonlyMap<string, Value> {
  if (!map.has(key)) return map;
  const next = new Map(map);
  next.delete(key);
  return next;
}

/** A click in flight: its status, and its punctuality when the click chose one. */
interface PendingMark {
  readonly status: AttendanceStatus;
  readonly punctual?: boolean | null;
}

export interface AttendanceMarking {
  readonly sheet: AttendanceSheet;
  /** The status the row shows: the click in flight first, then the stored mark. */
  readonly statusOf: (participant: AttendanceParticipant) => AttendanceStatus | null;
  /** Punctuality the same way (RAPP-1032); none unless the row shows Present. */
  readonly punctualOf: (participant: AttendanceParticipant) => boolean | null;
  readonly errorOf: (participantId: string) => AppErrorCode | null;
  readonly mark: (participant: AttendanceParticipant, status: AttendanceStatus) => Promise<void>;
  /** After Present, punctual or not punctual; `null` takes the choice back. */
  readonly markPunctual: (
    participant: AttendanceParticipant,
    punctual: boolean | null,
  ) => Promise<void>;
}

/**
 * The dashboard's attendance sheet (RAPP-1006). A click shows at once
 * (optimistic), then the row the server returns replaces it. The server keeps
 * the latest tap by tap time, so when the phone wrote a later one in between,
 * the merge shows the phone's mark. A refused write drops the optimistic value,
 * so the stored mark shows again, and the row keeps the error code.
 */
export function useAttendanceMarking(loaded: AttendanceSheet): AttendanceMarking {
  const [sheet, setSheet] = useState(loaded);
  const [pending, setPending] = useState<ReadonlyMap<string, PendingMark>>(new Map());
  const [failed, setFailed] = useState<ReadonlyMap<string, AppErrorCode>>(new Map());
  // The latest click per row: an older answer must not clear a newer click.
  const latestRequest = useRef(new Map<string, number>());
  const requestCounter = useRef(0);

  useEffect(() => setSheet(loaded), [loaded]);

  const occurrenceId = sheet.occurrence.id;
  useEffect(
    () =>
      subscribeToAttendance(supabase, occurrenceId, (incoming) =>
        setSheet((current) => mergeAttendanceSheetMark(current, incoming)),
      ),
    [occurrenceId],
  );

  const write = useCallback(
    async (participant: AttendanceParticipant, next: PendingMark) => {
      requestCounter.current += 1;
      const request = requestCounter.current;
      latestRequest.current.set(participant.id, request);
      setPending((map) => new Map(map).set(participant.id, next));
      setFailed((map) => without(map, participant.id));

      const result = await safeAsync(() =>
        upsertAttendanceMark(supabase, {
          occurrenceId,
          playerId: participant.id,
          status: next.status,
          markedAt: nextAttendanceMarkedAt(participant.mark?.marked_at ?? null),
          ...(next.punctual === undefined ? {} : { punctual: next.punctual }),
        }),
      );

      if (result.ok) setSheet((current) => mergeAttendanceSheetMark(current, result.value));
      if (latestRequest.current.get(participant.id) !== request) return;
      latestRequest.current.delete(participant.id);
      setPending((map) => without(map, participant.id));
      if (!result.ok) setFailed((map) => new Map(map).set(participant.id, result.error.code));
    },
    [occurrenceId],
  );

  const mark = useCallback(
    (participant: AttendanceParticipant, status: AttendanceStatus) =>
      write(participant, { status }),
    [write],
  );
  const markPunctual = useCallback(
    (participant: AttendanceParticipant, punctual: boolean | null) =>
      write(participant, { status: 'present', punctual }),
    [write],
  );

  const statusOf = useCallback(
    (participant: AttendanceParticipant) =>
      pending.get(participant.id)?.status ?? participant.mark?.status ?? null,
    [pending],
  );
  const punctualOf = useCallback(
    (participant: AttendanceParticipant) => {
      const inFlight = pending.get(participant.id);
      if (inFlight !== undefined && inFlight.status !== 'present') return null;
      if (inFlight?.punctual !== undefined) return inFlight.punctual;
      if (participant.mark?.status !== 'present') return null;
      return participant.mark.punctual ?? null;
    },
    [pending],
  );
  const errorOf = useCallback(
    (participantId: string) => failed.get(participantId) ?? null,
    [failed],
  );

  return { sheet, statusOf, punctualOf, errorOf, mark, markPunctual };
}
