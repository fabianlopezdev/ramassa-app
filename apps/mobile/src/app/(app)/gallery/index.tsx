import { AuthSubmitButton } from '@/components/auth/auth-submit-button';
import { GalleryDownloadAllButton } from '@/components/gallery/gallery-download-all-button';
import { GalleryGrid } from '@/components/gallery/gallery-grid';
import { PageWidth } from '@/components/layout/content-width';
import { NativeScreenHeader } from '@/components/layout/native-screen-header';
import { ActionScreen } from '@/components/layout/screen-action';
import { screenBlockGapClassName } from '@/components/layout/screen-spacing';
import { toUnopenedIdSet } from '@/lib/community-news';
import { useGalleryItems } from '@/lib/player-gallery';
import { useLanguageFontClass } from '@/lib/use-language-font-class';
import { useTabNews } from '@/lib/use-tab-news';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text } from 'react-native';
import type { MediaItemRow } from '@ramassa/shared/media';
import { EMPTY_TAB_NEWS } from '@ramassa/shared/tab-news';
import { tokens } from '@ramassa/shared/tokens';

const NO_GALLERY_ITEMS: readonly MediaItemRow[] = [];
const styles = StyleSheet.create({
  content: { padding: tokens.spacing.md, paddingBottom: tokens.spacing['3xl'] },
});

/** Kept for existing links; Comunitat renders the same grid as its Galeria segment. */
export default function GalleryScreen() {
  const { t } = useTranslation('gallery');
  const languageFontClass = useLanguageFontClass();
  const { push } = useRouter();
  const openUpload = useCallback(() => push('/gallery/upload' as Href), [push]);
  // The same grid as Comunitat's Galeria: the grid clears the gallery number
  // once its photos are on show, and the photos she has not opened keep their
  // mark the same way (RAPP-873).
  const gallery = useTabNews().data?.gallery ?? EMPTY_TAB_NEWS.gallery;
  const unopenedItemIds = useMemo(
    () => toUnopenedIdSet(gallery.unopenedItemIds),
    [gallery.unopenedItemIds],
  );
  // The grid reads the same cached list; the whole gallery is the album (RAPP-1036).
  const galleryItems = useGalleryItems().data ?? NO_GALLERY_ITEMS;
  const header = useMemo(
    () => (
      <PageWidth className={`${screenBlockGapClassName} pb-lg`}>
        <Text className={`text-start text-md text-neutral-600 ${languageFontClass}`}>
          {t('intro')}
        </Text>
        <GalleryDownloadAllButton items={galleryItems} />
      </PageWidth>
    ),
    [galleryItems, languageFontClass, t],
  );

  return (
    <ActionScreen
      action={<AuthSubmitButton testID="gallery-upload" label={t('upload')} onPress={openUpload} />}
    >
      <NativeScreenHeader title={t('title')} />
      <GalleryGrid
        header={header}
        contentContainerStyle={styles.content}
        unopenedItemIds={unopenedItemIds}
      />
    </ActionScreen>
  );
}
