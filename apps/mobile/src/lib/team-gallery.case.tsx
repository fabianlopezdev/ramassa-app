/**
 * The team's gallery on the phone (RAPP-1036): three photos published together
 * are three items, and removing one of them deletes that one only. After the
 * list reloads, the other two are still there.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, mock, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import type { MediaItemRow } from '@ramassa/shared/media';

const realMedia = await import('@ramassa/shared/media');
const realUploadClient = await import('@ramassa/shared/upload-client');
const ORG = '5eed0000-0000-4000-8000-000000000000';
const UPLOADER = '5eed0000-0000-4000-8000-000000000011';

/** Three photos of one upload: same uploader, text and minute, each its own file. */
const published: MediaItemRow[] = [1, 2, 3].map((number) => ({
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
/** What the database holds; the media Worker's delete removes one row by its id. */
let stored: MediaItemRow[] = [...published];

const deleteMediaItem = mock(async (options: { mediaItemId: string }) => {
  stored = stored.filter((item) => item.id !== options.mediaItemId);
  return { ok: true as const, value: undefined };
});

mock.module('./supabase', () => ({
  supabase: {},
  mobileClientEnv: { EXPO_PUBLIC_MEDIA_WORKER_URL: 'https://media.example.test' },
}));
mock.module('@ramassa/shared/auth', () => ({
  useAuth: () => ({ user: { id: 'staff-1' }, session: { access_token: 'token' } }),
}));
mock.module('@ramassa/shared/media', () => ({
  ...realMedia,
  fetchMediaItems: async () => [...stored],
}));
mock.module('@ramassa/shared/upload-client', () => ({ ...realUploadClient, deleteMediaItem }));

const { useGalleryModerationActions, useTeamGallery } = await import('./team-gallery');

afterEach(cleanup);

test('removing one photo of an upload of three keeps the other two (RAPP-1036)', async () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: queryClient }, children);
  const { result } = renderHook(
    () => ({ gallery: useTeamGallery(), actions: useGalleryModerationActions() }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.gallery.data).toHaveLength(3));

  const second = published[1]!;
  await act(async () => {
    await result.current.actions.remove.mutateAsync(second.id);
  });

  expect(deleteMediaItem).toHaveBeenCalledTimes(1);
  expect(deleteMediaItem.mock.calls[0]?.[0]).toMatchObject({
    mediaWorkerUrl: 'https://media.example.test',
    accessToken: 'token',
    mediaItemId: second.id,
  });
  // The list reloads by itself after the removal and keeps the other two.
  await waitFor(() =>
    expect(result.current.gallery.data?.map((item) => item.id)).toEqual([
      published[0]!.id,
      published[2]!.id,
    ]),
  );
  queryClient.clear();
});
