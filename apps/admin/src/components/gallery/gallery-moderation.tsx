/**
 * Gallery moderation on the web admin (RAPP-387), for `gallery.moderate`
 * holders, as the phone's screen (RAPP-381): every gallery photo and video,
 * newest first, also hidden ones, filtered by All, Visible or Hidden (hidden
 * includes hidden until reviewed). Hide and Show again close the item's open
 * reports and are audited; Remove asks first and deletes the item and its
 * files through the media Worker. Reported items also show in forum
 * moderation. An opened photo can be downloaded, and every photo the chosen
 * filter shows can be downloaded at once as one zip file (RAPP-1036).
 */
import {
  AuthenticatedMediaImage,
  saveFileOnComputer,
} from '@/components/content/authenticated-media-image';
import { Lightbox, type LightboxItem } from '@/components/content/lightbox';
import { GalleryUploadDialog } from '@/components/gallery/gallery-upload-dialog';
import { EmptyState } from '@/components/layout/empty-state';
import { Page, PageHeader } from '@/components/layout/page';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { adminClientEnv, supabase } from '@/lib/supabase';
import { useRouter } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@ramassa/shared/auth';
import { AppError, toAppError, type AppErrorCode } from '@ramassa/shared/errors';
import { fetchGalleryAlbum, galleryAlbumPhotos } from '@ramassa/shared/gallery-album';
import {
  filterGallery,
  GALLERY_FILTERS,
  galleryPhotoDownload,
  setMediaItemModeration,
  type GalleryFilter,
  type MediaItemRow,
} from '@ramassa/shared/media';
import { deleteMediaItem } from '@ramassa/shared/upload-client';

const FILTER_KEYS: Readonly<Record<GalleryFilter, string>> = {
  all: 'filterAll',
  visible: 'filterVisible',
  hidden: 'filterHidden',
};

const actionClass =
  'min-h-11 rounded-lg border border-neutral-300 px-3 text-sm font-semibold text-neutral-800 disabled:opacity-50';

export function GalleryModeration({ items }: { readonly items: readonly MediaItemRow[] }) {
  const { t, i18n } = useTranslation(['gallery', 'forum']);
  const { session } = useAuth();
  const router = useRouter();
  const [filter, setFilter] = useState<GalleryFilter>('all');
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<AppErrorCode | null>(null);
  const visible = useMemo(() => filterGallery(items, filter), [filter, items]);
  const [isDownloadingAll, setIsDownloadingAll] = useState(false);
  const [downloadAllErrorCode, setDownloadAllErrorCode] = useState<AppErrorCode | null>(null);
  const hasPhotosOnView = galleryAlbumPhotos(visible).length > 0;
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.resolvedLanguage ?? 'ca', {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone: 'Europe/Madrid',
      }),
    [i18n.resolvedLanguage],
  );
  const mediaWorkerUrl = adminClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL;
  // The lightbox walks the photos the grid shows under the current filter, in
  // its order. Videos stay out: the dashboard has no streamable link for them.
  const lightboxItems = useMemo<LightboxItem[]>(
    () =>
      visible
        .filter((item) => item.file_type === 'image')
        .map((item) => ({
          id: item.id,
          objectKeyOrUrl: item.file_url,
          alt: item.caption ?? t('mediaBy', { name: item.uploader_first_name }),
          caption: item.caption,
          details: `${t('mediaBy', { name: item.uploader_first_name })} · ${dateFormatter.format(new Date(item.created_at))}`,
          downloadFileName: galleryPhotoDownload(item).fileName,
        })),
    [dateFormatter, t, visible],
  );
  const [openPhotoId, setOpenPhotoId] = useState<string | null>(null);
  const [lightboxOpener, setLightboxOpener] = useState<HTMLElement | null>(null);
  const openPhotoIndex = lightboxItems.findIndex((photo) => photo.id === openPhotoId);

  async function run(itemId: string, action: () => Promise<void>) {
    setPendingId(itemId);
    setErrorCode(null);
    try {
      await action();
      await router.invalidate();
    } catch (error) {
      setErrorCode(toAppError(error).code);
    } finally {
      setPendingId(null);
    }
  }

  /** Every photo the chosen filter shows, in one zip file. */
  async function downloadAll() {
    setIsDownloadingAll(true);
    setDownloadAllErrorCode(null);
    try {
      if (session === null || mediaWorkerUrl === undefined) throw new AppError('AUTH-2');
      saveFileOnComputer(
        await fetchGalleryAlbum({
          items: visible,
          mediaWorkerUrl,
          accessToken: session.access_token,
        }),
      );
    } catch (error) {
      setDownloadAllErrorCode(toAppError(error, 'UPLOAD-1').code);
    } finally {
      setIsDownloadingAll(false);
    }
  }

  function remove(item: MediaItemRow) {
    if (!window.confirm(`${t('deleteTitle')}\n${t('deleteBody')}`)) return;
    void run(item.id, async () => {
      if (session === null || mediaWorkerUrl === undefined) throw new AppError('AUTH-2');
      const result = await deleteMediaItem({
        mediaWorkerUrl,
        accessToken: session.access_token,
        mediaItemId: item.id,
      });
      if (!result.ok) throw result.error;
    });
  }

  return (
    <Page className="gap-8">
      <PageHeader title={t('forum:segmentGallery')} actions={<GalleryUploadDialog />} />

      <section aria-label={t('moderationTitle')} className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" className="flex flex-wrap gap-2">
            {GALLERY_FILTERS.map((candidate) => (
              <button
                key={candidate}
                type="button"
                data-testid={`gallery-filter-${candidate}`}
                aria-pressed={candidate === filter}
                onClick={() => setFilter(candidate)}
                className={`min-h-11 rounded-lg border px-4 text-sm font-semibold ${
                  candidate === filter
                    ? 'border-primary bg-primary text-white'
                    : 'border-neutral-300 bg-white text-neutral-800'
                }`}
              >
                {t(FILTER_KEYS[candidate])}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p data-testid="gallery-total" className="text-sm text-neutral-600 tabular-nums">
              {t('moderationTotal', { count: visible.length })}
            </p>
            <Button
              type="button"
              variant="outline"
              size="lg"
              // As tall as the filter buttons on the same row.
              className="h-11 px-4"
              data-testid="gallery-download-all"
              disabled={!hasPhotosOnView || isDownloadingAll || mediaWorkerUrl === undefined}
              onClick={() => void downloadAll()}
            >
              <Download aria-hidden />
              {t('downloadAll')}
            </Button>
          </div>
        </div>
        {downloadAllErrorCode === null ? null : (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
            {t('downloadAllFailed')} {downloadAllErrorCode}
          </p>
        )}
        {errorCode === null ? null : (
          <p role="alert" className="rounded-lg bg-red-50 p-3 text-red-700">
            {t('moderationFailed')} {errorCode}
          </p>
        )}
        {visible.length === 0 ? (
          <EmptyState asChild className="text-center text-neutral-600">
            <p>{t('empty')}</p>
          </EmptyState>
        ) : null}
        <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {visible.map((item) => {
            const isVisible = item.moderation_state === 'visible';
            const preview =
              item.thumbnail_url ?? (item.file_type === 'image' ? item.file_url : null);
            return (
              <Card asChild className="space-y-3" key={item.id}>
                <li data-testid={`gallery-item-${item.id}`}>
                  {/* A fixed frame, so the card keeps its shape while the photo loads. */}
                  <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-lg bg-muted text-sm font-semibold text-neutral-600">
                    {preview === null || mediaWorkerUrl === undefined ? (
                      t('moderationVideo')
                    ) : item.file_type === 'image' ? (
                      <button
                        type="button"
                        data-testid={`gallery-open-${item.id}`}
                        aria-label={t('openItem', { name: item.uploader_first_name })}
                        onClick={(event) => {
                          setLightboxOpener(event.currentTarget);
                          setOpenPhotoId(item.id);
                        }}
                        className="h-full w-full cursor-zoom-in focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                      >
                        <AuthenticatedMediaImage
                          objectKeyOrUrl={preview}
                          mediaWorkerUrl={mediaWorkerUrl}
                          accessToken={session?.access_token}
                          alt={item.caption ?? t('mediaBy', { name: item.uploader_first_name })}
                          className="h-full w-full object-cover"
                        />
                      </button>
                    ) : (
                      <AuthenticatedMediaImage
                        objectKeyOrUrl={preview}
                        mediaWorkerUrl={mediaWorkerUrl}
                        accessToken={session?.access_token}
                        alt={item.caption ?? t('mediaBy', { name: item.uploader_first_name })}
                        className="h-full w-full object-cover"
                      />
                    )}
                  </div>
                  <div className="space-y-1 text-sm">
                    <p className="font-semibold text-neutral-950">
                      {t('mediaBy', { name: item.uploader_first_name })}
                    </p>
                    <p className="text-neutral-500">
                      {dateFormatter.format(new Date(item.created_at))}
                    </p>
                    {item.caption === null ? null : (
                      <p className="whitespace-pre-wrap text-neutral-800" dir="auto">
                        {item.caption}
                      </p>
                    )}
                    <p className="text-neutral-600">
                      {`${t('privacy')} ${t(`privacyLevels.${item.privacy_level}`)}`}
                    </p>
                    <div className="flex flex-wrap gap-2 text-xs font-semibold">
                      {isVisible ? null : (
                        <span
                          data-testid={`gallery-state-${item.id}`}
                          className="rounded-full bg-muted px-3 py-1 text-neutral-700"
                        >
                          {item.moderation_state === 'hidden'
                            ? t('stateHidden')
                            : t('statePending')}
                        </span>
                      )}
                      {item.flag_count === 0 ? null : (
                        <span className="rounded-full bg-red-50 px-3 py-1 text-red-700">
                          {t('moderationReports', { count: item.flag_count })}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      data-testid={
                        isVisible ? `gallery-hide-${item.id}` : `gallery-show-${item.id}`
                      }
                      disabled={pendingId === item.id}
                      onClick={() =>
                        void run(item.id, () =>
                          setMediaItemModeration(
                            supabase,
                            item.id,
                            isVisible ? 'hidden' : 'visible',
                          ),
                        )
                      }
                      className={actionClass}
                    >
                      {isVisible ? t('moderationHide') : t('moderationShow')}
                    </button>
                    <button
                      type="button"
                      data-testid={`gallery-remove-${item.id}`}
                      disabled={pendingId === item.id}
                      onClick={() => remove(item)}
                      className="min-h-11 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700 disabled:opacity-50"
                    >
                      {t('delete')}
                    </button>
                  </div>
                </li>
              </Card>
            );
          })}
        </ol>
      </section>
      {mediaWorkerUrl === undefined ? null : (
        <Lightbox
          items={lightboxItems}
          index={openPhotoIndex === -1 ? null : openPhotoIndex}
          onIndexChange={(nextIndex) => setOpenPhotoId(lightboxItems[nextIndex]?.id ?? null)}
          onClose={() => setOpenPhotoId(null)}
          labels={{
            previous: t('lightboxPrevious'),
            next: t('lightboxNext'),
            close: t('lightboxClose'),
            counter: (position, total) => t('lightboxCounter', { position, total }),
            download: t('download'),
          }}
          mediaWorkerUrl={mediaWorkerUrl}
          accessToken={session?.access_token}
          returnFocusTo={lightboxOpener}
        />
      )}
    </Page>
  );
}
