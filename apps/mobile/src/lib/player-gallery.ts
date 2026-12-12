import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNetworkState } from 'expo-network';
import type { Href } from 'expo-router';
import { useAuth } from '@ramassa/shared/auth';
import { AppError } from '@ramassa/shared/errors';
import {
  createMediaItem,
  fetchMediaItem,
  fetchMediaItems,
  setMediaItemPrivacy,
  type MediaItemInput,
  type MediaItemRow,
  type MediaPrivacy,
} from '@ramassa/shared/media';
import { deleteMediaItem } from '@ramassa/shared/upload-client';
import { fetchGalleryAlbumFile, fetchGalleryPhotoFile } from './gallery-photo-file';
import { requireGalleryWriteOnline } from './media-upload-policy';
import { isNetworkStateOnline } from './network-status';
import { cachedListItemInitialDataOptions } from './query-persistence';
import { shareFile } from './share-file';
import { mobileClientEnv, supabase } from './supabase';

const galleryQueryRoot = 'player-gallery';
const galleryListKey = (userId: string) => [galleryQueryRoot, 'items', userId] as const;
const galleryItemKey = (userId: string, itemId: string) =>
  [galleryQueryRoot, 'item', userId, itemId] as const;

/** Everything in the gallery that is not a video is a photo. */
export function isGalleryPhoto(item: Pick<MediaItemRow, 'file_type'>): boolean {
  return item.file_type !== 'video';
}

/** A photo at full screen in the lightbox, where she swipes to the photos around it (RAPP-931). */
export function galleryPhotoHref(itemId: string): Href {
  return `/gallery/photo/${itemId}` as Href;
}

/** What a gallery tile opens: a photo straight in the lightbox, a video on its own screen. */
export function galleryItemHref(item: Pick<MediaItemRow, 'id' | 'file_type'>): Href {
  return isGalleryPhoto(item) ? galleryPhotoHref(item.id) : (`/gallery/${item.id}` as Href);
}

export function useGalleryItems() {
  const { user } = useAuth();
  return useQuery<readonly MediaItemRow[]>({
    queryKey: galleryListKey(user?.id ?? 'signed-out'),
    queryFn: ({ signal }) => fetchMediaItems(supabase, { signal }),
    enabled: user !== null,
  });
}

export function useGalleryItem(itemId: string | undefined) {
  const { user } = useAuth();
  const userId = user?.id ?? 'signed-out';
  const queryClient = useQueryClient();
  return useQuery<MediaItemRow>({
    queryKey: galleryItemKey(userId, itemId ?? 'missing'),
    queryFn: ({ signal }) => {
      if (itemId === undefined) throw new AppError('VALIDATION-1');
      return fetchMediaItem(supabase, itemId, { signal });
    },
    ...cachedListItemInitialDataOptions(queryClient, galleryListKey(userId), itemId ?? ''),
    enabled: user !== null && itemId !== undefined,
  });
}

export function useCreateGalleryItem() {
  const { user } = useAuth();
  const networkState = useNetworkState();
  const isOnline = isNetworkStateOnline(networkState);
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'signed-out';
  return useMutation({
    mutationKey: ['create-gallery-item', userId],
    networkMode: 'always',
    mutationFn: (input: MediaItemInput) => {
      requireGalleryWriteOnline(isOnline);
      if (user === null) throw new AppError('AUTH-2');
      return createMediaItem(supabase, input);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: galleryListKey(userId) }),
  });
}

export function useSetGalleryPrivacy(itemId: string | undefined) {
  const { user } = useAuth();
  const networkState = useNetworkState();
  const isOnline = isNetworkStateOnline(networkState);
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'signed-out';
  return useMutation({
    mutationKey: ['set-gallery-privacy', userId, itemId],
    networkMode: 'always',
    mutationFn: async (privacy: MediaPrivacy) => {
      requireGalleryWriteOnline(isOnline);
      if (user === null) throw new AppError('AUTH-2');
      if (itemId === undefined) throw new AppError('VALIDATION-1');
      await setMediaItemPrivacy(supabase, itemId, privacy);
    },
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: galleryListKey(userId) }),
        queryClient.invalidateQueries({ queryKey: galleryItemKey(userId, itemId!) }),
      ]),
  });
}

export function useDeleteGalleryItem(itemId: string | undefined) {
  const { user, session } = useAuth();
  const networkState = useNetworkState();
  const isOnline = isNetworkStateOnline(networkState);
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'signed-out';
  return useMutation({
    mutationKey: ['delete-gallery-item', userId, itemId],
    networkMode: 'always',
    mutationFn: async () => {
      requireGalleryWriteOnline(isOnline);
      if (
        itemId === undefined ||
        session === null ||
        mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL === undefined
      ) {
        throw new AppError('AUTH-2');
      }
      const result = await deleteMediaItem({
        mediaWorkerUrl: mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL,
        accessToken: session.access_token,
        mediaItemId: itemId,
      });
      if (!result.ok) throw result.error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: galleryListKey(userId) }),
  });
}

/**
 * Downloads an open gallery photo and hands it to the share sheet (RAPP-1036),
 * where she saves it to her photos or sends it on. The sheet takes one file
 * per call, and the cached copy is deleted once it closes.
 */
export function useShareGalleryPhoto(item: Pick<MediaItemRow, 'id' | 'file_url'>) {
  const { session } = useAuth();
  return useMutation({
    mutationKey: ['share-gallery-photo', item.id],
    mutationFn: async (dialogTitle: string) => {
      const mediaWorkerUrl = mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL;
      if (session === null || mediaWorkerUrl === undefined) throw new AppError('AUTH-2');
      await shareFile(
        await fetchGalleryPhotoFile({
          item,
          mediaWorkerUrl,
          accessToken: session.access_token,
          dialogTitle,
        }),
      );
    },
  });
}

/**
 * Hands every photo of a gallery view to the share sheet as one zip
 * (RAPP-1036): the player's whole gallery, or the team's chosen filter. The
 * cached zip is deleted once the sheet closes.
 */
export function useShareGalleryAlbum() {
  const { session } = useAuth();
  return useMutation({
    mutationKey: ['share-gallery-album'],
    mutationFn: async (input: {
      readonly items: readonly Pick<MediaItemRow, 'file_type' | 'file_url'>[];
      readonly dialogTitle: string;
    }) => {
      const mediaWorkerUrl = mobileClientEnv.EXPO_PUBLIC_MEDIA_WORKER_URL;
      if (session === null || mediaWorkerUrl === undefined) throw new AppError('AUTH-2');
      await shareFile(
        await fetchGalleryAlbumFile({
          items: input.items,
          mediaWorkerUrl,
          accessToken: session.access_token,
          dialogTitle: input.dialogTitle,
        }),
      );
    },
  });
}
