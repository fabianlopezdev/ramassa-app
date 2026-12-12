import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';

/**
 * A session's day and start time in the reader's language, at the club's
 * clock: the format the activity's page uses ("14 des. 2026, 18:00"). The
 * attendance sheet's header shares it (RAPP-1065).
 */
export function sessionStartFormatter(language: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(language ?? DEFAULT_LANGUAGE, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: MADRID_TIME_ZONE,
  });
}

const yearFormatter = new Intl.DateTimeFormat('en', {
  year: 'numeric',
  timeZone: MADRID_TIME_ZONE,
});

/**
 * A session's start for a row of sessions, short enough for one line
 * (RAPP-1064): the weekday, day, month and time in this year ("dj, 10 des.,
 * 17:00"); a session of another year gives its year in place of the weekday
 * ("10 des. 2025, 17:00").
 */
export function formatSessionDay(
  startsAt: string,
  language: string | undefined,
  now = new Date(),
): string {
  const start = new Date(startsAt);
  const isThisYear = yearFormatter.format(start) === yearFormatter.format(now);
  return new Intl.DateTimeFormat(language ?? DEFAULT_LANGUAGE, {
    ...(isThisYear ? { weekday: 'short' } : { year: 'numeric' }),
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: MADRID_TIME_ZONE,
  }).format(start);
}

/**
 * A session's marked count, as one unbreakable piece ("3/11"): word joiners
 * keep a line from breaking at the slash.
 */
export function formatMarkedCount(marked: number, expected: number): string {
  return `${marked}⁠/⁠${expected}`;
}
