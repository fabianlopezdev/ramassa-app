/**
 * A gallery photo, or every photo on view as one zip, as a file for the share
 * sheet (RAPP-1036), where she saves it or sends it on. The photo is fetched through the media
 * Worker with her own session, so she gets the same file the gallery already
 * shows her and no public address is made for it. A pure module, so the unit
 * tests run without the app's Supabase client or the native share sheet.
 */
import { AppError } from '@ramassa/shared/errors';
import { fetchGalleryAlbum, type FetchGalleryAlbumOptions } from '@ramassa/shared/gallery-album';
import { galleryPhotoDownload, type MediaItemRow } from '@ramassa/shared/media';
import { buildMediaObjectUrl } from '@ramassa/shared/upload-client';
import { documentUti } from './document-file';
import type { SharedFile } from './shared-file';

export interface FetchGalleryPhotoFileOptions {
  readonly item: Pick<MediaItemRow, 'file_url'>;
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  /** The title of the share sheet on Android. */
  readonly dialogTitle: string;
  readonly fetchImplementation?: typeof fetch;
}

export async function fetchGalleryPhotoFile({
  item,
  mediaWorkerUrl,
  accessToken,
  dialogTitle,
  fetchImplementation = fetch,
}: FetchGalleryPhotoFileOptions): Promise<SharedFile> {
  const response = await fetchImplementation(buildMediaObjectUrl(mediaWorkerUrl, item.file_url), {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new AppError('UPLOAD-1');
  const { fileName, contentType } = galleryPhotoDownload(item);
  return {
    name: fileName,
    content: new Uint8Array(await response.arrayBuffer()),
    mimeType: contentType,
    uti: documentUti(contentType),
    dialogTitle,
  };
}

/**
 * Every photo of the gallery view in one zip (RAPP-1036). The share sheet takes
 * one file per call, so a single zip is how the whole album goes in one go:
 * she keeps it in Files or a drive, or sends it on. Putting many photos
 * straight into her photo library needs a native piece the app does not have.
 */
export async function fetchGalleryAlbumFile({
  dialogTitle,
  ...options
}: FetchGalleryAlbumOptions & { readonly dialogTitle: string }): Promise<SharedFile> {
  const album = await fetchGalleryAlbum(options);
  return {
    name: album.fileName,
    content: album.content,
    mimeType: album.contentType,
    uti: documentUti(album.contentType),
    dialogTitle,
  };
}
