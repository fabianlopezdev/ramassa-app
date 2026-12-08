/**
 * One dashboard image upload (RAPP-1008, RAPP-1009): the type is checked
 * before anything is sent, and the stored key and compressed size come back.
 */
import { expect, mock, test } from 'bun:test';

const compressed = new Blob([new Uint8Array(120)], { type: 'image/jpeg' });
const compressBrowserImage = mock(async () => ({
  data: compressed,
  contentType: 'image/jpeg' as const,
  byteLength: compressed.size,
}));
type UploadAnswer = { ok: true; value: { objectKey: string } };
const uploadFile = mock<(options: unknown) => Promise<UploadAnswer>>(async () => ({
  ok: true,
  value: { objectKey: 'org/gallery/person/2026/12/photo.jpg' },
}));
const rememberPlaceholderFromBlob = mock(async () => undefined);

mock.module('@/lib/media-worker', () => ({ mediaWorkerUrl: 'https://media.test' }));
mock.module('@/lib/media-placeholders', () => ({ rememberPlaceholderFromBlob }));
mock.module('@ramassa/shared/image-compression', () => ({ compressBrowserImage }));
mock.module('@ramassa/shared/upload-client', () => ({ uploadFile }));

const { uploadDashboardImage } = await import('./upload-image');

test('a PDF is refused with UPLOAD-2 before any upload', async () => {
  const file = new File([new Uint8Array(10)], 'menu.pdf', { type: 'application/pdf' });
  await expect(
    uploadDashboardImage({ file, folder: 'gallery', accessToken: 'token' }),
  ).rejects.toMatchObject({ code: 'UPLOAD-2' });
  expect(compressBrowserImage).not.toHaveBeenCalled();
  expect(uploadFile).not.toHaveBeenCalled();
});

test('a photo is compressed, uploaded to the folder and its key and size come back', async () => {
  const file = new File([new Uint8Array(4000)], 'photo.jpg', { type: 'image/jpeg' });
  const onProgress = mock(() => undefined);
  const uploaded = await uploadDashboardImage({
    file,
    folder: 'forum',
    accessToken: 'token',
    onProgress,
  });
  expect(uploaded).toEqual({
    objectKey: 'org/gallery/person/2026/12/photo.jpg',
    byteLength: compressed.size,
  });
  expect(uploadFile).toHaveBeenCalledTimes(1);
  expect(uploadFile.mock.calls[0]?.[0]).toMatchObject({
    mediaWorkerUrl: 'https://media.test',
    accessToken: 'token',
    folder: 'forum',
    onProgress,
  });
  expect(rememberPlaceholderFromBlob).toHaveBeenCalledWith(
    'org/gallery/person/2026/12/photo.jpg',
    compressed,
  );
});
