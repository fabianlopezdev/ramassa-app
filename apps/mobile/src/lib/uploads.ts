/**
 * The phone's upload (RAPP-991): the shared `uploadFile`, plus a blurhash for
 * every image it sends. The hash is made on the device from the compressed
 * image it already has (expo-image, native), and recorded against the new
 * object key, so the dashboard and the app can show a blur while the image
 * loads. Every upload in the app imports `uploadFile` from here.
 *
 * The hash never holds the upload up and never fails it: it runs after the
 * upload has succeeded, and a failure is only logged. Web builds skip it
 * (expo-image hashes on Android and iOS only); the dashboard makes the hash
 * the first time it shows such an image.
 *
 * expo-image, the Supabase client and the logger are loaded only when a hash
 * is made, and the platform is read from
 * Expo's build-time `EXPO_OS`, so the modules that upload stay importable in
 * unit tests, where there is no native runtime and nothing is hashed.
 */

import { toAppError } from '@ramassa/shared/errors';
import {
  MEDIA_PLACEHOLDER_COMPONENTS,
  recordMediaPlaceholder,
} from '@ramassa/shared/media-placeholders';
import {
  uploadFile as uploadSharedFile,
  type UploadFileOptions,
} from '@ramassa/shared/upload-client';

/** A prepared image that still knows where it lives on the device. */
interface LocalImage {
  readonly uri: string;
  readonly width: number;
  readonly height: number;
}

/** The device image behind a prepared file, when it is an image that kept its location and size. */
export function localImageOf(file: UploadFileOptions['file']): LocalImage | null {
  if (!file.contentType.startsWith('image/')) return null;
  const candidate = file as Partial<LocalImage>;
  return typeof candidate.uri === 'string' &&
    typeof candidate.width === 'number' &&
    typeof candidate.height === 'number' &&
    candidate.width > 0 &&
    candidate.height > 0
    ? { uri: candidate.uri, width: candidate.width, height: candidate.height }
    : null;
}

async function recordPlaceholder(objectKey: string, image: LocalImage): Promise<void> {
  const [{ Image }, { supabase }, { logger }] = await Promise.all([
    import('expo-image'),
    import('./supabase'),
    import('./observability'),
  ]);
  try {
    const blurhash = await Image.generateBlurhashAsync(image.uri, [
      MEDIA_PLACEHOLDER_COMPONENTS.x,
      MEDIA_PLACEHOLDER_COMPONENTS.y,
    ]);
    if (blurhash === null) return;
    await recordMediaPlaceholder(supabase, objectKey, {
      blurhash,
      width: image.width,
      height: image.height,
    });
  } catch (error) {
    logger.warn('media_placeholder.record_failed', { error: toAppError(error) });
  }
}

/** `uploadFile` from `@ramassa/shared/upload-client`, recording a blurhash for an image. */
export async function uploadFile(options: UploadFileOptions): ReturnType<typeof uploadSharedFile> {
  const result = await uploadSharedFile(options);
  const platform = process.env.EXPO_OS;
  const image = platform === 'ios' || platform === 'android' ? localImageOf(options.file) : null;
  if (result.ok && image !== null) {
    // A failure to load the hashing modules is as harmless as a failed hash.
    recordPlaceholder(result.value.objectKey, image).catch(() => undefined);
  }
  return result;
}
