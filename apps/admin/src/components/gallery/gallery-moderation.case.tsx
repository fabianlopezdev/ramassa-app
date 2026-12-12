/**
 * The gallery page of the dashboard (RAPP-1036): three photos published
 * together in one upload are three items, and "Elimina" on one of them
 * deletes that one only; the other two keep their row and their buttons.
 * "Descarrega totes les fotos" saves every photo of the chosen filter as one
 * zip file.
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
  // The page reloads its rows: the deleted photo is gone, the other two stay.
  view.rerender(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <GalleryModeration items={[items[0]!, items[2]!]} />
    </I18nextProvider>,
  );
  expect(view.queryByTestId(`gallery-item-${second.id}`)).toBeNull();
  expect(view.getByTestId(`gallery-item-${items[0]!.id}`)).toBeTruthy();
  expect(view.getByTestId(`gallery-item-${items[2]!.id}`)).toBeTruthy();
  expect(view.getByTestId('gallery-total').textContent).toContain('2');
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

test('every photo of the chosen filter downloads as one zip (RAPP-1036)', async () => {
  const fetched: string[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: Parameters<typeof fetch>[0]) => {
    fetched.push(String(input));
    return new Response(new Uint8Array([1, 2, 3]));
  }) as typeof fetch;
  const savedBlobs: Blob[] = [];
  const realCreateObjectUrl = URL.createObjectURL;
  URL.createObjectURL = (blob: Blob) => {
    savedBlobs.push(blob);
    return `blob:saved-${savedBlobs.length}`;
  };
  const savedNames: string[] = [];
  const realClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function click(this: HTMLAnchorElement) {
    savedNames.push(this.download);
  };
  const video = {
    ...items[0]!,
    id: '00000000-0000-4000-8000-000000000009',
    file_type: 'video' as const,
  };
  try {
    const view = render(
      <I18nextProvider i18n={createAdminI18n('ca')}>
        <GalleryModeration items={[...items, video]} />
      </I18nextProvider>,
    );
    const button = view.getByTestId('gallery-download-all') as HTMLButtonElement;
    expect(button.textContent).toBe('Descarrega totes les fotos');
    fetched.length = 0;
    fireEvent.click(button);
    await waitFor(() => expect(savedNames).toHaveLength(1));
    expect(savedNames[0]).toMatch(/^galeria-\d{4}-\d{2}-\d{2}\.zip$/);
    const zip = savedBlobs.find((blob) => blob.type === 'application/zip');
    expect(zip).toBeDefined();
    // The three photos, each fetched once; the video stays out.
    const photoRequests = fetched.filter((url) => url.includes('/objects/'));
    expect(photoRequests).toHaveLength(3);
    for (const item of items) {
      expect(photoRequests.some((url) => url.endsWith(item.file_url))).toBe(true);
    }
    expect(view.queryByRole('alert')).toBeNull();

    // A filter that shows no photo leaves nothing to download.
    fireEvent.click(view.getByTestId('gallery-filter-hidden'));
    expect((view.getByTestId('gallery-download-all') as HTMLButtonElement).disabled).toBe(true);
    view.unmount();
  } finally {
    globalThis.fetch = realFetch;
    URL.createObjectURL = realCreateObjectUrl;
    HTMLAnchorElement.prototype.click = realClick;
  }
});

test('a photo that cannot be fetched shows the download error with its code (RAPP-1036)', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response(null, { status: 403 })) as unknown as typeof fetch;
  try {
    const view = render(
      <I18nextProvider i18n={createAdminI18n('ca')}>
        <GalleryModeration items={items} />
      </I18nextProvider>,
    );
    fireEvent.click(view.getByTestId('gallery-download-all'));
    const alert = await view.findByRole('alert');
    expect(alert.textContent).toContain("No s'han pogut descarregar les fotos.");
    expect(alert.textContent).toContain('UPLOAD-1');
    view.unmount();
  } finally {
    globalThis.fetch = realFetch;
  }
});
