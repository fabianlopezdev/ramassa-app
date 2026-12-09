/**
 * "Afegeix a la galeria" on the dashboard (RAPP-1009): one photo, the consent
 * every uploader confirms, then the upload and the gallery item.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import { AppError } from '@ramassa/shared/errors';

const realAuth = await import('@ramassa/shared/auth');
const realMedia = await import('@ramassa/shared/media');
const KEY =
  '5eed0000-0000-4000-8000-000000000000/gallery/5eed0000-0000-4000-8000-000000000002/2026/12/0123456789abcdef0123456789abcdef.jpg';
let uploadAnswer: () => Promise<{ objectKey: string; byteLength: number }> = async () => ({
  objectKey: KEY,
  byteLength: 2048,
});
const uploadDashboardImage = mock<
  (options: unknown) => Promise<{ objectKey: string; byteLength: number }>
>(() => uploadAnswer());
const createMediaItem = mock<(client: unknown, input: unknown) => Promise<string>>(
  async () => '00000000-0000-4000-8000-0000000000cc',
);

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
  adminClientEnv: {},
}));
mock.module('@/lib/upload-image', () => ({ uploadDashboardImage }));
mock.module('@ramassa/shared/auth', () => ({
  ...realAuth,
  useAuth: () => ({ session: { access_token: 'token' }, permissions: new Set() }),
}));
mock.module('@ramassa/shared/media', () => ({ ...realMedia, createMediaItem }));
mock.module('@tanstack/react-router', () => ({
  useRouter: () => ({ invalidate: mock(async () => undefined) }),
}));
if (typeof URL.createObjectURL !== 'function') {
  URL.createObjectURL = () => 'blob:local-photo';
  URL.revokeObjectURL = () => undefined;
}

const { GalleryUploadDialog } = await import('./gallery-upload-dialog');

function open() {
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <GalleryUploadDialog />
    </I18nextProvider>,
  );
  fireEvent.click(view.getByRole('button', { name: 'Afegeix a la galeria' }));
  return view;
}

function pickPhoto(view: ReturnType<typeof open>) {
  const photo = new File([new Uint8Array(100)], 'entrenament.jpg', { type: 'image/jpeg' });
  fireEvent.change(view.getByTestId('gallery-upload-image'), { target: { files: [photo] } });
}

const publish = (view: ReturnType<typeof open>) =>
  view.getByRole('button', { name: 'Publica' }) as HTMLButtonElement;

test('"Publica" waits for a photo and the consent', () => {
  const view = open();
  expect(publish(view).disabled).toBe(true);
  pickPhoto(view);
  expect(publish(view).disabled).toBe(true);
  fireEvent.click(view.getByRole('checkbox'));
  expect(publish(view).disabled).toBe(false);
  view.unmount();
});

test('a photo with consent is uploaded to the gallery and stored as an item', async () => {
  const view = open();
  pickPhoto(view);
  fireEvent.change(view.getByLabelText('Qui ho pot veure?'), { target: { value: 'staff_only' } });
  fireEvent.change(view.getByLabelText('Text opcional'), {
    target: { value: 'Entrenament de dimarts' },
  });
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(publish(view));
  await waitFor(() => expect(createMediaItem).toHaveBeenCalledTimes(1));
  expect(uploadDashboardImage.mock.calls[0]?.[0]).toMatchObject({ folder: 'gallery' });
  expect(createMediaItem.mock.calls[0]?.[1]).toMatchObject({
    fileObjectKey: KEY,
    thumbnailObjectKey: KEY,
    fileType: 'image',
    fileSize: 2048,
    caption: 'Entrenament de dimarts',
    privacyLevel: 'staff_only',
    consentAcknowledged: true,
    consentVersion: 'gallery-consent-v1',
  });
  view.unmount();
});

test('a photo still too heavy says why and keeps the text', async () => {
  uploadAnswer = async () => {
    throw new AppError('UPLOAD-3');
  };
  const view = open();
  pickPhoto(view);
  fireEvent.change(view.getByLabelText('Text opcional'), { target: { value: 'Partit' } });
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(publish(view));
  const alert = await view.findByRole('alert');
  expect(alert.textContent).toContain("No s'ha pogut pujar.");
  expect(alert.textContent).toContain("L'arxiu pesa massa.");
  expect((view.getByLabelText('Text opcional') as HTMLTextAreaElement).value).toBe('Partit');
  view.unmount();
});

test('"Cancel·la" closes the dialog and empties it', async () => {
  const view = open();
  fireEvent.change(view.getByLabelText('Text opcional'), { target: { value: 'Partit' } });
  fireEvent.click(view.getByRole('button', { name: 'Cancel·la' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  fireEvent.click(view.getByRole('button', { name: 'Afegeix a la galeria' }));
  expect((view.getByLabelText('Text opcional') as HTMLTextAreaElement).value).toBe('');
  view.unmount();
});

function pickPhotos(view: ReturnType<typeof open>, count: number) {
  const photos = Array.from(
    { length: count },
    (_, index) => new File([new Uint8Array(100)], `foto-${index + 1}.jpg`, { type: 'image/jpeg' }),
  );
  fireEvent.change(view.getByTestId('gallery-upload-image'), { target: { files: photos } });
}

test('several photos show as previews, one can be removed, and each goes up in turn (RAPP-1015)', async () => {
  uploadAnswer = async () => ({ objectKey: KEY, byteLength: 2048 });
  uploadDashboardImage.mockClear();
  createMediaItem.mockClear();
  const view = open();
  expect((view.getByTestId('gallery-upload-image') as HTMLInputElement).multiple).toBe(true);
  pickPhotos(view, 3);
  expect(view.getByRole('button', { name: 'Foto 2' }).getAttribute('aria-pressed')).toBe('false');
  fireEvent.click(view.getByRole('button', { name: 'Foto 2' }));
  expect(view.getByRole('button', { name: 'Foto 2' }).getAttribute('aria-pressed')).toBe('true');
  fireEvent.click(view.getByRole('button', { name: 'Treu la foto 3' }));
  expect(view.queryByRole('button', { name: 'Foto 3' })).toBeNull();
  fireEvent.change(view.getByLabelText('Text opcional'), { target: { value: 'Entrenament' } });
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(publish(view));
  await waitFor(() => expect(createMediaItem).toHaveBeenCalledTimes(2));
  expect(uploadDashboardImage).toHaveBeenCalledTimes(2);
  expect(createMediaItem.mock.calls[1]?.[1]).toMatchObject({
    caption: 'Entrenament',
    consentAcknowledged: true,
  });
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  view.unmount();
});

test('a failed photo stays in the dialog with the ones not yet tried (RAPP-1015)', async () => {
  let calls = 0;
  uploadAnswer = async () => {
    calls += 1;
    if (calls === 2) throw new AppError('UPLOAD-3');
    return { objectKey: KEY, byteLength: 2048 };
  };
  createMediaItem.mockClear();
  const view = open();
  pickPhotos(view, 3);
  fireEvent.click(view.getByRole('checkbox'));
  fireEvent.click(publish(view));
  await view.findByRole('alert');
  expect(createMediaItem).toHaveBeenCalledTimes(1);
  expect(view.getByRole('button', { name: 'Foto 1' })).toBeTruthy();
  expect(view.getByRole('button', { name: 'Foto 2' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Foto 3' })).toBeNull();
  view.unmount();
});

test('more than ten photos keep the first ten and say so (RAPP-1015)', () => {
  const view = open();
  pickPhotos(view, 12);
  expect(view.getByRole('button', { name: 'Foto 10' })).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Foto 11' })).toBeNull();
  expect(view.getByText("Màxim 10 fotos per publicació. Les altres no s'han afegit.")).toBeTruthy();
  view.unmount();
});
