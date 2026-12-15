import { AppError } from '@ramassa/shared/errors';
import type { PreparedMediaDeletion } from './delete-media-item';

interface RpcOptions {
  readonly mediaItemId: string;
  readonly token: string;
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
  readonly fetchImplementation?: typeof fetch;
}

function rpcHeaders(options: RpcOptions): Record<string, string> {
  return {
    apikey: options.supabasePublishableKey,
    authorization: `Bearer ${options.token}`,
    'content-type': 'application/json',
  };
}

export async function prepareMediaItemDeletion(
  options: RpcOptions,
): Promise<PreparedMediaDeletion> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/prepare_media_item_deletion`,
    {
      method: 'POST',
      headers: rpcHeaders(options),
      body: JSON.stringify({ p_media_item_id: options.mediaItemId }),
    },
  );
  if (!response.ok) throw new AppError(response.status === 403 ? 'AUTH-3' : 'DB-1');
  const rows = (await response.json()) as unknown;
  const row = Array.isArray(rows) ? rows[0] : undefined;
  if (
    row === undefined ||
    typeof row !== 'object' ||
    row === null ||
    typeof (row as { file_object_key?: unknown }).file_object_key !== 'string'
  ) {
    throw new AppError('DB-1');
  }
  const thumbnail = (row as { thumbnail_object_key?: unknown }).thumbnail_object_key;
  if (thumbnail !== null && typeof thumbnail !== 'string') throw new AppError('DB-1');
  return {
    fileObjectKey: (row as { file_object_key: string }).file_object_key,
    thumbnailObjectKey: thumbnail,
  };
}

export async function completeMediaItemDeletion(
  options: RpcOptions & PreparedMediaDeletion,
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/complete_media_item_deletion`,
    {
      method: 'POST',
      headers: rpcHeaders(options),
      body: JSON.stringify({
        p_media_item_id: options.mediaItemId,
        p_file_object_key: options.fileObjectKey,
        p_thumbnail_object_key: options.thumbnailObjectKey,
      }),
    },
  );
  if (!response.ok) throw new AppError(response.status === 403 ? 'AUTH-3' : 'DB-1');
  return true;
}

export async function canReadMediaObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_media_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

export async function canReadFeedbackObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_feedback_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

/** Arrival photos (RAPP-250): served only when the database ties the key to an arrival she may read. */
export async function canReadStockObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_stock_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

/**
 * A profile photo (RAPP-639): `can_read_profile_photo_object` with her own
 * token, so the database decides who she is.
 */
export async function canReadProfilePhotoObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_profile_photo_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

export async function canReadInternalDocumentObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_internal_document_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

/** Her answer files (RAPP-610): served to her, and to staff who may read the answer's privacy level. */
export async function canReadCustomAnswerObject(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKey: string },
): Promise<boolean> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/can_read_custom_answer_object`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_key: options.objectKey }),
    },
  );
  if (!response.ok) throw new AppError('DB-1');
  return (await response.json()) === true;
}

/** Removed help files waiting in her organisation's queue (RAPP-1076), read with her own token. */
export async function listPendingKnowledgeFileDeletions(
  options: Omit<RpcOptions, 'mediaItemId'>,
): Promise<readonly string[]> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/pending_knowledge_file_deletions`,
    { method: 'POST', headers: rpcHeaders({ ...options, mediaItemId: '' }), body: '{}' },
  );
  if (!response.ok) throw new AppError(response.status === 403 ? 'AUTH-3' : 'DB-1');
  const rows = (await response.json()) as unknown;
  if (!Array.isArray(rows)) throw new AppError('DB-1');
  return rows.flatMap((row: unknown) => {
    const key = (row as { object_key?: unknown } | null)?.object_key;
    return typeof key === 'string' ? [key] : [];
  });
}

/** Clears the keys the Worker deleted from storage (RAPP-1076). */
export async function completeKnowledgeFileDeletions(
  options: Omit<RpcOptions, 'mediaItemId'> & { readonly objectKeys: readonly string[] },
): Promise<number> {
  const response = await (options.fetchImplementation ?? fetch)(
    `${options.supabaseUrl}/rest/v1/rpc/complete_knowledge_file_deletions`,
    {
      method: 'POST',
      headers: rpcHeaders({ ...options, mediaItemId: '' }),
      body: JSON.stringify({ p_object_keys: options.objectKeys }),
    },
  );
  if (!response.ok) throw new AppError(response.status === 403 ? 'AUTH-3' : 'DB-1');
  const cleared = (await response.json()) as unknown;
  return typeof cleared === 'number' ? cleared : 0;
}
