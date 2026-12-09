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
