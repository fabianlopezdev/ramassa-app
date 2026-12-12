import { describe, expect, test } from 'bun:test';
import { AppError } from './errors';
import { fetchGalleryAlbum, galleryAlbumFileName, galleryAlbumPhotos } from './gallery-album';

const folder =
  '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000011/2026/12';
const photo = (name: string) => ({ file_type: 'image' as const, file_url: `${folder}/${name}` });
const video = { file_type: 'video' as const, file_url: `${folder}/clip.mp4` };
const mediaWorkerUrl = 'https://media.example.com';

function fakeFetch(failing: ReadonlySet<string> = new Set()) {
  const requests: { url: string; authorization: string | null }[] = [];
  const implementation = async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, authorization: new Headers(init?.headers).get('authorization') });
    const name = url.split('/').pop() ?? '';
    if (failing.has(name)) return new Response(null, { status: 403 });
    return new Response(new TextEncoder().encode(`bytes of ${name}`));
  };
  return { requests, implementation };
}

/** The names and contents of a stored zip, read from its central directory. */
function readStoredZip(zip: Uint8Array): Record<string, string> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const decoder = new TextDecoder();
  const end = zip.length - 22;
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const files: Record<string, string> = {};
  for (let index = 0; index < count; index += 1) {
    const size = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = decoder.decode(zip.subarray(offset + 46, offset + 46 + nameLength));
    const localNameLength = view.getUint16(localOffset + 26, true);
    const start = localOffset + 30 + localNameLength;
    files[name] = decoder.decode(zip.subarray(start, start + size));
    offset += 46 + nameLength;
  }
  return files;
}

describe('galleryAlbumPhotos', () => {
  test('keeps the photos in their order and leaves videos out', () => {
    expect(galleryAlbumPhotos([photo('a.jpg'), video, photo('b.webp')])).toEqual([
      photo('a.jpg'),
      photo('b.webp'),
    ]);
  });
});

describe('galleryAlbumFileName', () => {
  test('names the zip after the gallery and the day in Madrid', () => {
    // 23:30 in UTC is already the next day in Madrid.
    expect(galleryAlbumFileName(new Date('2026-12-12T23:30:00Z'))).toBe('galeria-2026-12-13.zip');
  });
});

describe('fetchGalleryAlbum', () => {
  test('fetches every photo with her session and packs them into one zip', async () => {
    const { requests, implementation } = fakeFetch();
    const album = await fetchGalleryAlbum({
      items: [
        photo('a.jpg'),
        video,
        photo('b.png'),
        photo('c.jpg'),
        photo('d.jpg'),
        photo('e.jpg'),
      ],
      mediaWorkerUrl,
      accessToken: 'session-token',
      fetchImplementation: implementation,
      now: new Date('2026-12-12T10:00:00Z'),
    });
    expect(album.fileName).toBe('galeria-2026-12-12.zip');
    expect(album.contentType).toBe('application/zip');
    expect(album.photoCount).toBe(5);
    expect(requests).toHaveLength(5);
    expect(requests.every((request) => request.authorization === 'Bearer session-token')).toBe(
      true,
    );
    expect(requests.some((request) => request.url.endsWith('clip.mp4'))).toBe(false);
    expect(readStoredZip(album.content)).toEqual({
      'a.jpg': 'bytes of a.jpg',
      'b.png': 'bytes of b.png',
      'c.jpg': 'bytes of c.jpg',
      'd.jpg': 'bytes of d.jpg',
      'e.jpg': 'bytes of e.jpg',
    });
  });

  test('one refused photo stops the album with UPLOAD-1', async () => {
    const { implementation } = fakeFetch(new Set(['b.jpg']));
    const failure = await fetchGalleryAlbum({
      items: [photo('a.jpg'), photo('b.jpg')],
      mediaWorkerUrl,
      accessToken: 'session-token',
      fetchImplementation: implementation,
    }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AppError);
    expect((failure as AppError).code).toBe('UPLOAD-1');
  });

  test('a view with no photo is VALIDATION-1 and fetches nothing', async () => {
    const { requests, implementation } = fakeFetch();
    const failure = await fetchGalleryAlbum({
      items: [video],
      mediaWorkerUrl,
      accessToken: 'session-token',
      fetchImplementation: implementation,
    }).catch((error: unknown) => error);
    expect((failure as AppError).code).toBe('VALIDATION-1');
    expect(requests).toHaveLength(0);
  });
});
