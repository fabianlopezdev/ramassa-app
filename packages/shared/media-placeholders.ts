/**
 * Blurhash stand-ins for uploaded images (RAPP-991).
 *
 * Every uploaded image has one row in `media_placeholders`, keyed by its media
 * object key. The apps show the decoded hash in the image's place until the
 * real image arrives. The dashboard, the phone app and the backfill script all
 * make hashes the same way, through the constants and functions here, so a
 * hash looks the same whoever wrote it.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { decode, encode, isBlurhashValid } from 'blurhash';
import { AppError } from './errors';
import type { Database } from './types/database';

type Client = SupabaseClient<Database>;

/** Four columns by three rows of colour: the usual blurhash detail, ~28 characters. */
export const MEDIA_PLACEHOLDER_COMPONENTS = { x: 4, y: 3 } as const;

/**
 * The longest edge, in pixels, an image is shrunk to before hashing. Blurhash
 * keeps only a dozen colours, so more pixels cost time and change nothing.
 */
export const MEDIA_PLACEHOLDER_SAMPLE_EDGE = 32;

/** The size a hash is decoded at: stretched to fill the image's box, it reads as a blur. */
export const MEDIA_PLACEHOLDER_DECODE_EDGE = 32;

/** `media_placeholders_for` reads at most this many keys per call. */
const KEYS_PER_CALL = 200;

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The shape of an uploaded image's object key,
 * `<orgId>/<folder>/<uploaderId>/.../<name>.<jpg|png|webp>`, written so it
 * reads the same as a JavaScript and a Postgres regular expression (the
 * backfill scans the database with it).
 */
export const MEDIA_IMAGE_KEY_PATTERN = `${UUID}/[a-z-]+/${UUID}/[A-Za-z0-9/_.-]+[.](?:jpe?g|png|webp)`;

/** How deep and how many values `collectMediaImageKeys` looks through, so a huge payload stays cheap. */
const COLLECT_MAX_DEPTH = 8;
const COLLECT_MAX_VALUES = 20_000;

/**
 * Every image key found anywhere in loaded data (objects, arrays, maps, sets,
 * and keys inside longer text such as rich content), without repeats. A page
 * uses it to ask for all its blurhashes at once, before it draws.
 */
export function collectMediaImageKeys(data: unknown): string[] {
  const pattern = new RegExp(MEDIA_IMAGE_KEY_PATTERN, 'g');
  const keys = new Set<string>();
  let seen = 0;
  const visit = (value: unknown, depth: number): void => {
    seen += 1;
    if (seen > COLLECT_MAX_VALUES || depth > COLLECT_MAX_DEPTH) return;
    if (typeof value === 'string') {
      for (const match of value.matchAll(pattern)) keys.add(match[0]);
    } else if (Array.isArray(value) || value instanceof Set) {
      for (const item of value) visit(item, depth + 1);
    } else if (value instanceof Map) {
      for (const item of value.values()) visit(item, depth + 1);
    } else if (typeof value === 'object' && value !== null) {
      for (const item of Object.values(value)) visit(item, depth + 1);
    }
  };
  visit(data, 0);
  return [...keys];
}

export interface MediaPlaceholder {
  readonly blurhash: string;
  /** The original image's size, for its aspect ratio. */
  readonly width: number;
  readonly height: number;
}

/** The size to shrink an image to before hashing, keeping its aspect ratio. */
export function placeholderSampleSize(
  width: number,
  height: number,
): { readonly width: number; readonly height: number } {
  const scale = MEDIA_PLACEHOLDER_SAMPLE_EDGE / Math.max(width, height, 1);
  return {
    width: Math.max(1, Math.round(width * Math.min(scale, 1))),
    height: Math.max(1, Math.round(height * Math.min(scale, 1))),
  };
}

/** The hash of an image's RGBA pixels, already shrunk with `placeholderSampleSize`. */
export function encodeMediaPlaceholder(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): string {
  return encode(
    pixels,
    width,
    height,
    MEDIA_PLACEHOLDER_COMPONENTS.x,
    MEDIA_PLACEHOLDER_COMPONENTS.y,
  );
}

/** The RGBA pixels of a hash, at `width` x `height`; null when the hash is not valid. */
export function decodeMediaPlaceholder(
  blurhash: string,
  width: number,
  height: number,
): Uint8ClampedArray | null {
  if (!isBlurhashValid(blurhash).result) return null;
  return decode(blurhash, width, height);
}

/** The decode size for a hash: the longest edge at `MEDIA_PLACEHOLDER_DECODE_EDGE`, aspect kept. */
export function placeholderDecodeSize(placeholder: MediaPlaceholder): {
  readonly width: number;
  readonly height: number;
} {
  const scale = MEDIA_PLACEHOLDER_DECODE_EDGE / Math.max(placeholder.width, placeholder.height, 1);
  return {
    width: Math.max(1, Math.round(placeholder.width * scale)),
    height: Math.max(1, Math.round(placeholder.height * scale)),
  };
}

/**
 * The hashes of the given media keys that have one, in the caller's
 * organization. Keys without a hash are absent from the map.
 */
export async function fetchMediaPlaceholders(
  client: Client,
  objectKeys: readonly string[],
): Promise<Map<string, MediaPlaceholder>> {
  const found = new Map<string, MediaPlaceholder>();
  const unique = [...new Set(objectKeys)];
  for (let start = 0; start < unique.length; start += KEYS_PER_CALL) {
    const { data, error } = await client.rpc('media_placeholders_for', {
      p_object_keys: unique.slice(start, start + KEYS_PER_CALL),
    });
    if (error !== null) throw new AppError('DB-1', { message: error.message });
    for (const row of data ?? []) {
      found.set(row.object_key, { blurhash: row.blurhash, width: row.width, height: row.height });
    }
  }
  return found;
}

/** Stores the hash of one media key; the first hash written for a key is kept. */
export async function recordMediaPlaceholder(
  client: Client,
  objectKey: string,
  placeholder: MediaPlaceholder,
): Promise<void> {
  const { error } = await client.rpc('record_media_placeholder', {
    p_object_key: objectKey,
    p_blurhash: placeholder.blurhash,
    p_width: Math.round(placeholder.width),
    p_height: Math.round(placeholder.height),
  });
  if (error !== null) throw new AppError('DB-1', { message: error.message });
}
