/**
 * Who has opened an avís, on the team's phone (RAPP-1048): how many of the
 * players it was sent to have opened it, what "seen" means, and the players
 * who have not, each with a button that opens the chat with her. The same
 * answer the dashboard shows, laid out in the avís screen for touch. Asked
 * only once the avís has reached players; the database checks the permission.
 */
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { useAnnouncementSeenBy, useOpenPlayerChat } from '@/lib/content-announcements';
import { continuousCorners } from '@/lib/continuous-corners';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { isPublishedBeforeSeenRecord } from '@ramassa/shared/announcements';
import { toAppError } from '@ramassa/shared/errors';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';

export function AnnouncementSeenBy({
  announcementId,
  publishedAt,
  hasReachedPlayers,
}: {
  readonly announcementId: string;
  readonly publishedAt: string | null;
  /** Published or expired: a draft or a scheduled avís has reached nobody. */
  readonly hasReachedPlayers: boolean;
}) {
  const { t, i18n } = useTranslation('announcements');
  const { t: tMessaging } = useTranslation('messaging');
  const { t: tErrors } = useTranslation('errors');
  const fontClass = useLanguageFontClass();
  const { push } = useRouter();
  const canOpenChat = useAccountAccess().permissions.has('messages.inbox');
  const seenBy = useAnnouncementSeenBy(announcementId, hasReachedPlayers);
  const openChat = useOpenPlayerChat();
  const [busyId, setBusyId] = useState<string | null>(null);

  if (!hasReachedPlayers || seenBy.isPending) return null;
  if (seenBy.isError) {
    return (
      <Text
        accessibilityLiveRegion="polite"
        className={`text-start text-sm text-error ${fontClass}`}
      >
        {tErrors(toAppError(seenBy.error).code)}
      </Text>
    );
  }

  const data = seenBy.data;
  const since = isPublishedBeforeSeenRecord(publishedAt, data.since)
    ? t('seenBySince', {
        date: new Intl.DateTimeFormat(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE, {
          dateStyle: 'long',
          timeZone: MADRID_TIME_ZONE,
        }).format(new Date(data.since)),
      })
    : null;
  const open = (participantId: string) => {
    setBusyId(participantId);
    openChat.mutate(participantId, {
      onSuccess: (conversationId) => push(`/messages/${conversationId}` as Href),
      onSettled: () => setBusyId(null),
    });
  };

  return (
    <View
      style={continuousCorners}
      testID="announcement-seen-by"
      className="gap-sm rounded-md border border-neutral-200 bg-white p-md"
    >
      <View className="gap-xs">
        <Text
          accessibilityRole="header"
          className={`text-start text-lg font-bold text-neutral-900 ${fontClass}`}
        >
          {t('seenByCount', { seen: data.seenCount, total: data.audienceCount })}
        </Text>
        <Text className={`text-start text-sm text-neutral-500 ${fontClass}`}>
          {since === null ? t('seenByMeaning') : `${t('seenByMeaning')} ${since}`}
        </Text>
      </View>
      {data.notSeen.length === 0 ? null : (
        <View className="gap-xs">
          <Text className={`text-start text-sm font-semibold text-neutral-700 ${fontClass}`}>
            {t('notSeenTitle')}
          </Text>
          {data.notSeen.map((player) => (
            <View
              key={player.participantId}
              testID={`announcement-not-seen-${player.participantId}`}
              className="min-h-11 flex-row items-center justify-between gap-sm border-t border-neutral-100 py-xs"
            >
              <Text className={`flex-1 text-start text-md text-neutral-900 ${fontClass}`}>
                {player.fullName}
              </Text>
              {canOpenChat ? (
                <RaisedActionButton
                  testID={`announcement-not-seen-chat-${player.participantId}`}
                  size="fit"
                  label={t('openChat')}
                  accessibilityLabel={tMessaging('conversationWith', { name: player.fullName })}
                  onPress={() => open(player.participantId)}
                  isDisabled={busyId !== null}
                />
              ) : null}
            </View>
          ))}
        </View>
      )}
      {openChat.isError ? (
        <Text
          accessibilityLiveRegion="polite"
          className={`text-start text-sm text-error ${fontClass}`}
        >
          {tErrors(toAppError(openChat.error).code)}
        </Text>
      ) : null}
    </View>
  );
}
