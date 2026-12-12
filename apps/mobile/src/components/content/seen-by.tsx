/**
 * Who has opened an avís (RAPP-1048), a story or a forum post (RAPP-1059), on
 * the team's phone: how many of the players it reached have opened it, what
 * "seen" means, and the players who have not, each with a button that opens
 * the chat with her. The same answer the dashboard shows, laid out in the
 * thing's screen for touch. Asked only once the thing has reached players;
 * the database checks the permission.
 */
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { continuousCorners } from '@/lib/continuous-corners';
import { useOpenPlayerChat, useSeenBy } from '@/lib/seen-by';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';
import { toAppError } from '@ramassa/shared/errors';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';
import {
  hasSeenByAudience,
  isPublishedBeforeSeenRecord,
  SEEN_BY_TEXT_KEYS,
  type SeenByKind,
} from '@ramassa/shared/seen-by';

export function SeenBy({
  kind,
  itemId,
  publishedAt,
  hasReachedPlayers,
}: {
  readonly kind: SeenByKind;
  readonly itemId: string;
  readonly publishedAt: string | null;
  /** Published or expired: a draft or a scheduled thing has reached nobody. */
  readonly hasReachedPlayers: boolean;
}) {
  const { t, i18n } = useTranslation('announcements');
  const { t: tMessaging } = useTranslation('messaging');
  const { t: tErrors } = useTranslation('errors');
  const fontClass = useLanguageFontClass();
  const { push } = useRouter();
  const canOpenChat = useAccountAccess().permissions.has('messages.inbox');
  const seenBy = useSeenBy(kind, itemId, hasReachedPlayers);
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
  // Nobody counted it reached: no "0 of 0" card (RAPP-1067).
  if (!hasSeenByAudience(data)) return null;
  const texts = SEEN_BY_TEXT_KEYS[kind];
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
      testID="seen-by"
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
          {since === null ? t(texts.meaning) : `${t(texts.meaning)} ${since}`}
        </Text>
      </View>
      {data.notSeen.length === 0 ? null : (
        <View className="gap-xs">
          <Text className={`text-start text-sm font-semibold text-neutral-700 ${fontClass}`}>
            {t(texts.notSeenTitle)}
          </Text>
          {data.notSeen.map((player) => (
            <View
              key={player.participantId}
              testID={`not-seen-${player.participantId}`}
              className="min-h-11 flex-row items-center justify-between gap-sm border-t border-neutral-100 py-xs"
            >
              <Text className={`flex-1 text-start text-md text-neutral-900 ${fontClass}`}>
                {player.fullName}
              </Text>
              {canOpenChat ? (
                <RaisedActionButton
                  testID={`not-seen-chat-${player.participantId}`}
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
