/**
 * Upload schemas (RAPP-14): the single validation source for the R2 media
 * pipeline. The client validates a request here for fast feedback; the
 * presigned-URL Worker re-validates the SAME schema before it signs anything,
 * because a client claim about a file is a claim, not a fact (ADR-002).
 *
 * What is deliberately NOT in the request: the object key. Keys are generated
 * server-side from the verified identity, so no caller can choose where its
 * bytes land (`strictObject` would reject an extra key loudly; stripping is
 * quieter and equally safe, and the generated key is the only one signed).
 */

import { z } from 'zod';
import type { AppErrorCode } from '../errors';
import { tokens } from '../tokens';
import type { AppRole } from './auth';

/**
 * Where an upload may land. One folder per feature area, so R2 lifecycle rules,
 * quotas, and audits can be reasoned about per feature. Folders are part of the
 * object key and therefore append-only in practice: renaming one orphans
 * everything already stored under it.
 */
export const PROFILE_BANNER_MAX_BYTES = 5 * 1024 * 1024;

export const UPLOAD_FOLDERS = [
  'profile-photos',
  'announcements',
  'events',
  'forum',
  'feedback',
  'gallery',
  'knowledge-base',
  'stories',
  'services',
  'documents',
  'organization-branding',
  'profile-banners',
  // Photos of goods received and their receipts (RAPP-250).
  'stock',
  // Files she gives in answer to a staff question (RAPP-610): private, served
  // only to her and to staff who may read the question's privacy level.
  'intake-answers',
] as const;

export const uploadFolderSchema = z.enum(UPLOAD_FOLDERS);
export type UploadFolder = z.infer<typeof uploadFolderSchema>;

/**
 * Folders only staff and admins may write to: they hold published content and
 * internal paperwork (SPEC "Internal (staff-only)"), not participant uploads.
 * The Worker enforces this against the caller's permissions read from the
 * database (RAPP-233), never against a claim in the request.
 */
export const STAFF_ONLY_UPLOAD_FOLDERS = [
  'announcements',
  'events',
  'knowledge-base',
  'services',
  'documents',
  'organization-branding',
  'profile-banners',
  'stock',
] as const satisfies readonly UploadFolder[];

/**
 * The permissions that open each team folder (RAPP-233): the content type's
 * edit or publish permission, or the settings permission for documents and
 * branding. Holding any one of them is enough.
 */
export const TEAM_FOLDER_PERMISSIONS: Readonly<
  Record<(typeof STAFF_ONLY_UPLOAD_FOLDERS)[number], readonly string[]>
> = {
  announcements: ['announcements.edit', 'announcements.publish'],
  events: ['events.edit', 'events.publish'],
  'knowledge-base': ['knowledge.edit', 'knowledge.publish'],
  services: ['services.edit', 'services.publish', 'services.review'],
  documents: ['settings.documents'],
  'organization-branding': ['settings.branding'],
  'profile-banners': ['participants.view_personal', 'test_players.manage'],
  stock: ['equipment.receive'],
};

/**
 * Whether this caller may write to this folder. Participant folders are open to
 * every signed-in role except the preview account; a team folder needs one of
 * its permissions, which the database returns only for a session verified with
 * the second factor.
 */
export function isFolderWritableBy(
  folder: UploadFolder,
  role: AppRole,
  permissions: ReadonlySet<string>,
): boolean {
  // The preview account changes nothing, uploads included (RAPP-370).
  if (role === 'preview') return false;
  if (!(STAFF_ONLY_UPLOAD_FOLDERS as readonly UploadFolder[]).includes(folder)) return true;
  if (role !== 'staff' && role !== 'admin') return false;
  const needed = TEAM_FOLDER_PERMISSIONS[folder as (typeof STAFF_ONLY_UPLOAD_FOLDERS)[number]];
  return needed.some((code) => permissions.has(code));
}

export type UploadKind = 'image' | 'video' | 'document';

interface UploadContentTypeDefinition {
  readonly kind: UploadKind;
  /** Extension appended to the generated object key; drives R2 content sniffing and downloads. */
  readonly fileExtension: string;
}

/**
 * The MIME allowlist. An allowlist, never a blocklist: anything not named here
 * cannot be uploaded, so a new attack surface requires an explicit decision.
 * HEIC is absent on purpose — the mobile client converts to JPEG while
 * compressing (ADR-013), so only web-renderable formats ever reach R2.
 */
export const UPLOAD_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  // An Excel file, for a document in Ajuda only (RAPP-1039).
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const uploadContentTypeSchema = z.enum(UPLOAD_CONTENT_TYPES);
export type UploadContentType = (typeof UPLOAD_CONTENT_TYPES)[number];

const uploadContentTypeDefinitions = {
  'image/jpeg': { kind: 'image', fileExtension: 'jpg' },
  'image/png': { kind: 'image', fileExtension: 'png' },
  'image/webp': { kind: 'image', fileExtension: 'webp' },
  'video/mp4': { kind: 'video', fileExtension: 'mp4' },
  'video/quicktime': { kind: 'video', fileExtension: 'mov' },
  'application/pdf': { kind: 'document', fileExtension: 'pdf' },
  'application/msword': { kind: 'document', fileExtension: 'doc' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    kind: 'document',
    fileExtension: 'docx',
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    kind: 'document',
    fileExtension: 'xlsx',
  },
} as const satisfies Record<UploadContentType, UploadContentTypeDefinition>;

export function getUploadKindForContentType(contentType: UploadContentType): UploadKind {
  return uploadContentTypeDefinitions[contentType].kind;
}

export function getFileExtensionForUploadContentType(contentType: UploadContentType): string {
  return uploadContentTypeDefinitions[contentType].fileExtension;
}

/**
 * The hard byte ceiling per kind. Images are capped at the COMPRESSED ceiling
 * (ADR-013): the client compresses to <= 1 MB before asking for a URL, so a
 * larger declared size means the client skipped compression.
 */
export function getMaxBytesForUploadContentType(contentType: UploadContentType): number {
  const kind = getUploadKindForContentType(contentType);
  if (kind === 'image') {
    return tokens.upload.maxImageBytes;
  }
  if (kind === 'document') {
    return tokens.upload.maxDocumentBytes;
  }
  return tokens.upload.maxVideoBytes;
}

/**
 * A mint request: what the client declares about the file it is about to send.
 * Every field is re-checked server-side, and `contentLength` is additionally
 * pinned into the presigned signature, so a client that under-declares its size
 * gets a signature mismatch from R2 rather than a free pass.
 */
export const uploadUrlRequestSchema = z
  .object({
    folder: uploadFolderSchema,
    contentType: uploadContentTypeSchema,
    contentLength: z.int().positive(),
  })
  .superRefine((request, context) => {
    const kind = getUploadKindForContentType(request.contentType);
    if (request.folder === 'profile-banners' && request.contentLength > PROFILE_BANNER_MAX_BYTES) {
      context.addIssue({
        code: 'custom',
        path: ['contentLength'],
        message: 'Profile banners must be 5 MB or smaller',
      });
    }
    if (request.folder === 'documents' && kind === 'video') {
      context.addIssue({
        code: 'custom',
        path: ['contentType'],
        message: 'Internal documents accept PDF, images, and Word documents only',
      });
    }
    if (
      request.contentType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' &&
      request.folder !== 'knowledge-base'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['contentType'],
        message: 'Excel files are accepted for documents in Ajuda only',
      });
    }
    if (
      request.folder === 'intake-answers' &&
      kind !== 'image' &&
      request.contentType !== 'application/pdf'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['contentType'],
        message: 'Answer files accept photos and PDF documents only',
      });
    }
    if (
      ['organization-branding', 'profile-banners', 'profile-photos'].includes(request.folder) &&
      kind !== 'image'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['contentType'],
        message: 'This folder accepts images only',
      });
    }
    const maxBytes = getMaxBytesForUploadContentType(request.contentType);
    if (request.contentLength > maxBytes) {
      context.addIssue({
        code: 'too_big',
        origin: 'number',
        maximum: maxBytes,
        inclusive: true,
        path: ['contentLength'],
        message: `File exceeds the ${maxBytes}-byte limit for this file type`,
      });
    }
  });

export type UploadUrlRequest = z.infer<typeof uploadUrlRequestSchema>;

/**
 * The mint response. `requiredHeaders` is not advisory: those exact headers are
 * inside the signature, so the PUT fails at R2 if the client changes any of
 * them. The client sends them verbatim rather than composing its own.
 */
export const uploadUrlResponseSchema = z.object({
  uploadUrl: z.url(),
  objectKey: z.string().min(1),
  expiresAt: z.iso.datetime(),
  requiredHeaders: z.record(z.string(), z.string()),
});
export type UploadUrlResponse = z.infer<typeof uploadUrlResponseSchema>;

/**
 * Maps a validation failure to the error code the user should see, so a
 * rejected upload says "wrong file type" or "too big" instead of a generic
 * "check the form" (the codes carry translated, actionable messages).
 */
export function getUploadErrorCodeForIssue(issue: z.core.$ZodIssue): AppErrorCode {
  const field = issue.path[0];
  if (field === 'contentType') {
    return 'UPLOAD-2';
  }
  if (field === 'contentLength') {
    return issue.code === 'too_big' ? 'UPLOAD-3' : 'VALIDATION-1';
  }
  return 'VALIDATION-1';
}

/**
 * Removing every object one participant uploaded, as part of her erasure
 * (RAPP-26, ADR-023).
 *
 * The ONLY field is who. Deliberately: the tenant prefix and the folder list
 * are derived by the Worker from the caller's own verified profile, so there is
 * nothing here an attacker could set to widen the sweep to another
 * organization, another folder, or an arbitrary key.
 */
export const purgeParticipantMediaRequestSchema = z.object({
  participantId: z.uuid(),
});
export type PurgeParticipantMediaRequest = z.infer<typeof purgeParticipantMediaRequestSchema>;

export const purgeParticipantMediaResponseSchema = z.object({
  objectsDeleted: z.int().nonnegative(),
});
export type PurgeParticipantMediaResponse = z.infer<typeof purgeParticipantMediaResponseSchema>;
