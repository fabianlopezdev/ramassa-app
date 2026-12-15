/**
 * The one way app code uploads a file (RAPP-14 scope item 6). Both apps call
 * this; neither talks to the media Worker or to R2 directly.
 *
 *   prepare (optional) -> mint a URL -> PUT the bytes -> return the stored key
 *
 * It never rejects: everything comes back as `Result<T, AppError>` so a failed
 * upload is a value the UI can render (translated message + short code), not an
 * exception that has to be caught in every screen.
 *
 * `prepareFile` is the compression hook point for ADR-013. Client-side image
 * compression (`expo-image-manipulator`, 1 MB / 1200 px) arrives with the first
 * real upload feature in Phase 3 and plugs in here, so no screen ever has to
 * remember to compress: it passes a preparer or it does not upload images.
 */

import { AppError, errorCodeRegistry, safeAsync, type AppErrorCode, type Result } from '../errors';
import {
  getUploadErrorCodeForIssue,
  purgeParticipantMediaResponseSchema,
  uploadUrlRequestSchema,
  uploadUrlResponseSchema,
  type UploadContentType,
  type UploadFolder,
} from '../schemas/upload';

export const MINT_UPLOAD_URL_PATH = '/uploads/url';
export const PURGE_PARTICIPANT_MEDIA_PATH = '/participants/media';
export const GALLERY_ITEMS_PATH = '/gallery/items';
export const PURGE_KNOWLEDGE_FILES_PATH = '/knowledge-base/purge';
export const MEDIA_OBJECT_PATH_PREFIX = '/objects';

function buildMediaWorkerEndpoint(mediaWorkerUrl: string, path: string): string {
  return `${mediaWorkerUrl.replace(/\/+$/, '')}${path}`;
}

/**
 * Builds the Worker's authenticated read URL without putting credentials in
 * the URL. Object keys are server-generated paths, so each segment is encoded
 * independently and the hierarchy remains available to the Worker.
 */
export function buildMediaObjectUrl(mediaWorkerUrl: string, objectKey: string): string {
  const encodedKey = objectKey.split('/').map(encodeURIComponent).join('/');
  return buildMediaWorkerEndpoint(mediaWorkerUrl, `${MEDIA_OBJECT_PATH_PREFIX}/${encodedKey}`);
}

export interface UploadFileContent {
  /** The exact bytes to send. */
  readonly data: Blob | ArrayBuffer | Uint8Array;
  readonly contentType: UploadContentType;
  /** Declared up front so the Worker can bind it into the signature. */
  readonly byteLength: number;
}

export type UploadFilePreparer = (file: UploadFileContent) => Promise<UploadFileContent>;

export interface UploadFileOptions {
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly folder: UploadFolder;
  readonly file: UploadFileContent;
  /** ADR-013 compression hook; runs before anything is declared or sent. */
  readonly prepareFile?: UploadFilePreparer;
  readonly fetchImplementation?: typeof fetch;
  /** Observation hook: the app-wired logger/Sentry pair passes its own here. */
  readonly onError?: (error: AppError) => void;
  /** Determinate stage progress for native and web UIs. */
  readonly onProgress?: (value: number) => void;
}

export interface UploadedFile {
  readonly objectKey: string;
}

export interface DeleteMediaItemOptions {
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly mediaItemId: string;
  readonly fetchImplementation?: typeof fetch;
  readonly onError?: (error: AppError) => void;
}

export async function deleteMediaItem(
  options: DeleteMediaItemOptions,
): Promise<Result<void, AppError>> {
  return safeAsync(
    async () => {
      const response = await fetchOrThrowNetworkError(
        options.fetchImplementation ?? fetch,
        buildMediaWorkerEndpoint(
          options.mediaWorkerUrl,
          `${GALLERY_ITEMS_PATH}/${encodeURIComponent(options.mediaItemId)}`,
        ),
        { method: 'DELETE', headers: { authorization: `Bearer ${options.accessToken}` } },
      );
      if (!response.ok) {
        throw new AppError(await readWorkerErrorCode(response), {
          context: { status: response.status },
        });
      }
    },
    { code: 'UPLOAD-7', context: { mediaItemId: options.mediaItemId }, onError: options.onError },
  );
}

export interface PurgeRemovedKnowledgeFilesOptions {
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly fetchImplementation?: typeof fetch;
  readonly onError?: (error: AppError) => void;
}

/**
 * Asks the media Worker to delete the files help documents no longer use
 * (RAPP-1076): a removed or replaced language, a deleted document. Staff call
 * it after they save or delete a help item. The database keeps the queue, so a
 * failed call is retried by the next one.
 */
export async function purgeRemovedKnowledgeFiles(
  options: PurgeRemovedKnowledgeFilesOptions,
): Promise<Result<number, AppError>> {
  return safeAsync(
    async () => {
      const response = await fetchOrThrowNetworkError(
        options.fetchImplementation ?? fetch,
        buildMediaWorkerEndpoint(options.mediaWorkerUrl, PURGE_KNOWLEDGE_FILES_PATH),
        { method: 'POST', headers: { authorization: `Bearer ${options.accessToken}` } },
      );
      if (!response.ok) {
        throw new AppError(await readWorkerErrorCode(response), {
          context: { status: response.status },
        });
      }
      const body = (await response.json().catch(() => undefined)) as
        { deleted?: unknown } | undefined;
      return typeof body?.deleted === 'number' ? body.deleted : 0;
    },
    { code: 'UPLOAD-7', onError: options.onError },
  );
}

function isKnownErrorCode(value: unknown): value is AppErrorCode {
  return typeof value === 'string' && value in errorCodeRegistry;
}

/** Reads the `{ error: { code } }` body the media Worker returns on refusal. */
async function readWorkerErrorCode(response: Response): Promise<AppErrorCode> {
  const body = await response.json().catch(() => undefined);
  const code = (body as { error?: { code?: unknown } } | undefined)?.error?.code;
  return isKnownErrorCode(code) ? code : 'UPLOAD-1';
}

function toRequestBody(data: UploadFileContent['data']): RequestInit['body'] {
  return data as RequestInit['body'];
}

/**
 * A transport failure (no connection, DNS, TLS) is a NETWORK problem, not an
 * upload problem: players on patchy data deserve "check your connection", not
 * "the upload failed", and the two codes carry different translated advice.
 */
async function fetchOrThrowNetworkError(
  performFetch: typeof fetch,
  input: string,
  init: RequestInit,
): Promise<Response> {
  try {
    return await performFetch(input, init);
  } catch (cause) {
    throw new AppError('NETWORK-1', { cause });
  }
}

export async function uploadFile(
  options: UploadFileOptions,
): Promise<Result<UploadedFile, AppError>> {
  const performFetch = options.fetchImplementation ?? fetch;

  return safeAsync(
    async () => {
      options.onProgress?.(0);
      const file = options.prepareFile ? await options.prepareFile(options.file) : options.file;

      // Validate before spending a round trip, with the same schema the Worker
      // re-validates with: the client checks for UX, the server for security.
      const request = uploadUrlRequestSchema.safeParse({
        folder: options.folder,
        contentType: file.contentType,
        contentLength: file.byteLength,
      });
      if (!request.success) {
        const firstIssue = request.error.issues[0];
        throw new AppError(
          firstIssue === undefined ? 'VALIDATION-1' : getUploadErrorCodeForIssue(firstIssue),
        );
      }
      options.onProgress?.(0.2);

      const mintResponse = await fetchOrThrowNetworkError(
        performFetch,
        buildMediaWorkerEndpoint(options.mediaWorkerUrl, MINT_UPLOAD_URL_PATH),
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${options.accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify(request.data),
        },
      );

      if (!mintResponse.ok) {
        throw new AppError(await readWorkerErrorCode(mintResponse), {
          context: { status: mintResponse.status },
        });
      }
      options.onProgress?.(0.4);

      // An external response is parsed, never trusted (CONVENTIONS.md rule 2).
      const minted = uploadUrlResponseSchema.safeParse(await mintResponse.json());
      if (!minted.success) {
        throw new AppError('UPLOAD-1', { message: 'Malformed mint response' });
      }

      const storeResponse = await fetchOrThrowNetworkError(performFetch, minted.data.uploadUrl, {
        method: 'PUT',
        // Exactly the signed headers: anything else, and storage rejects it.
        headers: minted.data.requiredHeaders,
        body: toRequestBody(file.data),
      });

      if (!storeResponse.ok) {
        // 403 from R2 means the signature no longer matches: expired, or the
        // bytes are not what was declared.
        throw new AppError(storeResponse.status === 403 ? 'UPLOAD-5' : 'UPLOAD-6', {
          context: { status: storeResponse.status },
        });
      }

      options.onProgress?.(0.9);
      options.onProgress?.(1);

      return { objectKey: minted.data.objectKey };
    },
    {
      // A thrown non-AppError here is a transport or runtime failure; the
      // typed failures above pass through untouched.
      code: 'UPLOAD-1',
      context: { folder: options.folder },
      onError: options.onError,
    },
  );
}

export interface PurgeParticipantMediaOptions {
  readonly mediaWorkerUrl: string;
  readonly accessToken: string;
  readonly participantId: string;
  readonly fetchImplementation?: typeof fetch;
  readonly onError?: (error: AppError) => void;
}

/**
 * Removes every object a participant uploaded, the first half of erasing her
 * (RAPP-26, ADR-023). The Worker records a receipt that the erasure RPC then
 * requires, so this is not an optional step the admin screen may skip: without
 * it, `delete_participant_permanently()` refuses.
 *
 * Only her ID is sent. The tenant and the folder list are derived by the Worker
 * from the caller's own verified profile, so there is nothing here that could
 * widen the sweep.
 *
 * Safe to call again: the sweep is idempotent, and a retry is the documented
 * recovery when the erasure fails after the media is already gone.
 */
export async function purgeParticipantMedia(
  options: PurgeParticipantMediaOptions,
): Promise<Result<{ readonly objectsDeleted: number }, AppError>> {
  const performFetch = options.fetchImplementation ?? fetch;

  return safeAsync(
    async () => {
      const response = await fetchOrThrowNetworkError(
        performFetch,
        buildMediaWorkerEndpoint(options.mediaWorkerUrl, PURGE_PARTICIPANT_MEDIA_PATH),
        {
          method: 'POST',
          headers: {
            authorization: `Bearer ${options.accessToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ participantId: options.participantId }),
        },
      );

      if (!response.ok) {
        throw new AppError(await readWorkerErrorCode(response), {
          context: { status: response.status },
        });
      }

      const parsed = purgeParticipantMediaResponseSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new AppError('UPLOAD-7', { message: 'Malformed purge response' });
      }
      return { objectsDeleted: parsed.data.objectsDeleted };
    },
    {
      code: 'UPLOAD-7',
      context: { participantId: options.participantId },
      onError: options.onError,
    },
  );
}
