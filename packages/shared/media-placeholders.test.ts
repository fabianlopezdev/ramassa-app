import { describe, expect, test } from 'bun:test';
import {
  decodeMediaPlaceholder,
  encodeMediaPlaceholder,
  placeholderDecodeSize,
  placeholderSampleSize,
} from './media-placeholders';

/** A width x height image, left half red and right half blue. */
function twoColourPixels(width: number, height: number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const left = x < width / 2;
      pixels.set([left ? 220 : 20, 30, left ? 20 : 220, 255], at);
    }
  }
  return pixels;
}

describe('media placeholders (RAPP-991)', () => {
  test('a shrunk image keeps its aspect ratio and never grows', () => {
    expect(placeholderSampleSize(4000, 3000)).toEqual({ width: 32, height: 24 });
    expect(placeholderSampleSize(900, 1600)).toEqual({ width: 18, height: 32 });
    expect(placeholderSampleSize(10, 8)).toEqual({ width: 10, height: 8 });
  });

  test('a hash is 4x3 components, 28 characters, and the database check accepts it', () => {
    const hash = encodeMediaPlaceholder(twoColourPixels(32, 24), 32, 24);
    expect(hash).toHaveLength(28);
    // The same pattern as media_placeholders_blurhash_format in the migration.
    expect(hash).toMatch(/^[0-9A-Za-z#$%*+,.:;=?@[\]^_{|}~-]{6,120}$/);
  });

  test('a decoded hash keeps the image colours where they were', () => {
    const hash = encodeMediaPlaceholder(twoColourPixels(32, 24), 32, 24);
    const { width, height } = placeholderDecodeSize({ blurhash: hash, width: 4000, height: 3000 });
    expect({ width, height }).toEqual({ width: 32, height: 24 });
    const pixels = decodeMediaPlaceholder(hash, width, height);
    expect(pixels).not.toBeNull();
    const leftRed = pixels?.[(12 * width + 2) * 4] ?? 0;
    const rightRed = pixels?.[(12 * width + 29) * 4] ?? 0;
    expect(leftRed).toBeGreaterThan(rightRed);
  });

  test('an invalid hash decodes to nothing', () => {
    expect(decodeMediaPlaceholder('not a hash', 32, 32)).toBeNull();
  });
});
