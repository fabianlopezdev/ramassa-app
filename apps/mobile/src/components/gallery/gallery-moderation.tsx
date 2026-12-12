/**
 * Gallery moderation (RAPP-381), the Galeria segment of the moderation screen
 * (RAPP-802), for `gallery.moderate` holders: every gallery photo and video,
 * newest first, with what players see marked apart from what is hidden. A tap
 * opens the item with its caption, who shared it and when, who can see it and
 * its reports, and the team's actions: hide it or show it again, or remove it
 * with its files (asks first). A photo can be downloaded, and every photo the
 * chosen filter shows can be downloaded at once (RAPP-1036). The screen's
 * header and the reported photos come first, above the filters.
 */
import { AnnouncementFeedSkeleton } from '@/components/announcements/feed-states';
import { useAppLock } from '@/components/auth/app-lock';
import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { ChoiceOption } from '@/components/equipment/choice-option';
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { SelectionChoiceSurface } from '@/components/forms/selection-choice-surface';
import { GalleryDownloadAllButton } from '@/components/gallery/gallery-download-all-button';
import { Badge } from '@/components/layout/badge';
import { screenContentClassName } from '@/components/layout/screen-spacing';
import { NativeModalScope } from '@/components/motion/native-modal-scope';
import { PressableScale } from '@/components/motion/pressable-scale';
import { continuousCorners } from '@/lib/continuous-corners';
import { playHaptic } from '@/lib/haptics/haptics';
import { resolveMediaImageSource } from '@/lib/media-source';
import { useShareGalleryPhoto } from '@/lib/player-gallery';
import { mobileClientEnv } from '@/lib/supabase';
import { useGalleryModerationActions, useTeamGallery } from '@/lib/team-gallery';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useAuth } from '@ramassa/shared/auth';
import { MADRID_TIME_ZONE } from '@ramassa/shared/events';
import { DEFAULT_LANGUAGE } from '@ramassa/shared/i18n';
import {
  filterGallery,
  GALLERY_FILTERS,
  type GalleryFilter,
  type MediaItemRow,
} from '@ramassa/shared/media';
import { tokens } from '@ramassa/shared/tokens';

const FILTER_KEYS = {
  all: 'filterAll',
  visible: 'filterVisible',
  hidden: 'filterHidden',
} as const satisfies Record<GalleryFilter, string>;
const TABLET_WIDTH = 768;
const styles = StyleSheet.create({
  tile: { aspectRatio: 1 },
  large: { width: '100%', aspectRatio: 4 / 3 },
});
const tileFaceStyle = [styles.tile, continuousCorners];
const keyExtractor = (item: MediaItemRow) => item.id;
const listContentStyle = {
  paddingHorizontal: tokens.spacing.md,
  paddingBottom: tokens.spacing['3xl'],
} as const;

function useItemSource(item: MediaItemRow, preferFile: boolean) {
  const { session } = useAuth();
  return useMemo(
    () =>
      resolveMediaImageSource({
        // A video shows its thumbnail; a photo shows itself when large.
        objectKeyOrUrl:
          preferFile && item.file_type === 'image'
            ? item.file_url
            : (item.thumbnail_url ?? item.file_url),
        mediaWorkerUrl: mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL,
        accessToken: session?.access_token,
      }),
    [item.file_type, item.file_url, item.thumbnail_url, preferFile, session?.access_token],
  );
}

function stateKey(item: MediaItemRow): string | null {
  if (item.moderation_state === 'hidden') return 'stateHidden';
  if (item.moderation_state === 'hidden_pending_review') return 'statePending';
  return null;
}

function Tile({ item, onOpen }: { readonly item: MediaItemRow; readonly onOpen: () => void }) {
  const { t } = useTranslation('gallery');
  const fontClass = useLanguageFontClass();
  const source = useItemSource(item, false);
  const state = stateKey(item);
  return (
    <View className="m-xs flex-1">
      <SelectionChoiceSurface
        testID={`team-gallery-item-${item.id}`}
        label={[t('openItem', { name: item.uploader_first_name }), state === null ? null : t(state)]
          .filter(Boolean)
          .join(', ')}
        onPress={onOpen}
        paddingClassName=""
        contentClassName=""
        rowStyle={tileFaceStyle}
      >
        {/* Grey while the photo loads. */}
        <View className="bg-neutral-200" style={StyleSheet.absoluteFill} />
        {source === null ? null : (
          <Image source={source} contentFit="cover" style={StyleSheet.absoluteFill} />
        )}
        {state === null && item.file_type === 'image' ? null : (
          <View className="absolute bottom-xs start-xs flex-row gap-xs">
            {item.file_type === 'video' ? (
              <Badge label={t('moderationVideo')} tone="overlay" languageFontClass={fontClass} />
            ) : null}
            {state === null ? null : (
              <Badge label={t(state)} tone="danger" languageFontClass={fontClass} />
            )}
          </View>
        )}
      </SelectionChoiceSurface>
    </View>
  );
}

function ItemSheet({
  item,
  onClose,
}: {
  readonly item: MediaItemRow | null;
  readonly onClose: () => void;
}) {
  const { isCovered } = useAppLock();
  return (
    <Modal
      visible={item !== null && !isCovered}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <NativeModalScope>
        <SafeAreaView className="flex-1 bg-white" testID="team-gallery-sheet">
          {item === null ? null : <ItemDetail item={item} onClose={onClose} />}
        </SafeAreaView>
      </NativeModalScope>
    </Modal>
  );
}

function ItemDetail({
  item,
  onClose,
}: {
  readonly item: MediaItemRow;
  readonly onClose: () => void;
}) {
  const { t, i18n } = useTranslation('gallery');
  const { t: tCommon } = useTranslation('common');
  const fontClass = useLanguageFontClass();
  const source = useItemSource(item, true);
  const { setState, remove } = useGalleryModerationActions();
  const shareMutation = useShareGalleryPhoto(item);
  const [hasFailed, setHasFailed] = useState(false);
  const isVisible = item.moderation_state === 'visible';
  const state = stateKey(item);
  const date = new Intl.DateTimeFormat(i18n.resolvedLanguage ?? DEFAULT_LANGUAGE, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: MADRID_TIME_ZONE,
  }).format(new Date(item.created_at));
  const done = {
    onSuccess: () => {
      playHaptic('success');
      onClose();
    },
    onError: () => {
      playHaptic('error');
      setHasFailed(true);
    },
  };
  const confirmRemove = () => {
    const go = () => remove.mutate(item.id, done);
    // The web build has no native alert, so it asks through the browser.
    if (Platform.OS === 'web') {
      if (window.confirm(`${t('deleteTitle')}\n${t('deleteBody')}`)) go();
      return;
    }
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: go },
    ]);
  };

  return (
    <ScrollView contentContainerClassName={screenContentClassName}>
      <PressableScale
        testID="team-gallery-sheet-close"
        accessibilityRole="button"
        accessibilityLabel={tCommon('close')}
        onPress={onClose}
        haptic="tapLight"
        className="min-h-recommended self-end justify-center"
      >
        <Text className={`font-semibold text-primary-dark ${fontClass}`}>{tCommon('close')}</Text>
      </PressableScale>
      <View style={[styles.large, continuousCorners]} className="overflow-hidden bg-neutral-100">
        {source === null ? null : (
          <Image
            source={source}
            accessibilityLabel={item.caption ?? t('mediaBy', { name: item.uploader_first_name })}
            contentFit="contain"
            style={StyleSheet.absoluteFill}
          />
        )}
      </View>
      {item.caption === null ? null : (
        <Text selectable className={`text-start text-md text-neutral-900 ${fontClass}`}>
          {item.caption}
        </Text>
      )}
      <View className="gap-xs">
        <Text className={`text-start text-md font-semibold text-neutral-900 ${fontClass}`}>
          {t('mediaBy', { name: item.uploader_first_name })}
        </Text>
        <Text className={`text-start text-sm tabular-nums text-neutral-600 ${fontClass}`}>
          {date}
        </Text>
        <Text className={`text-start text-sm text-neutral-700 ${fontClass}`}>
          {`${t('privacy')} ${t(`privacyLevels.${item.privacy_level}`)}`}
        </Text>
        {state === null ? null : (
          <Text
            testID="team-gallery-sheet-state"
            className={`text-start text-sm font-semibold text-error ${fontClass}`}
          >
            {t(state)}
          </Text>
        )}
        {item.flag_count === 0 ? null : (
          <Text className={`text-start text-sm text-neutral-700 ${fontClass}`}>
            {t('moderationReports', { count: item.flag_count })}
          </Text>
        )}
      </View>
      <View className="flex-row flex-wrap gap-sm">
        <AuthSubmitButton
          testID={isVisible ? 'team-gallery-hide' : 'team-gallery-show'}
          label={isVisible ? t('moderationHide') : t('moderationShow')}
          onPress={() =>
            setState.mutate({ id: item.id, state: isVisible ? 'hidden' : 'visible' }, done)
          }
          isLoading={setState.isPending}
        />
        {item.file_type === 'image' ? (
          <RaisedActionButton
            testID="team-gallery-download"
            label={t('download')}
            onPress={() =>
              shareMutation.mutate(t('download'), {
                onError: () => {
                  playHaptic('error');
                  Alert.alert(t('downloadFailed'));
                },
              })
            }
            isDisabled={shareMutation.isPending}
          />
        ) : null}
        <RaisedActionButton
          testID="team-gallery-remove"
          tone="danger"
          label={t('delete')}
          onPress={confirmRemove}
          isDisabled={remove.isPending}
        />
      </View>
      {hasFailed ? (
        <Text
          accessibilityLiveRegion="polite"
          className={`text-start text-sm text-error ${fontClass}`}
        >
          {t('moderationFailed')}
        </Text>
      ) : null}
    </ScrollView>
  );
}

export function GalleryModeration({ header }: { readonly header: ReactNode }) {
  const { t } = useTranslation('gallery');
  const fontClass = useLanguageFontClass();
  const { width } = useWindowDimensions();
  const gallery = useTeamGallery();
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const items = useMemo(() => filterGallery(gallery.data ?? [], filter), [filter, gallery.data]);
  const openItem = gallery.data?.find((item) => item.id === openId) ?? null;
  const columns = width >= TABLET_WIDTH ? 4 : 2;
  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<MediaItemRow>) => (
      <Tile item={item} onOpen={() => setOpenId(item.id)} />
    ),
    [],
  );

  const listHeader = (
    <View className="gap-md pb-md">
      {header}
      <View className="gap-md px-lg">
        <Text className={`text-start text-md text-neutral-600 ${fontClass}`}>
          {t('moderationIntro')}
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View className="flex-row gap-sm">
            {GALLERY_FILTERS.map((candidate) => (
              <ChoiceOption
                key={candidate}
                testID={`team-gallery-filter-${candidate}`}
                value={candidate}
                label={t(FILTER_KEYS[candidate])}
                selected={candidate === filter}
                onSelect={setFilter}
                languageFontClass={fontClass}
              />
            ))}
          </View>
        </ScrollView>
        {gallery.isSuccess ? (
          <Text
            testID="team-gallery-total"
            className={`text-start text-sm text-neutral-600 ${fontClass}`}
          >
            {t('moderationTotal', { count: items.length })}
          </Text>
        ) : null}
        {gallery.isSuccess ? (
          // Every photo the chosen filter shows, in one go (RAPP-1036).
          <GalleryDownloadAllButton testID="team-gallery-download-all" items={items} />
        ) : null}
      </View>
    </View>
  );

  return (
    <View testID="team-gallery" className="flex-1">
      {gallery.isPending ? (
        <>
          {listHeader}
          <AnnouncementFeedSkeleton accessibilityLabel={t('moderationTitle')} />
        </>
      ) : gallery.isError ? (
        <>
          {listHeader}
          <Text className={`px-lg text-start text-md text-error ${fontClass}`}>
            {t('loadFailed')}
          </Text>
        </>
      ) : (
        <FlashList
          key={columns}
          data={items}
          numColumns={columns}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <Text className={`px-lg py-xl text-center text-md text-neutral-600 ${fontClass}`}>
              {t('empty')}
            </Text>
          }
          contentContainerStyle={listContentStyle}
        />
      )}
      <ItemSheet item={openItem} onClose={() => setOpenId(null)} />
    </View>
  );
}
