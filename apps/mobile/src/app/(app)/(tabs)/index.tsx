import { AnnouncementCard } from '@/components/announcements/announcement-card';
import {
  announcementCategoryLabel,
  CategoryFilters,
  countNewAnnouncements,
} from '@/components/announcements/category-filters';
import {
  AnnouncementEmptyState,
  AnnouncementFeedError,
  AnnouncementFeedSkeleton,
} from '@/components/announcements/feed-states';
import { HomeGreeting } from '@/components/home/home-greeting';
import { HomeNextActivity } from '@/components/home/home-next-activity';
import { HomeToDo } from '@/components/home/home-to-do';
import { PageWidth } from '@/components/layout/content-width';
import { ScreenSection } from '@/components/layout/screen-section';
import { withScreenEntrance } from '@/components/motion/screen-entrance';
import { PlayerTabHeader, PlayerTabStateFrame } from '@/components/profile/player-tab-header';
import { usePlayerAnnouncements } from '@/lib/announcement-feed';
import { useMyCustomForms } from '@/lib/custom-forms';
import { isNetworkStateOnline } from '@/lib/network-status';
import { logger } from '@/lib/observability';
import { usePlayerEvents } from '@/lib/player-events';
import { usePlayerSurveys } from '@/lib/player-surveys';
import { useMySurveySource } from '@/lib/survey-forms';
import { useHomeAttention, useHomeSeen } from '@/lib/use-home-attention';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { usePlayerTabContentInsets } from '@/lib/use-player-tab-content-insets';
import { usePullRefresh } from '@/lib/use-pull-refresh';
import { useListSeenWhen } from '@/lib/use-tab-news';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { useNetworkState } from 'expo-network';
import type { Href } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet } from 'react-native';
import {
  filterAndOrderPlayerAnnouncements,
  raiseUnopenedUrgentAnnouncements,
  type AnnouncementListRow,
  type PlayerAnnouncementCategoryFilter,
} from '@ramassa/shared/announcements';
import { toAppError } from '@ramassa/shared/errors';
import { DEFAULT_LANGUAGE, resolveLocalizedText, useLanguage } from '@ramassa/shared/i18n';
import { photoFocusFromColumns } from '@ramassa/shared/photo-focus';
import { tokens } from '@ramassa/shared/tokens';

const EMPTY_ANNOUNCEMENTS: readonly AnnouncementListRow[] = [];

const styles = StyleSheet.create({
  list: { flex: 1, backgroundColor: tokens.colors.surface.page },
  content: {
    paddingHorizontal: tokens.spacing.lg,
    paddingBottom: tokens.spacing['3xl'],
  },
});

const keyExtractor = (item: AnnouncementListRow) => item.id;

function HomeScreen() {
  const { t, i18n } = useTranslation(['home', 'common']);
  const { language } = useLanguage();
  const languageFontClass = useLanguageFontClass();
  const networkState = useNetworkState();
  const isOffline = !isNetworkStateOnline(networkState);
  const [category, setCategory] = useState<PlayerAnnouncementCategoryFilter>('all');
  const { data, isPending, isError, error, refetch } = usePlayerAnnouncements();
  const formsQuery = useMyCustomForms(true);
  const surveysQuery = usePlayerSurveys();
  // Her surveys on the form engine (RAPP-929).
  const refetchSurveyForms = useMySurveySource().refetch;
  const eventsQuery = usePlayerEvents();
  const refetchForms = formsQuery.refetch;
  const refetchSurveys = surveysQuery.refetch;
  const refetchEvents = eventsQuery.refetch;
  const refetchSeen = useHomeSeen().refetch;

  // The same count the Inici tab shows as its badge (RAPP-821).
  const {
    toDoItems,
    nextActivity,
    isNextActivityUnseen,
    isNextActivityCounted,
    unseenAnnouncementIds,
  } = useHomeAttention();
  // Seeing Inici clears the number for its new activity. The card keeps "Nou"
  // until she opens the activity (RAPP-873).
  useListSeenWhen('home', true, isNextActivityCounted);
  // An announcement stays new, with its mark and in the counts, until she
  // opens it (RAPP-848); scrolling past it no longer counts.
  const newCounts = useMemo(
    () => countNewAnnouncements(data ?? EMPTY_ANNOUNCEMENTS, unseenAnnouncementIds),
    [data, unseenAnnouncementIds],
  );
  const listExtraData = useMemo(
    () => ({ category, unseenAnnouncementIds }),
    [category, unseenAnnouncementIds],
  );

  const announcements = useMemo(
    () =>
      raiseUnopenedUrgentAnnouncements(
        filterAndOrderPlayerAnnouncements(data ?? EMPTY_ANNOUNCEMENTS, category),
        unseenAnnouncementIds,
      ),
    [category, data, unseenAnnouncementIds],
  );
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE, {
        day: 'numeric',
        month: 'long',
      }),
    [i18n.resolvedLanguage],
  );

  const renderAnnouncement = useCallback(
    ({ item }: ListRenderItemInfo<AnnouncementListRow>) => {
      const title = resolveLocalizedText(item.title, language);
      if (title === undefined) return null;
      const unseenLabel = unseenAnnouncementIds.has(item.id) ? t('unseen') : null;
      const pinnedLabel = item.is_pinned ? t('pinned') : null;
      const accessibilityLabel = [
        unseenLabel,
        announcementCategoryLabel(item.category, t),
        pinnedLabel,
        title.text,
        dateFormatter.format(new Date(item.published_at ?? item.created_at)),
      ]
        .filter((part): part is string => typeof part === 'string')
        .join('. ');

      return (
        <PageWidth className="pb-md">
          <AnnouncementCard
            id={item.id}
            title={title.text}
            category={item.category}
            accessibilityLabel={accessibilityLabel}
            imageObjectKey={item.image_url}
            imageFocus={photoFocusFromColumns(item.image_focus_x, item.image_focus_y)}
            imageAlt={
              item.image_alt === null
                ? undefined
                : resolveLocalizedText(item.image_alt, language)?.text
            }
            unseenLabel={unseenLabel}
            pinnedLabel={pinnedLabel}
            languageFontClass={languageFontClass}
            href={`/announcement/${item.id}` as Href}
          />
        </PageWidth>
      );
    },
    [dateFormatter, language, languageFontClass, unseenAnnouncementIds, t],
  );

  const refresh = useCallback(
    () =>
      Promise.all([
        refetch(),
        refetchForms(),
        refetchSurveys(),
        refetchSurveyForms(),
        refetchEvents(),
        refetchSeen(),
      ]),
    [refetch, refetchEvents, refetchForms, refetchSeen, refetchSurveyForms, refetchSurveys],
  );
  // The spinner is for her pull; what l'equip tècnic publishes appears on the
  // open screen by itself (RAPP-1013).
  const { isPulling, onRefresh } = usePullRefresh(refresh);
  useLiveRefresh(refresh);

  const onListLoad = useCallback(
    ({ elapsedTimeInMs }: { readonly elapsedTimeInMs: number }) => {
      logger.info('announcement feed rendered', {
        elapsedTimeInMs: Math.round(elapsedTimeInMs),
        itemCount: announcements.length,
      });
    },
    [announcements.length],
  );

  const tabInsets = usePlayerTabContentInsets();
  const contentContainerStyle = useMemo(() => [styles.content, tabInsets], [tabInsets]);

  if (isPending && data === undefined) {
    return (
      <PlayerTabStateFrame title={<HomeGreeting />}>
        <AnnouncementFeedSkeleton accessibilityLabel={t('loading')} />
      </PlayerTabStateFrame>
    );
  }

  if (isError && data === undefined) {
    return (
      <PlayerTabStateFrame title={<HomeGreeting />}>
        <AnnouncementFeedError
          message={t('loadFailed')}
          retryLabel={t('retryAction')}
          code={toAppError(error).code}
          languageFontClass={languageFontClass}
          onRetry={onRefresh}
        />
      </PlayerTabStateFrame>
    );
  }

  return (
    <FlashList
      testID="home-screen"
      data={announcements}
      renderItem={renderAnnouncement}
      keyExtractor={keyExtractor}
      extraData={listExtraData}
      style={styles.list}
      contentContainerStyle={contentContainerStyle}
      contentInsetAdjustmentBehavior="automatic"
      refreshing={isPulling && !isOffline}
      onRefresh={onRefresh}
      onLoad={onListLoad}
      ListHeaderComponent={
        <PageWidth className="gap-lg pb-lg">
          {/* The logo, "Hola," and her name in place of the tab's name (RAPP-907). */}
          <PlayerTabHeader title={<HomeGreeting />} />
          {/*
            Her next activity, then the forms and surveys that wait, then the
            announcements (RAPP-790). The activity comes first because it is
            what she opens the app for, and it is there every week, so the top
            of Inici stays the same when forms come and go (RAPP-855).
          */}
          <HomeNextActivity
            occurrence={nextActivity}
            isUnseen={isNextActivityUnseen}
            languageFontClass={languageFontClass}
          />
          <HomeToDo items={toDoItems} languageFontClass={languageFontClass} />
          <ScreenSection title={t('feedTitle')} isLast>
            <CategoryFilters
              selected={category}
              newCounts={newCounts}
              onSelect={setCategory}
              t={t}
              languageFontClass={languageFontClass}
            />
          </ScreenSection>
        </PageWidth>
      }
      ListEmptyComponent={
        <PageWidth>
          <AnnouncementEmptyState
            title={t('emptyTitle')}
            body={t('emptyBody')}
            languageFontClass={languageFontClass}
          />
        </PageWidth>
      }
    />
  );
}

export default withScreenEntrance('index', HomeScreen);
