import { expect, mock, test } from 'bun:test';
import { fetchGalleryPhotoFile } from './gallery-photo-file';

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
