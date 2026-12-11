import { describe, expect, test } from 'bun:test';
import {
  createAttendanceOutbox,
  nextAttendanceOutboxMark,
  type AttendanceOutboxStorage,
} from './attendance-outbox';

function memoryStorage(): AttendanceOutboxStorage {
  const values = new Map<string, string>();
  return {
    getString: (key) => values.get(key),
    set: (key, value) => void values.set(key, value),
    remove: (key) => values.delete(key),
  };
}

describe('attendance outbox persistence', () => {
  test('a punctuality tap survives a restart, and older entries without one still load (RAPP-1032)', () => {
    const storage = memoryStorage();
    const beforeRestart = createAttendanceOutbox(storage, 'coach-1');
    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
      punctual: false,
    });
    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-2',
      status: 'present',
      markedAt: '2026-08-09T09:00:01.000Z',
    });

    const afterRestart = createAttendanceOutbox(storage, 'coach-1').list();
    expect(afterRestart.map((entry) => [entry.playerId, entry.punctual])).toEqual([
      ['player-1', false],
      ['player-2', undefined],
    ]);
  });

  test('a mark survives reconstruction after an app restart', () => {
    const storage = memoryStorage();
    const beforeRestart = createAttendanceOutbox(storage, 'coach-1');

    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });

    const afterRestart = createAttendanceOutbox(storage, 'coach-1');
    expect(afterRestart.list()).toEqual([
      {
        id: 'coach-1:occurrence-1:player-1',
        ownerId: 'coach-1',
        occurrenceId: 'occurrence-1',
        playerId: 'player-1',
        status: 'present',
        markedAt: '2026-08-09T09:00:00.000Z',
        attemptCount: 0,
        retryAt: null,
        rejection: null,
      },
    ]);
  });

  test('multiple airplane-mode marks survive restart and all drain after reconnect', async () => {
    const storage = memoryStorage();
    const beforeRestart = createAttendanceOutbox(storage, 'coach-1');
    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-2',
      status: 'absent',
      markedAt: '2026-08-09T09:00:01.000Z',
    });
    beforeRestart.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-3',
      status: 'excused',
      markedAt: '2026-08-09T09:00:02.000Z',
    });

    const afterRestart = createAttendanceOutbox(storage, 'coach-1');
    const sent: string[] = [];
    const result = await afterRestart.drain(async (entry) => {
      sent.push(`${entry.playerId}:${entry.status}`);
    });

    expect(sent).toEqual(['player-1:present', 'player-2:absent', 'player-3:excused']);
    expect(result).toEqual({ sent: 3, failed: 0, rejected: 0, nextRetryAt: null });
    expect(afterRestart.list()).toEqual([]);
  });

  test('a second tap replaces the pending mark for the same participant', () => {
    const outbox = createAttendanceOutbox(memoryStorage(), 'coach-1');
    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'absent',
      markedAt: '2026-08-09T09:00:01.000Z',
    });

    expect(outbox.list()).toHaveLength(1);
    expect(outbox.list()[0]).toMatchObject({
      status: 'absent',
      markedAt: '2026-08-09T09:00:01.000Z',
    });
  });

  test('a rapid second tap advances from the persisted pending mark', () => {
    const outbox = createAttendanceOutbox(memoryStorage(), 'coach-1');
    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });

    expect(
      nextAttendanceOutboxMark(outbox.list()[0], null, null, new Date('2026-08-09T09:00:00.000Z')),
    ).toEqual({
      status: 'absent',
      markedAt: '2026-08-09T09:00:00.001Z',
    });
  });

  test('draining sends a pending mark and removes it only after success', async () => {
    const outbox = createAttendanceOutbox(memoryStorage(), 'coach-1');
    const pending = outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'excused',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    const sent: unknown[] = [];

    const result = await outbox.drain(async (mark) => {
      sent.push(mark);
    });

    expect(sent).toEqual([pending]);
    expect(result).toEqual({ sent: 1, failed: 0, rejected: 0, nextRetryAt: null });
    expect(outbox.list()).toEqual([]);
  });

  test('an older in-flight send never removes a newer tap for the same participant', async () => {
    const outbox = createAttendanceOutbox(memoryStorage(), 'coach-1');
    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    let releaseSend!: () => void;
    const sending = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const drain = outbox.drain(async () => sending);

    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'absent',
      markedAt: '2026-08-09T09:00:01.000Z',
    });
    releaseSend();
    await drain;

    expect(outbox.list()).toHaveLength(1);
    expect(outbox.list()[0]).toMatchObject({
      status: 'absent',
      markedAt: '2026-08-09T09:00:01.000Z',
    });
  });

  test('serializes simultaneous drains created for the same owner and storage', async () => {
    const storage = memoryStorage();
    const firstWorker = createAttendanceOutbox(storage, 'coach-1');
    const secondWorker = createAttendanceOutbox(storage, 'coach-1');
    firstWorker.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    let releaseSend!: () => void;
    const sending = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    let sends = 0;
    const send = async () => {
      sends += 1;
      await sending;
    };

    const firstDrain = firstWorker.drain(send);
    const secondDrain = secondWorker.drain(send);
    await Promise.resolve();
    expect(sends).toBe(1);

    releaseSend();
    await Promise.all([firstDrain, secondDrain]);
    expect(sends).toBe(1);
    expect(firstWorker.list()).toEqual([]);
  });

  test('a failed send stays queued and retries after its persisted backoff', async () => {
    const outbox = createAttendanceOutbox(memoryStorage(), 'coach-1');
    outbox.enqueue({
      occurrenceId: 'occurrence-1',
      playerId: 'player-1',
      status: 'present',
      markedAt: '2026-08-09T09:00:00.000Z',
    });
    let attempts = 0;
    const send = async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('radio unavailable');
    };

    const failed = await outbox.drain(send, new Date('2026-08-09T09:00:10.000Z'));
    expect(failed).toEqual({
      sent: 0,
      failed: 1,
      rejected: 0,
      nextRetryAt: '2026-08-09T09:00:11.000Z',
    });
    expect(outbox.list()[0]).toMatchObject({
      attemptCount: 1,
      retryAt: '2026-08-09T09:00:11.000Z',
      rejection: null,
    });

    const tooEarly = await outbox.drain(send, new Date('2026-08-09T09:00:10.500Z'));
    expect(tooEarly.nextRetryAt).toBe('2026-08-09T09:00:11.000Z');
    expect(attempts).toBe(1);

    const retried = await outbox.drain(send, new Date('2026-08-09T09:00:11.000Z'));
    expect(retried).toEqual({ sent: 1, failed: 0, rejected: 0, nextRetryAt: null });
    expect(outbox.list()).toEqual([]);
  });
});
