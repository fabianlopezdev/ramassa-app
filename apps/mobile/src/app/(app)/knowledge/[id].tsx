import {
  AnnouncementFeedError,
  AnnouncementFeedSkeleton,
} from '@/components/announcements/feed-states';
import { KnowledgeArticle } from '@/components/knowledge/knowledge-article';
import { PageWidth } from '@/components/layout/content-width';
import { NativeScreenHeader } from '@/components/layout/native-screen-header';
import { PhotoHeroScreen } from '@/components/layout/photo-hero';
import { resolveMediaImageSource } from '@/lib/media-source';
import { usePlayerKnowledgeArticle } from '@/lib/player-knowledge';
import { useStaffCards } from '@/lib/staff-cards';
import { mobileClientEnv } from '@/lib/supabase';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { useMarkArticleSeen } from '@/lib/use-tab-news';
import { useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '@ramassa/shared/auth';
import { toAppError } from '@ramassa/shared/errors';
import { resolveLocalizedText, useLanguage } from '@ramassa/shared/i18n';
import { knowledgeArticleFile, resolveLocalizedKnowledgeBlocks } from '@ramassa/shared/knowledge';
import { photoFocusFromColumns } from '@ramassa/shared/photo-focus';
import { tokens } from '@ramassa/shared/tokens';

export default function PlayerKnowledgeDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation(['knowledge', 'common']);
  const { language } = useLanguage();
  const languageFontClass = useLanguageFontClass();
  const { session } = useAuth();
  const query = usePlayerKnowledgeArticle(id);
  const article = query.data;
  useMarkArticleSeen(article?.id);
  // A team article names its author with her photo; a story keeps the
  // player's first name with her initial (RAPP-639).
  const staffAuthorIds = useMemo(
    () => [article?.content_type === 'participant_story' ? null : article?.created_by],
    [article?.content_type, article?.created_by],
  );
  const staffCards = useStaffCards(staffAuthorIds);
  const staffAuthor =
    article?.created_by === null || article?.created_by === undefined
      ? undefined
      : staffCards.get(article.created_by);
  const title = article === undefined ? undefined : resolveLocalizedText(article.title, language);
  const category =
    article === undefined ? undefined : resolveLocalizedText(article.category.name, language);
  const body =
    article === undefined ? undefined : resolveLocalizedKnowledgeBlocks(article.body, language);
  // A document can be a PDF, Word or Excel file in place of a written body
  // (RAPP-1039), one per language: hers, else Spanish, else any (RAPP-1076).
  const file = article === undefined ? null : knowledgeArticleFile(article, language);
  const openExternalResource = useCallback(() => {
    if (article?.external_url !== null && article?.external_url !== undefined) {
      void WebBrowser.openBrowserAsync(article.external_url);
    }
  }, [article?.external_url]);
  const accessToken = session?.access_token;
  const coverSource = useMemo(
    () =>
      resolveMediaImageSource({
        objectKeyOrUrl: article?.image_url ?? null,
        mediaWorkerUrl: mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL,
        accessToken,
      }),
    [accessToken, article?.image_url],
  );
  const { refetch } = query;
  const retry = useCallback(() => void refetch(), [refetch]);
  // A change to the open guide or story shows by itself (RAPP-1034).
  useLiveRefresh(refetch);
  const insets = useSafeAreaInsets();
  const androidEdgeInsets = useMemo(
    () =>
      process.env.EXPO_OS === 'android'
        ? {
            paddingTop: tokens.spacing.lg,
            paddingBottom: insets.bottom + tokens.spacing.lg,
          }
        : undefined,
    [insets.bottom],
  );

  if (query.isPending && article === undefined) {
    return (
      <>
        <NativeScreenHeader surface="white" />
        <AnnouncementFeedSkeleton accessibilityLabel={t('knowledge:itemLoading')} />
      </>
    );
  }
  if (query.isError && article === undefined) {
    return (
      <>
        <NativeScreenHeader surface="white" />
        <AnnouncementFeedError
          message={t('knowledge:playerLoadFailed')}
          retryLabel={t('knowledge:playerRetry')}
          code={toAppError(query.error).code}
          languageFontClass={languageFontClass}
          onRetry={retry}
        />
      </>
    );
  }

  const hasArticle =
    article !== undefined &&
    title !== undefined &&
    category !== undefined &&
    (body !== undefined || file !== null);
  const articleView = hasArticle ? (
    <KnowledgeArticle
      article={{
        title: article.title,
        categoryName: article.content_type === 'participant_story' ? null : article.category.name,
        authorFirstName: article.author_first_name ?? staffAuthor?.firstName ?? null,
        authorAvatarKey: staffAuthor?.avatarKey ?? null,
        body: article.body,
        // A cover opens the screen as its photo, so the text does not repeat it (RAPP-915).
        imageUrl: coverSource === null ? article.image_url : null,
        videoUrl: article.video_url,
        externalUrl: article.external_url,
        storyImageUrls: article.story_image_urls,
        file,
      }}
      accessToken={accessToken}
      onOpenExternal={openExternalResource}
    />
  ) : null;

  // A story or a guide with a cover opens on it, the reference of the story
  // layout every screen with a photo shares (RAPP-915).
  if (hasArticle && coverSource !== null) {
    return (
      <PhotoHeroScreen
        testID="knowledge-detail-screen"
        source={coverSource}
        photoKey={article.image_url ?? article.id}
        focus={photoFocusFromColumns(article.image_focus_x, article.image_focus_y)}
        accessibilityLabel={title.text}
      >
        <PageWidth className="gap-lg">{articleView}</PageWidth>
      </PhotoHeroScreen>
    );
  }

  return (
    <>
      <NativeScreenHeader surface="white" />
      <ScrollView
        testID="knowledge-detail-screen"
        className="flex-1 bg-white"
        contentContainerClassName="grow px-lg py-lg"
        contentContainerStyle={androidEdgeInsets}
        contentInsetAdjustmentBehavior="automatic"
      >
        <PageWidth className="gap-lg">
          {articleView ?? (
            <View className="items-center gap-md py-3xl">
              <Text
                accessibilityRole="header"
                className={`text-center text-xl font-bold ${languageFontClass}`}
              >
                {t('knowledge:playerEmptyTitle')}
              </Text>
              <Text className={`text-center text-md text-neutral-600 ${languageFontClass}`}>
                {t('knowledge:playerEmptyBody')}
              </Text>
            </View>
          )}
        </PageWidth>
      </ScrollView>
    </>
  );
}
