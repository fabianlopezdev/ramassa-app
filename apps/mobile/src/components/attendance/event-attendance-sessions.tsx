/**
 * The attendance of one activity's sessions on its page (RAPP-1064), past ones
 * included, as the dashboard's Assistència opens them from an activity
 * (RAPP-1033). Each session shows its marked count and the state of its list,
 * in the dashboard's words, and opens the same sheet Avui opens. Only for who
 * may mark attendance.
 */
import { AttendanceOccurrenceRow } from '@/components/attendance/attendance-occurrence-row';
import { FailureNotice } from '@/components/error-code-line';
import { SectionTitle } from '@/components/layout/screen-section';
import { useEventAttendanceSessions } from '@/lib/attendance';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import type { AttendanceOverviewState } from '@ramassa/shared/attendance';
import { getErrorMessageKey, toAppError } from '@ramassa/shared/errors';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';

const STATE_KEYS: Record<
  AttendanceOverviewState,
  'stateEmpty' | 'stateInProgress' | 'stateComplete'
> = {
  empty: 'stateEmpty',
  in_progress: 'stateInProgress',
  complete: 'stateComplete',
};

export function EventAttendanceSessions({ eventId }: { readonly eventId: string }) {
  const { t, i18n } = useTranslation('attendance');
  const { t: tNav } = useTranslation('nav');
  const { t: tErrors } = useTranslation('errors');
  const languageFontClass = useLanguageFontClass();
  const { push } = useRouter();
  const sessions = useEventAttendanceSessions(eventId);
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: MADRID_TIME_ZONE,
      }),
    [i18n.resolvedLanguage],
  );
  const open = useCallback((id: string) => push(`/attendance/${id}`), [push]);

  if (sessions.isError) {
    const code = toAppError(sessions.error).code;
    return (
      <View className="gap-md" testID="event-attendance-sessions">
        <SectionTitle title={tNav('staff.attendance')} />
        <FailureNotice code={code} message={tErrors(getErrorMessageKey(code))} />
      </View>
    );
  }
  if (sessions.data === undefined || sessions.data.length === 0) return null;
  return (
    <View className="gap-md" testID="event-attendance-sessions">
      <SectionTitle title={tNav('staff.attendance')} />
      <View className="gap-md">
        {sessions.data.map((session) => {
          const title = format.format(new Date(session.starts_at));
          return (
            <AttendanceOccurrenceRow
              key={session.occurrence_id}
              id={session.occurrence_id}
              title={title}
              detail={`${t(STATE_KEYS[session.state])} · ${session.marked_count} / ${session.expected_count}`}
              accessibilityLabel={t('openSheet', { title })}
              languageFontClass={languageFontClass}
              onOpen={open}
            />
          );
        })}
      </View>
    </View>
  );
}
