import { rememberPlaceholderFromBlob, useMediaPlaceholderUrl } from '@/lib/media-placeholders';
import { logger } from '@/lib/observability';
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

function isAbsoluteHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * A displayable link for a protected media object: browser image elements
 * cannot attach an Authorization header, so the object is fetched first and
 * handed over as a short-lived local blob URL. An absolute http(s) link is
 * returned as it is; null while loading, when signed out, or on failure.
 */
export function useAuthenticatedMediaUrl(
  objectKeyOrUrl: string | null,
  mediaWorkerUrl: string,
  accessToken: string | undefined,
): string | null {
  const absoluteUrl =
    objectKeyOrUrl !== null && isAbsoluteHttpUrl(objectKeyOrUrl) ? objectKeyOrUrl : null;
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(absoluteUrl);

  useEffect(() => {
    setResolvedUrl(absoluteUrl);
    if (
      objectKeyOrUrl === null ||
      absoluteUrl !== null ||
      mediaWorkerUrl.length === 0 ||
      accessToken === undefined
    ) {
      return undefined;
    }

    const controller = new AbortController();
    let objectUrl: string | undefined;
    void loadAuthenticatedMediaObjectUrl({
      objectKey: objectKeyOrUrl,
      mediaWorkerUrl,
      accessToken,
      fetchImplementation: (input, init) => fetch(input, { ...init, signal: controller.signal }),
      // The bytes are here anyway: an image without a blur gets one (RAPP-991).
      createObjectUrl: (blob) => {
        void rememberPlaceholderFromBlob(objectKeyOrUrl, blob);
        return URL.createObjectURL(blob);
      },
    })
      .then((loadedUrl) => {
        objectUrl = loadedUrl;
        if (controller.signal.aborted) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setResolvedUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          logger.warn('media image could not be loaded', { code: 'UPLOAD-1' });
        }
      });

    return () => {
      controller.abort();
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl);
    };
  }, [absoluteUrl, accessToken, mediaWorkerUrl, objectKeyOrUrl]);

  return resolvedUrl;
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
