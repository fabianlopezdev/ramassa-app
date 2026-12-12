import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';

/**
 * A session's day and start time in the reader's language, at the club's
 * clock: the format the activity's page uses ("14 des. 2026, 18:00"). The
 * attendance sheet's header and the activity's list of sessions share it
 * (RAPP-1064, RAPP-1065).
 */
export function sessionStartFormatter(language: string | undefined): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(language ?? DEFAULT_LANGUAGE, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: MADRID_TIME_ZONE,
  });
}
