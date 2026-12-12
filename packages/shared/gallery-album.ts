/**
 * The whole album in one download (RAPP-1036): every photo the gallery shows
 * at that moment, in one zip file. The gallery stores one row per photo and
 * nothing groups photos published together, so the album is what is on view:
 * the whole gallery for a player, the chosen filter for the team. Videos stay
 * out, as in the photo viewer.
 *
 * Each photo is fetched through the media Worker with the person's own
 * session, the same file the gallery already shows her, so no public address
 * is made. The dashboard saves the zip; the phone hands it to the share sheet.
 */
import { AppError } from './errors';
import { buildMediaObjectUrl } from './lib/upload-client';
import { createStoredZip, uniqueZipEntryNames } from './lib/zip';
import { todayInMadrid } from './madrid-time';
import { galleryPhotoDownload, type MediaItemRow } from './media';

export const GALLERY_ALBUM_CONTENT_TYPE = 'application/zip';
/** How many photos are fetched at the same time. */
const GALLERY_ALBUM_PARALLEL_FETCHES = 4;

/** The photos of a gallery view, in its order. */
export function galleryAlbumPhotos<Item extends Pick<MediaItemRow, 'file_type'>>(
  items: readonly Item[],
): readonly Item[] {
  return items.filter((item) => item.file_type === 'image');
}

/** The zip's name: the gallery and the day it was saved, in Madrid. */
export function galleryAlbumFileName(now: Date = new Date()): string {
  return `galeria-${todayInMadrid(now)}.zip`;
}

export interface FetchGalleryAlbumOptions {
  readonly items: readonly Pick<MediaItemRow, 'file_type' | 'file_url'>[];
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly fetchImplementation?: (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => Promise<Response>;
  readonly now?: Date;
}

export interface GalleryAlbumFile {
  readonly fileName: string;
  readonly contentType: string;
  readonly content: Uint8Array<ArrayBuffer>;
  readonly photoCount: number;
}

/**
 * Fetches every photo of the view and packs them into one zip. One photo that
 * fails stops the whole download with UPLOAD-1, so nobody gets an album with
 * photos missing without knowing it. A view with no photo is VALIDATION-1.
 */
export async function fetchGalleryAlbum({
  items,
  mediaWorkerUrl,
  accessToken,
  fetchImplementation = fetch,
  now = new Date(),
}: FetchGalleryAlbumOptions): Promise<GalleryAlbumFile> {
  const photos = galleryAlbumPhotos(items);
  if (photos.length === 0) throw new AppError('VALIDATION-1');
  const contents: Uint8Array[] = Array.from({ length: photos.length });
  let next = 0;
  async function fetchNext(): Promise<void> {
    while (next < photos.length) {
      const index = next;
      next += 1;
      const photo = photos[index]!;
      const response = await fetchImplementation(
        buildMediaObjectUrl(mediaWorkerUrl, photo.file_url),
        { headers: { authorization: `Bearer ${accessToken}` } },
      );
      if (!response.ok) {
        throw new AppError('UPLOAD-1', {
          message: 'Media request was refused',
          context: { status: response.status },
        });
      }
      contents[index] = new Uint8Array(await response.arrayBuffer());
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(GALLERY_ALBUM_PARALLEL_FETCHES, photos.length) }, fetchNext),
  );
  const names = uniqueZipEntryNames(photos.map((photo) => galleryPhotoDownload(photo).fileName));
  return {
    fileName: galleryAlbumFileName(now),
    contentType: GALLERY_ALBUM_CONTENT_TYPE,
    content: createStoredZip(
      photos.map((_, index) => ({ name: names[index]!, content: contents[index]! })),
      now,
    ),
    photoCount: photos.length,
  };
}
