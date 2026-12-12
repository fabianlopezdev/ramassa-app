import {
  forgetMediaPlaceholders,
  rememberPlaceholderFromBlob,
  useMediaPlaceholderUrl,
} from '@/lib/media-placeholders';
import { logger } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useEffect, useState } from 'react';
import { AppError } from '@ramassa/shared/errors';
import { buildMediaObjectUrl } from '@ramassa/shared/upload-client';

export interface AuthenticatedMediaImageProps {
  readonly objectKeyOrUrl: string;
  readonly mediaWorkerUrl: string;
  readonly accessToken: string | undefined;
  readonly alt: string;
  readonly className?: string;
}

export interface LoadAuthenticatedMediaObjectOptions {
  readonly objectKey: string;
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly fetchImplementation?: (
    input: Parameters<typeof fetch>[0],
    init?: Parameters<typeof fetch>[1],
  ) => Promise<Response>;
  readonly createObjectUrl?: (blob: Blob) => string;
}

export async function loadAuthenticatedMediaObjectUrl(
  options: LoadAuthenticatedMediaObjectOptions,
): Promise<string> {
  const response = await (options.fetchImplementation ?? fetch)(
    buildMediaObjectUrl(options.mediaWorkerUrl, options.objectKey),
    { headers: { authorization: `Bearer ${options.accessToken}` } },
  );
  if (!response.ok) {
    throw new AppError('UPLOAD-1', {
      message: 'Media request was refused',
      context: { status: response.status },
    });
  }
  return (options.createObjectUrl ?? URL.createObjectURL)(await response.blob());
}

/**
 * Saves a stored file on the computer under its own name: an internal
 * document (RAPP-1004) or the file of a document in Ajuda (RAPP-1039).
 */
export async function downloadMediaObject(
  options: LoadAuthenticatedMediaObjectOptions & { readonly fileName: string },
): Promise<void> {
  saveObjectUrlAsFile(await loadAuthenticatedMediaObjectUrl(options), options.fileName);
}

/** Saves a local blob URL on the computer under the given name, then lets it go. */
function saveObjectUrlAsFile(objectUrl: string, fileName: string): void {
  const anchor = window.document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

/** Saves a file the dashboard made, such as the zip of a gallery album (RAPP-1036). */
export function saveFileOnComputer(file: {
  readonly content: Uint8Array<ArrayBuffer>;
  readonly contentType: string;
  readonly fileName: string;
}): void {
  saveObjectUrlAsFile(
    URL.createObjectURL(new Blob([file.content], { type: file.contentType })),
    file.fileName,
  );
}

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/** How many loaded images the dashboard keeps for the session; the oldest goes first. */
const LOADED_MEDIA_LIMIT = 400;
/** Loaded images by object key, as local blob URLs, oldest first. */
const loadedMedia = new Map<string, string>();
/** Downloads in flight by object key, shared by every image showing that key. */
const loadingMedia = new Map<string, Promise<string>>();

function keepLoadedMedia(objectKey: string, objectUrl: string): void {
  loadedMedia.delete(objectKey);
  loadedMedia.set(objectKey, objectUrl);
  for (const [oldKey, oldUrl] of loadedMedia) {
    if (loadedMedia.size <= LOADED_MEDIA_LIMIT) break;
    loadedMedia.delete(oldKey);
    URL.revokeObjectURL(oldUrl);
  }
}

/** One download per key at a time; the result is kept for the session. */
function loadMediaOnce(
  objectKey: string,
  mediaWorkerUrl: string,
  accessToken: string,
): Promise<string> {
  const inFlight = loadingMedia.get(objectKey);
  if (inFlight !== undefined) return inFlight;
  const loading = loadAuthenticatedMediaObjectUrl({
    objectKey,
    mediaWorkerUrl,
    accessToken,
    // The bytes are here anyway: an image without a blur gets one (RAPP-991).
    createObjectUrl: (blob) => {
      void rememberPlaceholderFromBlob(objectKey, blob);
      return URL.createObjectURL(blob);
    },
  })
    .then((objectUrl) => {
      keepLoadedMedia(objectKey, objectUrl);
      return objectUrl;
    })
    .finally(() => loadingMedia.delete(objectKey));
  loadingMedia.set(objectKey, loading);
  return loading;
}

/** Drops every kept image, at sign-out and in tests. */
function forgetLoadedMedia(): void {
  for (const objectUrl of loadedMedia.values()) URL.revokeObjectURL(objectUrl);
  loadedMedia.clear();
  loadingMedia.clear();
}

// A signed-out tab keeps nothing it showed, so the next person signing in on
// it never sees the last one's images (RAPP-991).
supabase.auth.onAuthStateChange((event) => {
  if (event === 'SIGNED_OUT') {
    forgetLoadedMedia();
    forgetMediaPlaceholders();
  }
});

/**
 * A displayable link for a protected media object: browser image elements
 * cannot attach an Authorization header, so the object is fetched first and
 * handed over as a local blob URL. Loaded images are kept for the session
 * (RAPP-991), so going back to a page, or the same avatar in two places, shows
 * at once without a new download. An absolute http(s) link is returned as it
 * is; null while loading, when signed out, or on failure.
 */
export function useAuthenticatedMediaUrl(
  objectKeyOrUrl: string | null,
  mediaWorkerUrl: string,
  accessToken: string | undefined,
): string | null {
  const absoluteUrl =
    objectKeyOrUrl !== null && isAbsoluteHttpUrl(objectKeyOrUrl) ? objectKeyOrUrl : null;
  const objectKey = objectKeyOrUrl !== null && absoluteUrl === null ? objectKeyOrUrl : null;
  const keptUrl = objectKey === null ? undefined : loadedMedia.get(objectKey);
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);

  useEffect(() => {
    if (
      objectKey === null ||
      loadedMedia.has(objectKey) ||
      mediaWorkerUrl.length === 0 ||
      accessToken === undefined
    ) {
      return undefined;
    }
    let active = true;
    void loadMediaOnce(objectKey, mediaWorkerUrl, accessToken)
      .then((url) => {
        if (active) setLoaded({ key: objectKey, url });
      })
      .catch(() => {
        if (active) logger.warn('media image could not be loaded', { code: 'UPLOAD-1' });
      });
    return () => {
      active = false;
    };
  }, [accessToken, mediaWorkerUrl, objectKey]);

  if (absoluteUrl !== null) return absoluteUrl;
  if (accessToken === undefined) return null;
  return keptUrl ?? (loaded !== null && loaded.key === objectKey ? loaded.url : null);
}

/**
 * What an image element shows (RAPP-991): the image once it has loaded, its
 * blurhash stand-in until then, or null when neither is known yet. Every
 * dashboard image of an uploaded file reads its source here.
 */
export function useMediaImageSource(
  objectKeyOrUrl: string | null,
  mediaWorkerUrl: string,
  accessToken: string | undefined,
): string | null {
  const resolvedUrl = useAuthenticatedMediaUrl(objectKeyOrUrl, mediaWorkerUrl, accessToken);
  const placeholderUrl = useMediaPlaceholderUrl(
    objectKeyOrUrl !== null && !isAbsoluteHttpUrl(objectKeyOrUrl) ? objectKeyOrUrl : null,
  );
  return resolvedUrl ?? placeholderUrl;
}

export function AuthenticatedMediaImage({
  objectKeyOrUrl,
  mediaWorkerUrl,
  accessToken,
  alt,
  className,
}: AuthenticatedMediaImageProps) {
  const source = useMediaImageSource(objectKeyOrUrl, mediaWorkerUrl, accessToken);
  return source === null ? null : (
    <img src={source} alt={alt} className={className} loading="lazy" />
  );
}
