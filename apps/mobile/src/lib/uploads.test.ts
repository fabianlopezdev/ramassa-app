import { describe, expect, test } from 'bun:test';
import { localImageOf } from './uploads';

const bytes = new Uint8Array(4);

describe('the phone upload hashes images it can find on the device (RAPP-991)', () => {
  test('a compressed image keeps its location and size', () => {
    expect(
      localImageOf({
        data: bytes,
        contentType: 'image/jpeg',
        byteLength: 4,
        uri: 'file:///photo.jpg',
        width: 1600,
        height: 1200,
      } as Parameters<typeof localImageOf>[0]),
    ).toEqual({ uri: 'file:///photo.jpg', width: 1600, height: 1200 });
  });

  test('a document, or an image with no location, is not hashed', () => {
    expect(localImageOf({ data: bytes, contentType: 'application/pdf', byteLength: 4 })).toBeNull();
    expect(localImageOf({ data: bytes, contentType: 'image/png', byteLength: 4 })).toBeNull();
  });
});
