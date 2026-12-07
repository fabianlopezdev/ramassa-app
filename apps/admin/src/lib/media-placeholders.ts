/**
 * Blurhash stand-ins in the dashboard (RAPP-991).
 *
 * `useMediaPlaceholderUrl(key)` gives a tiny blurred image (a data URL) for a
 * media key while the real image loads. Keys asked for in the same moment are
 * read in one call, and every answer is kept for the session, so a page of
 * forty photos costs one request.
 *
 * A page whose loader returns through `withMediaPlaceholders` reads the hashes
 * of every image in its data before it draws, so the blur is there on the first
 * paint (no grey frame while a second request runs).
 *
 * When the dashboard downloads an image that has no hash yet, it makes one
 * from the bytes it already holds and records it (`rememberPlaceholderFromBlob`),
 * so the next person sees the blur. That covers uploads from phone builds that
 * do not hash yet and anything the backfill missed.
 */

import { logger } from '@/lib/observability';
import { supabase } from '@/lib/supabase';
import { useEffect, useState } from 'react';
import {
  collectMediaImageKeys,
  decodeMediaPlaceholder,
  encodeMediaPlaceholder,
  fetchMediaPlaceholders,
  placeholderDecodeSize,
  placeholderSampleSize,
  recordMediaPlaceholder,
  type MediaPlaceholder,
} from '@ramassa/shared/media-placeholders';

/** Every key asked about this session: its hash, or null when it has none. */
const known = new Map<string, Promise<MediaPlaceholder | null>>();
/** Answers that have arrived, readable during a render. */
const answered = new Map<string, MediaPlaceholder | null>();
/** Keys waiting for the next batched read, with how to answer each. */
let waiting = new Map<string, (placeholder: MediaPlaceholder | null) => void>();
/** Decoded data URLs by hash: decoding is the expensive part. */
const dataUrls = new Map<string, string | null>();

function readWaitingKeys(): void {
  const batch = waiting;
  waiting = new Map();
  void fetchMediaPlaceholders(supabase, [...batch.keys()])
    .then((found) => {
      for (const [key, answer] of batch) {
        const placeholder = found.get(key) ?? null;
        answered.set(key, placeholder);
        answer(placeholder);
      }
    })
    .catch(() => {
      logger.warn('media placeholders could not be read', { code: 'DB-1' });
      for (const [key, answer] of batch) {
        // Not remembered as missing: a later look may succeed.
        known.delete(key);
        answer(null);
      }
    });
}

/** The hash of one media key, or null; asked together with every key asked in the same moment. */
export function loadMediaPlaceholder(objectKey: string): Promise<MediaPlaceholder | null> {
  const cached = known.get(objectKey);
  if (cached !== undefined) return cached;
  const pending = new Promise<MediaPlaceholder | null>((resolve) => {
    if (waiting.size === 0) queueMicrotask(readWaitingKeys);
    waiting.set(objectKey, resolve);
  });
  known.set(objectKey, pending);
  return pending;
}

function canvasOf(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/** A hash drawn as a tiny PNG data URL; null where there is no canvas or the hash is invalid. */
export function placeholderDataUrl(placeholder: MediaPlaceholder): string | null {
  const cached = dataUrls.get(placeholder.blurhash);
  if (cached !== undefined) return cached;
  const { width, height } = placeholderDecodeSize(placeholder);
  const pixels = decodeMediaPlaceholder(placeholder.blurhash, width, height);
  const context = pixels === null ? null : canvasOf(width, height)?.getContext('2d');
  let url: string | null = null;
  if (pixels !== null && context !== null && context !== undefined) {
    const image = context.createImageData(width, height);
    image.data.set(pixels);
    context.putImageData(image, 0, 0);
    url = context.canvas.toDataURL('image/png');
  }
  dataUrls.set(placeholder.blurhash, url);
  return url;
}

/** Makes the hash of an image's bytes: shrunk, then encoded. Null when the bytes are not a drawable image. */
export async function placeholderFromBlob(blob: Blob): Promise<MediaPlaceholder | null> {
  if (!blob.type.startsWith('image/') || typeof createImageBitmap !== 'function') return null;
  const bitmap = await createImageBitmap(blob);
  try {
    const sample = placeholderSampleSize(bitmap.width, bitmap.height);
    const context = canvasOf(sample.width, sample.height)?.getContext('2d');
    if (context === null || context === undefined) return null;
    context.drawImage(bitmap, 0, 0, sample.width, sample.height);
    const { data } = context.getImageData(0, 0, sample.width, sample.height);
    return {
      blurhash: encodeMediaPlaceholder(data, sample.width, sample.height),
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Records the hash of an image the dashboard just downloaded, when it has none
 * yet. Never fails loudly: a missing blur is not worth an error.
 */
export async function rememberPlaceholderFromBlob(objectKey: string, blob: Blob): Promise<void> {
  try {
    if ((await loadMediaPlaceholder(objectKey)) !== null) return;
    const placeholder = await placeholderFromBlob(blob);
    if (placeholder === null) return;
    await recordMediaPlaceholder(supabase, objectKey, placeholder);
    known.set(objectKey, Promise.resolve(placeholder));
    answered.set(objectKey, placeholder);
  } catch {
    logger.warn('media placeholder could not be recorded', { code: 'DB-1' });
  }
}

/** How long a page waits for its blurhashes before it draws without them. */
const PRIME_WAIT_MS = 400;

/**
 * Reads the hashes of these keys in one request and decodes them, waiting at
 * most `PRIME_WAIT_MS`: a slow answer still arrives, the page just does not
 * wait for it.
 */
export async function primeMediaPlaceholders(objectKeys: readonly string[]): Promise<void> {
  if (objectKeys.length === 0) return;
  const decoded = Promise.all(
    objectKeys.map(async (key) => {
      const placeholder = await loadMediaPlaceholder(key);
      if (placeholder !== null) placeholderDataUrl(placeholder);
    }),
  );
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PRIME_WAIT_MS);
  });
  await Promise.race([decoded, timeout]);
  clearTimeout(timer);
}

/**
 * A loader's data, returned once the blurhash of every image in it is known
 * (or after `PRIME_WAIT_MS`), so the page draws with the blur in place:
 * `return withMediaPlaceholders({ items })`.
 */
export async function withMediaPlaceholders<Data>(data: Data): Promise<Data> {
  await primeMediaPlaceholders(collectMediaImageKeys(data));
  return data;
}

/** The decoded stand-in already known for a key, without waiting. */
function knownPlaceholderUrl(objectKey: string | null): string | null {
  if (objectKey === null) return null;
  const placeholder = answered.get(objectKey);
  return placeholder === undefined || placeholder === null ? null : placeholderDataUrl(placeholder);
}

/**
 * The blurred stand-in for a media key, or null while unknown or when it has
 * none. A hash read beforehand (a primed page, an earlier visit) is there on
 * the first render.
 */
export function useMediaPlaceholderUrl(objectKey: string | null): string | null {
  const [loaded, setLoaded] = useState<{ key: string; url: string } | null>(null);
  const known = knownPlaceholderUrl(objectKey);
  useEffect(() => {
    if (objectKey === null || answered.has(objectKey)) return undefined;
    let active = true;
    void loadMediaPlaceholder(objectKey).then((placeholder) => {
      const url = placeholder === null ? null : placeholderDataUrl(placeholder);
      if (active && url !== null) setLoaded({ key: objectKey, url });
    });
    return () => {
      active = false;
    };
  }, [objectKey]);
  return known ?? (loaded !== null && loaded.key === objectKey ? loaded.url : null);
}

/** Forgets every remembered hash: at sign-out and in tests. */
export function forgetMediaPlaceholders(): void {
  known.clear();
  answered.clear();
  waiting.clear();
  dataUrls.clear();
}
