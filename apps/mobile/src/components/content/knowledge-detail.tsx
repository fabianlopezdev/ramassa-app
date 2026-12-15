/**
 * One knowledge resource for the team (RAPP-343): its status, type, category
 * and author, the blocks as a player reads them or a document's file to open
 * (RAPP-1039), a story's photos and its
 * recorded publication consent, and the reviewer's note. Edit opens the block
 * editor. A story's whole review sits here (RAPP-801): Start review, then
 * Publish, Request changes and Decline with the note to her. Deleting is for `knowledge.publish` holders, as the database
 * requires, and asks first. A screen of its own on a phone; the right half of
 * the list on a tablet.
 */
import {
  AnnouncementEmptyState,
  AnnouncementFeedError,
  AnnouncementFeedSkeleton,
} from '@/components/announcements/feed-states';
import { SeenBy } from '@/components/content/seen-by';
import { FailureNotice } from '@/components/error-code-line';
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { KnowledgeFileButton } from '@/components/knowledge/knowledge-file-button';
import { PlayerStructuredContent } from '@/components/knowledge/player-structured-content';
import { screenContentClassName } from '@/components/layout/screen-spacing';
import { PressableScale } from '@/components/motion/pressable-scale';
import { PreviewItemAsPlayer } from '@/components/preview/preview-as-player';
import { useContentKnowledgeArticle, useKnowledgeActions } from '@/lib/content-knowledge';
import { composeContinuousViewStyle, continuousCorners } from '@/lib/continuous-corners';
import { playHaptic } from '@/lib/haptics/haptics';
import { resolveMediaImageSource } from '@/lib/media-source';
import { mobileClientEnv } from '@/lib/supabase';
import { useAccountAccess } from '@/lib/use-account-access';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { isContentVisible } from '@ramassa/shared/announcements';
import { useAuth } from '@ramassa/shared/auth';
import { getErrorMessageKey, toAppError } from '@ramassa/shared/errors';
import { DEFAULT_LANGUAGE, LANGUAGE_NATIVE_NAMES, useLanguage } from '@ramassa/shared/i18n';
import { knowledgeArticleFile, resolveLocalizedKnowledgeBlocks } from '@ramassa/shared/knowledge';
import { tokens } from '@ramassa/shared/tokens';
import { knowledgeStatusKey, knowledgeTitle, knowledgeTypeKey } from './knowledge-labels';
import { StoryReviewActions } from './story-review-actions';

const styles = StyleSheet.create({
  imageFrame: { width: '100%', height: tokens.contentWidth.form / 2 },
  image: { width: '100%', height: '100%' },
});
const imageFrameStyle = composeContinuousViewStyle(styles.imageFrame);

export function KnowledgeDetail({
  articleId,
  onDeleted,
}: {
  readonly articleId: string;
  readonly onDeleted: () => void;
}) {
  const { t, i18n } = useTranslation('knowledge');
  const { t: tProfile } = useTranslation('profile');
  const { t: tAnnouncements } = useTranslation('announcements');
  const { t: tErrors } = useTranslation('errors');
  const fontClass = useLanguageFontClass();
  const { language } = useLanguage();
  const canPublish = useAccountAccess().permissions.has('knowledge.publish');
  const { session } = useAuth();
  const { push } = useRouter();
  const article = useContentKnowledgeArticle(articleId);
  const { remove } = useKnowledgeActions();
  const format = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    [i18n.resolvedLanguage],
  );

  if (article.isPending) return <AnnouncementFeedSkeleton accessibilityLabel={t('title')} />;
  if (article.isError) {
    return (
      <AnnouncementFeedError
        message={t('playerLoadFailed')}
        retryLabel={tErrors('retry')}
        code={toAppError(article.error).code}
        languageFontClass={fontClass}
        onRetry={() => void article.refetch()}
        isLoading={article.isFetching}
      />
    );
  }
  const data = article.data;
  if (data === undefined) {
    return (
      <AnnouncementEmptyState title={t('playerLoadFailed')} body="" languageFontClass={fontClass} />
    );
  }

  const title = knowledgeTitle(data);
  const blocks = resolveLocalizedKnowledgeBlocks(data.body, data.submission_language ?? 'ca');
  // The file she would open as a player in her language (RAPP-1076).
  const file = knowledgeArticleFile(data, language);
  const failure = remove.error;
  const confirmDelete = () => {
    const done = () =>
      remove.mutate(data.id, {
        onSuccess: () => {
          playHaptic('success');
          onDeleted();
        },
      });
    // The web build has no native alert, so it asks through the browser.
    if (Platform.OS === 'web') {
      if (window.confirm(t('deleteConfirm'))) done();
      return;
    }
    Alert.alert(t('deleteConfirm'), title, [
      { text: tProfile('cancelAction'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: done },
    ]);
  };

  return (
    <ScrollView contentContainerClassName={screenContentClassName} testID="knowledge-detail">
      <View className="gap-xs">
        <Text
          accessibilityRole="header"
          className={`text-start text-2xl font-bold text-neutral-900 ${fontClass}`}
        >
          {title || t('contentUnavailable')}
        </Text>
        <Text
          testID="knowledge-detail-status"
          className={`text-start text-sm font-semibold text-neutral-700 ${fontClass}`}
        >
          {t(knowledgeStatusKey(data))}
        </Text>
        <Text className={`text-start text-sm text-neutral-600 ${fontClass}`}>
          {[
            data.category.name.ca,
            t(knowledgeTypeKey(data)),
            data.author_first_name === null
              ? null
              : t('participantAttribution', { name: data.author_first_name }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      </View>
      <View className="flex-row flex-wrap gap-sm">
        <PressableScale
          testID="knowledge-edit"
          accessibilityRole="button"
          accessibilityLabel={t('editTitle')}
          onPress={() => push(`/content-knowledge-edit/${data.id}` as Href)}
          haptic="tapLight"
          style={continuousCorners}
          className="min-h-recommended items-center justify-center rounded-md bg-primary px-lg"
        >
          <Text className={`text-center text-md font-bold text-white ${fontClass}`}>
            {tAnnouncements('editAction')}
          </Text>
        </PressableScale>
        {canPublish ? (
          <RaisedActionButton
            testID="knowledge-delete"
            tone="danger"
            label={t('delete')}
            onPress={confirmDelete}
            isDisabled={remove.isPending}
          />
        ) : null}
      </View>
      <StoryReviewActions key={`${data.id}-${data.story_status ?? ''}`} article={data} />
      <PreviewItemAsPlayer
        target={`/knowledge/${data.id}`}
        isVisibleToPlayers={isContentVisible({
          status: data.is_published ? 'published' : 'draft',
          publishedAt: data.published_at,
          expiresAt: data.expires_at,
        })}
      />
      {data.content_type === 'participant_story' ? (
        <SeenBy
          kind="story"
          itemId={data.id}
          publishedAt={data.published_at}
          hasReachedPlayers={
            data.is_published &&
            data.published_at !== null &&
            new Date(data.published_at).getTime() <= Date.now()
          }
        />
      ) : null}
      {failure === null ? null : (
        <FailureNotice
          code={toAppError(failure).code}
          message={tErrors(getErrorMessageKey(toAppError(failure).code))}
        />
      )}
      {data.reviewer_note === null || data.story_status === 'in_review' ? null : (
        <View
          style={continuousCorners}
          className="gap-xs rounded-md border border-neutral-200 bg-white p-md"
        >
          <Text className={`text-start text-sm text-neutral-500 ${fontClass}`}>
            {t('reviewerNote')}
          </Text>
          <Text selectable className={`text-start text-md text-neutral-900 ${fontClass}`}>
            {data.reviewer_note}
          </Text>
        </View>
      )}
      {data.content_type === 'participant_story' && data.publication_consent === true ? (
        <View
          testID="knowledge-detail-consent"
          style={continuousCorners}
          className="gap-xs rounded-md border border-neutral-200 bg-neutral-50 p-md"
        >
          <Text className={`text-start text-md font-semibold text-neutral-900 ${fontClass}`}>
            {t('consentRecorded')}
          </Text>
          <Text className={`text-start text-sm text-neutral-700 ${fontClass}`}>
            {t('consentRecordedDetail', {
              language:
                data.submission_language === null
                  ? ''
                  : LANGUAGE_NATIVE_NAMES[data.submission_language],
              date:
                data.publication_consent_at === null
                  ? ''
                  : format.format(new Date(data.publication_consent_at)),
              version: data.publication_consent_version ?? '',
            })}
          </Text>
        </View>
      ) : null}
      {blocks === undefined ? null : (
        <PlayerStructuredContent
          blocks={blocks.blocks}
          videoUrl={data.video_url}
          title={title}
          accessToken={session?.access_token}
          unavailableLabel={t('contentUnavailable')}
        />
      )}
      {file === null ? null : <KnowledgeFileButton file={file} title={title} />}
      {data.external_url === null ? null : (
        <Text selectable className={`text-start text-sm text-neutral-700 ${fontClass}`}>
          {`${t('fieldExternal')}: ${data.external_url}`}
        </Text>
      )}
      {data.story_image_urls.map((objectKey, index) => {
        const source = resolveMediaImageSource({
          objectKeyOrUrl: objectKey,
          mediaWorkerUrl: mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL,
          accessToken: session?.access_token,
        });
        return source === null ? null : (
          <View key={objectKey} className="overflow-hidden rounded-md" style={imageFrameStyle}>
            <Image
              source={source}
              accessibilityLabel={t('storyPhoto', { number: index + 1, title })}
              cachePolicy="memory-disk"
              contentFit="cover"
              style={styles.image}
            />
          </View>
        );
      })}
    </ScrollView>
  );
}
