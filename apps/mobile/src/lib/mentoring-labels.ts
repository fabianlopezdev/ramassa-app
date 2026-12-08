/**
 * The mentoring labels, shared by the player's request list, a request's detail
 * (X5) and the staff mentoring queue: the translation key of each topic and
 * status, and the player's preferred slot as she chose it.
 */
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import type { MentoringRequest } from '@ramassa/shared/mentoring';

// The keys live in the shared module, so the participant timeline names a
// topic and a status with the same words as the queue (RAPP-998).
export { MENTORING_STATUS_KEYS, MENTORING_TOPIC_KEYS } from '@ramassa/shared/mentoring';

/**
 * Her preferred day and time, or null without a preferred day. Both are wall
 * values she picked: the day is read at Madrid noon and the time in UTC, so no
 * device time zone moves either.
 */
export function preferredSlotParts(
  request: Pick<MentoringRequest, 'preferredDate' | 'preferredTime'>,
  locale: string,
): { readonly date: string; readonly time: string | null } | null {
  if (request.preferredDate === null) return null;
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeZone: MADRID_TIME_ZONE,
  }).format(new Date(`${request.preferredDate}T12:00:00Z`));
  if (request.preferredTime === null) return { date, time: null };
  const time = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(new Date(`1970-01-01T${request.preferredTime}Z`));
  return { date, time };
}
