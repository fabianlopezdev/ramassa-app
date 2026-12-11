/**
 * A gallery photo as a file for the share sheet (RAPP-1036), where she saves
 * it to her photos or sends it on. The photo is fetched through the media
 * Worker with her own session, so she gets the same file the gallery already
 * shows her and no public address is made for it. A pure module, so the unit
 * tests run without the app's Supabase client or the native share sheet.
 */
import { AppError } from '@ramassa/shared/errors';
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
