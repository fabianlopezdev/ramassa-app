/**
 * "Descarrega totes les fotos" (RAPP-1036): every photo of the gallery view
 * on show goes to the share sheet as one zip. The player's gallery and the
 * team's gallery moderation both use it. A view with no photo greys it out.
 */
import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { playHaptic } from '@/lib/haptics/haptics';
import { useShareGalleryAlbum } from '@/lib/player-gallery';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import { galleryAlbumPhotos } from '@ramassa/shared/gallery-album';
import type { MediaItemRow } from '@ramassa/shared/media';

export function GalleryDownloadAllButton({
  items,
  testID = 'gallery-download-all',
}: {
  /** The items of the view on show, in its order; videos are left out. */
  readonly items: readonly Pick<MediaItemRow, 'file_type' | 'file_url'>[];
  readonly testID?: string;
}) {
  const { t } = useTranslation('gallery');
  const albumMutation = useShareGalleryAlbum();
  const shareAlbum = albumMutation.mutate;
  const hasPhotos = galleryAlbumPhotos(items).length > 0;
  const downloadAll = useCallback(
    () =>
      shareAlbum(
        { items, dialogTitle: t('downloadAll') },
        {
          onError: () => {
            playHaptic('error');
            Alert.alert(t('downloadAllFailed'));
          },
        },
      ),
    [items, shareAlbum, t],
  );
  return (
    <RaisedActionButton
      testID={testID}
      label={t('downloadAll')}
      onPress={downloadAll}
      isDisabled={!hasPhotos || albumMutation.isPending}
    />
  );
}
