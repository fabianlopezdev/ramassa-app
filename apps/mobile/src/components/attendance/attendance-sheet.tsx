import {
  AnnouncementEmptyState,
  AnnouncementFeedError,
  AnnouncementFeedSkeleton,
} from '@/components/announcements/feed-states';
import { AttendanceListSheet } from '@/components/attendance/attendance-list-sheet';
import {
  AttendanceRow,
  attendanceStatusKey,
  attendanceSyncKey,
} from '@/components/attendance/attendance-row';
import { useAttendanceMarker, useAttendanceSheet } from '@/lib/attendance';
import { attendanceSheetItems, type AttendanceSheetItem } from '@/lib/attendance-sheet-items';
import { isNetworkStateOnline } from '@/lib/network-status';
import { canOpenParticipantCard, participantCardHref } from '@/lib/participant-segments';
import { sessionStartFormatter } from '@/lib/session-start-format';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { useNetworkState } from 'expo-network';
import { useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { nextAttendanceStatus, type AttendanceParticipant } from '@ramassa/shared/attendance';
import { toAppError } from '@ramassa/shared/errors';
import { resolveLocalizedText, useLanguage } from '@ramassa/shared/i18n';
import { tokens } from '@ramassa/shared/tokens';

const EMPTY_PARTICIPANTS: readonly AttendanceParticipant[] = [];
const listContentStyle = {
  paddingTop: tokens.spacing.sm,
  paddingBottom: tokens.spacing['3xl'],
} as const;
const keyExtractor = (item: AttendanceSheetItem) => item.key;
const itemType = (item: AttendanceSheetItem) => item.kind;

/**
 * A session's attendance sheet (RAPP-245 made it a pane): a screen of its own
 * on a phone, where the native header goes back (RAPP-815), and the right half
 * of Today on a tablet, where the list stays beside it.
 */
export function AttendanceSheet({ occurrenceId: id }: { readonly occurrenceId: string }) {
  const { t, i18n } = useTranslation('attendance');
  const { language } = useLanguage();
  const languageFontClass = useLanguageFontClass();
  const networkState = useNetworkState();
  const isOffline = !isNetworkStateOnline(networkState);
  const { data, isPending, isError, error, refetch } = useAttendanceSheet(id);
  const { mark, markPunctual, pendingMarks, syncStateFor, rejectionFor, retryMark, discardMark } =
    useAttendanceMarker(id);
  const participants = data?.participants ?? EMPTY_PARTICIPANTS;
  const items = useMemo(() => attendanceSheetItems(participants), [participants]);
  // The session's day and start, as the activity's page writes them (RAPP-1065).
  const startsAt = useMemo(() => {
    if (data === undefined) return '';
    return sessionStartFormatter(i18n.resolvedLanguage).format(new Date(data.occurrence.starts_at));
  }, [data, i18n.resolvedLanguage]);
  const { push } = useRouter();
  const { permissions } = useAccountAccess();
  const mayOpenCard = canOpenParticipantCard(permissions);
  // The session's list to share (RAPP-1033), for those who may export attendance.
  const mayShareList = permissions.has('export.attendance');
  const openCard = useCallback((playerId: string) => push(participantCardHref(playerId)), [push]);
  const title =
    data === undefined
      ? ''
      : (resolveLocalizedText(data.event.title, language)?.text ?? data.event.title.ca);
  const { marked, punctual, notPunctual } = useMemo(() => {
    const counts = { marked: 0, punctual: 0, notPunctual: 0 };
    for (const participant of participants) {
      if (participant.mark !== null) counts.marked += 1;
      if (participant.mark?.status !== 'present') continue;
      if (participant.mark.punctual === true) counts.punctual += 1;
      if (participant.mark.punctual === false) counts.notPunctual += 1;
    }
    return counts;
  }, [participants]);
  const renderItem = useCallback(
    ({ item: sheetItem }: ListRenderItemInfo<AttendanceSheetItem>) => {
      if (sheetItem.kind === 'heading') {
        return (
          <Text
            accessibilityRole="header"
            className={`px-lg pb-sm pt-md text-start text-sm font-bold text-neutral-700 ${languageFontClass}`}
          >
            {t(sheetItem.group)}
          </Text>
        );
      }
      const item = sheetItem.participant;
      const status = item.mark?.status ?? null;
      const syncState = syncStateFor(item.id);
      const name = `${item.first_name} ${item.last_name}`;
      const statusLabel = t(attendanceStatusKey(status));
      const nextLabel = t(attendanceStatusKey(nextAttendanceStatus(status)));
      return (
        <AttendanceRow
          playerId={item.id}
          name={name}
          status={status}
          markedAt={item.mark?.marked_at ?? null}
          syncState={syncState}
          accessibilityLabel={t('tapAction', { name, current: statusLabel, next: nextLabel })}
          statusLabel={statusLabel}
          syncLabel={t(attendanceSyncKey(syncState, rejectionFor(item.id)))}
          languageFontClass={languageFontClass}
          retryLabel={t('syncRetryAction')}
          discardLabel={t('syncDiscardAction')}
          onRetry={retryMark}
          onDiscard={discardMark}
          onOpenCard={mayOpenCard ? openCard : undefined}
          openCardLabel={t('openParticipantCard', { name })}
          onMark={mark}
          punctual={status === 'present' ? (item.mark?.punctual ?? null) : null}
          punctualLabel={t('statusPunctual')}
          notPunctualLabel={t('statusNotPunctual')}
          punctualityGroupLabel={t('punctualRowLabel', { name })}
          onMarkPunctual={markPunctual}
        />
      );
    },
    [
      discardMark,
      languageFontClass,
      mark,
      markPunctual,
      mayOpenCard,
      openCard,
      rejectionFor,
      retryMark,
      syncStateFor,
      t,
    ],
  );
  const handleRetry = useCallback(() => void refetch(), [refetch]);

  if (isPending) return <AnnouncementFeedSkeleton accessibilityLabel={t('loading')} />;
  if (isError) {
    return (
      <AnnouncementFeedError
        message={t('loadFailed')}
        retryLabel={t('retry')}
        code={toAppError(error).code}
        languageFontClass={languageFontClass}
        onRetry={handleRetry}
      />
    );
  }

  return (
    // The native header already sits under the status bar, so the top inset
    // is not added again: that doubled band was the empty space above the
    // title (RAPP-1065).
    <SafeAreaView className="flex-1 bg-white" edges={['left', 'right']}>
      <View className="gap-md border-b border-neutral-200 bg-neutral-50 px-lg pb-md pt-lg">
        <View className="gap-xs">
          <Text
            accessibilityRole="header"
            className={`text-start text-2xl font-bold text-neutral-900 ${languageFontClass}`}
          >
            {title}
          </Text>
          <Text
            testID="attendance-session-start"
            className={`text-start text-md tabular-nums text-neutral-700 ${languageFontClass}`}
          >
            {startsAt}
          </Text>
          <Text
            className={`text-start text-md font-semibold tabular-nums text-neutral-700 ${languageFontClass}`}
          >
            {t('summary', { marked, expected: participants.length })}
          </Text>
          {/* The punctuality figures (RAPP-1032), always on their line. */}
          <Text
            testID="attendance-punctuality-summary"
            className={`text-start text-sm tabular-nums text-neutral-700 ${languageFontClass}`}
          >
            {`${t('statusPunctual')}: ${punctual} · ${t('statusNotPunctual')}: ${notPunctual}`}
          </Text>
        </View>
        {mayShareList && data !== undefined && participants.length > 0 ? (
          <AttendanceListSheet
            occurrenceId={id}
            fileDate={data.occurrence.starts_at.slice(0, 10)}
          />
        ) : null}
        {/* The shell banner says the phone is offline (RAPP-807); this says
            what happens to the marks. */}
        {isOffline ? (
          <Text
            testID="attendance-offline-queued"
            accessibilityRole="alert"
            className={`text-start text-sm text-neutral-700 ${languageFontClass}`}
          >
            {t('offlineQueued')}
          </Text>
        ) : null}
      </View>
      {participants.length === 0 ? (
        <AnnouncementEmptyState
          title={t('noParticipantsTitle')}
          body={t('noParticipantsBody')}
          languageFontClass={languageFontClass}
        />
      ) : (
        <FlashList
          accessibilityRole="list"
          accessibilityLabel={t('participantListLabel')}
          data={items}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          getItemType={itemType}
          extraData={pendingMarks}
          contentContainerStyle={listContentStyle}
          contentInsetAdjustmentBehavior="automatic"
        />
      )}
    </SafeAreaView>
  );
}
