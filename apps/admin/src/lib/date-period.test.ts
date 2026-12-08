import { describe, expect, test } from 'bun:test';
import {
  FIRST_USABLE_YEAR,
  isCompleteDate,
  isReversedPeriod,
  isUsableOpenPeriod,
  isUsablePeriod,
} from './date-period';

describe('isCompleteDate', () => {
  test('a whole date from the first usable year on is complete', () => {
    expect(isCompleteDate('2026-03-01')).toBe(true);
    expect(isCompleteDate(`${FIRST_USABLE_YEAR}-01-01`)).toBe(true);
  });

  test('a year still being typed is not complete', () => {
    for (const value of ['0002-03-01', '0020-03-01', '0202-03-01', '1999-12-31']) {
      expect(isCompleteDate(value)).toBe(false);
    }
  });

  test('an empty or partial value is not complete', () => {
    expect(isCompleteDate('')).toBe(false);
    expect(isCompleteDate('2026-03')).toBe(false);
  });
});

describe('isUsablePeriod', () => {
  test('two complete dates in order are usable, the same day included', () => {
    expect(isUsablePeriod('2026-03-01', '2026-03-31')).toBe(true);
    expect(isUsablePeriod('2026-03-01', '2026-03-01')).toBe(true);
  });

  test('a reversed or unfinished period is not', () => {
    expect(isUsablePeriod('2026-04-01', '2026-03-31')).toBe(false);
    expect(isUsablePeriod('0002-03-01', '2026-03-31')).toBe(false);
    expect(isUsablePeriod('', '2026-03-31')).toBe(false);
  });
});

describe('isReversedPeriod', () => {
  test('only two complete dates with the start after the end are reversed', () => {
    expect(isReversedPeriod('2026-04-01', '2026-03-31')).toBe(true);
    expect(isReversedPeriod('2026-03-01', '2026-03-31')).toBe(false);
    expect(isReversedPeriod('2026-04-01', '')).toBe(false);
    expect(isReversedPeriod('2026-04-01', '0002-03-31')).toBe(false);
  });
});

describe('isUsableOpenPeriod', () => {
  test('empty ends are open bounds', () => {
    expect(isUsableOpenPeriod('', '')).toBe(true);
    expect(isUsableOpenPeriod('2026-03-01', '')).toBe(true);
    expect(isUsableOpenPeriod('', '2026-03-31')).toBe(true);
  });

  test('a year still being typed or a reversed period is not usable', () => {
    expect(isUsableOpenPeriod('0002-03-01', '')).toBe(false);
    expect(isUsableOpenPeriod('', '0202-03-31')).toBe(false);
    expect(isUsableOpenPeriod('2026-04-01', '2026-03-31')).toBe(false);
  });
});
