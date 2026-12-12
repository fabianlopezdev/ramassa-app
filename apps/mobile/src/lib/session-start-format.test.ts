import { describe, expect, test } from 'bun:test';
import { formatMarkedCount, formatSessionDay, sessionStartFormatter } from './session-start-format';

test("a session's start reads in the reader's language at the club's clock", () => {
  // 18:00 in Madrid on 14 December 2026 (UTC+1).
  const startsAt = new Date('2026-12-14T17:00:00Z');
  const catalan = sessionStartFormatter('ca').format(startsAt);
  expect(catalan).toContain('2026');
  expect(catalan).toContain('18:00');
  expect(catalan).toContain('14');
  expect(sessionStartFormatter('en').format(startsAt)).toContain('Dec');
  expect(sessionStartFormatter(undefined).format(startsAt)).toBe(catalan);
});

describe('formatSessionDay', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  test('this year: weekday, day, month and time, without the year', () => {
    const day = formatSessionDay('2026-12-10T16:00:00Z', 'ca', now);
    expect(day).toContain('dj');
    expect(day).toContain('10');
    expect(day).toContain('17:00');
    expect(day).not.toContain('2026');
  });

  test('another year: its year in place of the weekday', () => {
    const day = formatSessionDay('2025-12-11T16:00:00Z', 'ca', now);
    expect(day).toContain('2025');
    expect(day).not.toContain('dj');
  });

  test("the year is the club's: a session at 00:30 on 1 January in Madrid is in the new year", () => {
    const newYearsEve = new Date('2026-12-31T22:00:00Z');
    expect(formatSessionDay('2026-12-31T23:30:00Z', 'ca', newYearsEve)).toContain('2027');
  });
});

test('the marked count never breaks at its slash', () => {
  expect(formatMarkedCount(0, 11)).toBe('0⁠/⁠11');
});
