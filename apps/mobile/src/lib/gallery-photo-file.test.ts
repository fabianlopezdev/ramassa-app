import { expect, mock, test } from 'bun:test';
import { fetchGalleryAlbumFile, fetchGalleryPhotoFile } from './gallery-photo-file';

const objectKey =
  '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000011/2026/12/0123456789abcdef0123456789abcdef.jpg';

test('an open gallery photo is fetched through the media Worker with her session (RAPP-1036)', async () => {
  const fetchImplementation = mock<
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => Promise<Response>
  >(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
  const file = await fetchGalleryPhotoFile({
    item: { file_url: objectKey },
    mediaWorkerUrl: 'https://media.example.test',
    accessToken: 'session-token',
    dialogTitle: 'Descarrega',
    fetchImplementation: fetchImplementation as unknown as typeof fetch,
  });
  const [url, init] = fetchImplementation.mock.calls[0]!;
  expect(String(url)).toBe(`https://media.example.test/objects/${objectKey}`);
  expect(init?.headers).toEqual({ authorization: 'Bearer session-token' });
  expect(file).toEqual({
    name: '0123456789abcdef0123456789abcdef.jpg',
    content: new Uint8Array([1, 2, 3]),
    mimeType: 'image/jpeg',
    uti: 'public.jpeg',
    dialogTitle: 'Descarrega',
  });
});

test('a refused photo is an error, and nothing reaches the share sheet (RAPP-1036)', async () => {
  const refused = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch;
  await expect(
    fetchGalleryPhotoFile({
      item: { file_url: objectKey },
      mediaWorkerUrl: 'https://media.example.test',
      accessToken: 'session-token',
      dialogTitle: 'Descarrega',
      fetchImplementation: refused,
    }),
  ).rejects.toMatchObject({ code: 'UPLOAD-1' });
});

test('every photo on view goes to the share sheet as one zip (RAPP-1036)', async () => {
  const fetchImplementation = mock<
    (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => Promise<Response>
  >(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
  const file = await fetchGalleryAlbumFile({
    items: [
      { file_type: 'image', file_url: objectKey },
      { file_type: 'video', file_url: objectKey.replace(/\.jpg$/, '.mp4') },
    ],
    mediaWorkerUrl: 'https://media.example.test',
    accessToken: 'session-token',
    dialogTitle: 'Descarrega totes les fotos',
    fetchImplementation,
    now: new Date('2026-12-12T10:00:00Z'),
  });
  // The video stays out: one request, for the photo.
  expect(fetchImplementation).toHaveBeenCalledTimes(1);
  expect(file).toMatchObject({
    name: 'galeria-2026-12-12.zip',
    mimeType: 'application/zip',
    uti: 'public.zip-archive',
    dialogTitle: 'Descarrega totes les fotos',
  });
  // A zip starts with the local file header signature "PK\x03\x04".
  expect([...(file.content as Uint8Array).subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
});
