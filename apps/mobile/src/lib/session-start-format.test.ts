import { expect, test } from 'bun:test';
import { sessionStartFormatter } from './session-start-format';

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
