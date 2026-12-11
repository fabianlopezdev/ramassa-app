/**
 * The gallery page of the dashboard (RAPP-1036): three photos published
 * together in one upload are three items, and "Elimina" on one of them
 * deletes that one only; the other two keep their row and their buttons.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import type { MediaItemRow } from '@ramassa/shared/media';

const realAuth = await import('@ramassa/shared/auth');
const realUploadClient = await import('@ramassa/shared/upload-client');
const ORG = '5eed0000-0000-4000-8000-000000000000';
const UPLOADER = '5eed0000-0000-4000-8000-000000000011';

const deleteMediaItem = mock<
  (options: { mediaItemId: string }) => Promise<{ ok: true; value: undefined }>
>(async () => ({ ok: true, value: undefined }));
const invalidate = mock(async () => undefined);

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
  adminClientEnv: { EXPO_PUBLIC_MEDIA_WORKER_URL: 'https://media.example.test' },
}));
mock.module('@/lib/upload-image', () => ({ uploadDashboardImage: mock() }));
mock.module('@ramassa/shared/auth', () => ({
  ...realAuth,
  useAuth: () => ({ session: { access_token: 'token' }, permissions: new Set() }),
}));
mock.module('@ramassa/shared/upload-client', () => ({ ...realUploadClient, deleteMediaItem }));
mock.module('@tanstack/react-router', () => ({ useRouter: () => ({ invalidate }) }));

const { GalleryModeration } = await import('./gallery-moderation');

/** Three photos of one upload: same uploader, text and minute, each its own file. */
const items: MediaItemRow[] = [1, 2, 3].map((number) => ({
  id: `00000000-0000-4000-8000-00000000000${number}`,
  org_id: ORG,
  uploaded_by: UPLOADER,
  uploader_first_name: 'Marta',
  file_url: `${ORG}/gallery/${UPLOADER}/2026/12/${String(number).repeat(32)}.jpg`,
  thumbnail_url: `${ORG}/gallery/${UPLOADER}/2026/12/${String(number).repeat(32)}.jpg`,
  file_type: 'image',
  file_size: 2048,
  caption: 'Entrenament de dimarts',
  privacy_level: 'community',
  moderation_state: 'visible',
  flag_count: 0,
  consent_acknowledged_at: '2026-12-09T18:00:00.000Z',
  consent_version: 'gallery-consent-v1',
  focus_x: null,
  focus_y: null,
  created_at: '2026-12-09T18:00:00.000Z',
  updated_at: '2026-12-09T18:00:00.000Z',
}));

test('one photo of an upload of three is deleted alone (RAPP-1036)', async () => {
  const confirm = mock(() => true);
  window.confirm = confirm;
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <GalleryModeration items={items} />
    </I18nextProvider>,
  );
  const second = items[1]!;
  fireEvent.click(view.getByTestId(`gallery-remove-${second.id}`));
  expect(confirm).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  expect(deleteMediaItem).toHaveBeenCalledTimes(1);
  expect(deleteMediaItem.mock.calls[0]?.[0]).toMatchObject({
    mediaWorkerUrl: 'https://media.example.test',
    accessToken: 'token',
    mediaItemId: second.id,
  });
  // The other two rows keep their own buttons, enabled.
  for (const other of [items[0]!, items[2]!]) {
    const remove = view.getByTestId(`gallery-remove-${other.id}`) as HTMLButtonElement;
    expect(remove.disabled).toBe(false);
  }
  expect(view.queryByRole('alert')).toBeNull();
  view.unmount();
});

test('a cancelled confirmation deletes nothing (RAPP-1036)', () => {
  deleteMediaItem.mockClear();
  window.confirm = () => false;
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <GalleryModeration items={items} />
    </I18nextProvider>,
  );
  fireEvent.click(view.getByTestId(`gallery-remove-${items[0]!.id}`));
  expect(deleteMediaItem).not.toHaveBeenCalled();
  view.unmount();
});
