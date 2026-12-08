/**
 * One image from the computer into the media store (RAPP-1008, RAPP-1009):
 * checks the type, compresses it like every dashboard upload (ADR-013),
 * uploads it to the folder and records its blurhash (RAPP-991).
 */
import { rememberPlaceholderFromBlob } from '@/lib/media-placeholders';
import { mediaWorkerUrl } from '@/lib/media-worker';
import { AppError } from '@ramassa/shared/errors';
import { compressBrowserImage } from '@ramassa/shared/image-compression';
import { uploadContentTypeSchema, type UploadFolder } from '@ramassa/shared/schemas';
import { uploadFile } from '@ramassa/shared/upload-client';

export interface UploadedDashboardImage {
  readonly objectKey: string;
  readonly byteLength: number;
}

export async function uploadDashboardImage(options: {
  readonly file: File;
  readonly folder: UploadFolder;
  readonly accessToken: string;
  readonly onProgress?: (value: number) => void;
}): Promise<UploadedDashboardImage> {
  if (mediaWorkerUrl.length === 0) throw new AppError('UPLOAD-1');
  const contentType = uploadContentTypeSchema.safeParse(options.file.type);
  if (!contentType.success || !contentType.data.startsWith('image/')) {
    throw new AppError('UPLOAD-2');
  }
  const image = await compressBrowserImage({
    data: options.file,
    contentType: contentType.data,
    byteLength: options.file.size,
  });
  const uploaded = await uploadFile({
    mediaWorkerUrl,
    accessToken: options.accessToken,
    folder: options.folder,
    file: image,
    onProgress: options.onProgress,
  });
  if (!uploaded.ok) throw uploaded.error;
  // The blur for the first person who opens it (RAPP-991); never fails loudly.
  if (image.data instanceof Blob) {
    void rememberPlaceholderFromBlob(uploaded.value.objectKey, image.data);
  }
  return { objectKey: uploaded.value.objectKey, byteLength: image.byteLength };
}
