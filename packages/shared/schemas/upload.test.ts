import { describe, expect, test } from 'bun:test';
import { tokens } from '../tokens';
import {
  getFileExtensionForUploadContentType,
  getMaxBytesForUploadContentType,
  getUploadErrorCodeForIssue,
  getUploadKindForContentType,
  isFolderWritableBy,
  STAFF_ONLY_UPLOAD_FOLDERS,
  TEAM_FOLDER_PERMISSIONS,
  UPLOAD_CONTENT_TYPES,
  UPLOAD_FOLDERS,
  uploadUrlRequestSchema,
  uploadUrlResponseSchema,
} from './upload';

const validRequest = {
  folder: 'gallery',
  contentType: 'image/jpeg',
  contentLength: 500_000,
} as const;

describe('uploadUrlRequestSchema', () => {
  test('accepts a well-formed request', () => {
    expect(uploadUrlRequestSchema.parse(validRequest)).toEqual({ ...validRequest });
  });

  test('rejects a folder the app does not define', () => {
    const result = uploadUrlRequestSchema.safeParse({ ...validRequest, folder: '../../etc' });
    expect(result.success).toBe(false);
  });

  test('rejects a content type outside the allowlist', () => {
    const result = uploadUrlRequestSchema.safeParse({
      ...validRequest,
      contentType: 'application/x-msdownload',
    });
    expect(result.success).toBe(false);
    expect(getUploadErrorCodeForIssue(result.error!.issues[0]!)).toBe('UPLOAD-2');
  });

  test('rejects an image over the image cap with a size-specific code', () => {
    const result = uploadUrlRequestSchema.safeParse({
      ...validRequest,
      contentLength: tokens.upload.maxImageBytes + 1,
    });
    expect(result.success).toBe(false);
    expect(getUploadErrorCodeForIssue(result.error!.issues[0]!)).toBe('UPLOAD-3');
  });

  test('accepts a video far over the image cap but under the video cap', () => {
    const result = uploadUrlRequestSchema.safeParse({
      folder: 'gallery',
      contentType: 'video/mp4',
      contentLength: tokens.upload.maxImageBytes * 5,
    });
    expect(result.success).toBe(true);
  });

  test('allows internal PDFs and Word documents under the document cap', () => {
    for (const contentType of [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ] as const) {
      const result = uploadUrlRequestSchema.safeParse({
        folder: 'documents',
        contentType,
        contentLength: tokens.upload.maxDocumentBytes,
      });
      expect(result.success).toBe(true);
      expect(getMaxBytesForUploadContentType(contentType)).toBe(tokens.upload.maxDocumentBytes);
    }
  });

  test('allows an Excel file for a document in Ajuda and nowhere else (RAPP-1039)', () => {
    const excel = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' as const;
    expect(
      uploadUrlRequestSchema.safeParse({
        folder: 'knowledge-base',
        contentType: excel,
        contentLength: tokens.upload.maxDocumentBytes,
      }).success,
    ).toBe(true);
    expect(getMaxBytesForUploadContentType(excel)).toBe(tokens.upload.maxDocumentBytes);
    for (const folder of ['documents', 'gallery', 'intake-answers'] as const) {
      const result = uploadUrlRequestSchema.safeParse({
        folder,
        contentType: excel,
        contentLength: 1_000,
      });
      expect(result.success).toBe(false);
      expect(getUploadErrorCodeForIssue(result.error!.issues[0]!)).toBe('UPLOAD-2');
    }
  });

  test('rejects videos from the internal document area and non-images from branding', () => {
    expect(
      uploadUrlRequestSchema.safeParse({
        folder: 'documents',
        contentType: 'video/mp4',
        contentLength: 1_000,
      }).success,
    ).toBe(false);
    expect(
      uploadUrlRequestSchema.safeParse({
        folder: 'organization-branding',
        contentType: 'application/pdf',
        contentLength: 1_000,
      }).success,
    ).toBe(false);
  });

  test('rejects a video over the video cap', () => {
    const result = uploadUrlRequestSchema.safeParse({
      folder: 'gallery',
      contentType: 'video/mp4',
      contentLength: tokens.upload.maxVideoBytes + 1,
    });
    expect(result.success).toBe(false);
    expect(getUploadErrorCodeForIssue(result.error!.issues[0]!)).toBe('UPLOAD-3');
  });

  test('rejects a zero-byte or negative declared size', () => {
    expect(uploadUrlRequestSchema.safeParse({ ...validRequest, contentLength: 0 }).success).toBe(
      false,
    );
    expect(uploadUrlRequestSchema.safeParse({ ...validRequest, contentLength: -1 }).success).toBe(
      false,
    );
  });

  test('rejects a fractional declared size', () => {
    expect(uploadUrlRequestSchema.safeParse({ ...validRequest, contentLength: 10.5 }).success).toBe(
      false,
    );
  });

  test('strips unknown keys so a client cannot smuggle an object key', () => {
    const parsed = uploadUrlRequestSchema.parse({
      ...validRequest,
      objectKey: '../../someone-elses-folder/file.jpg',
    });
    expect(parsed).not.toHaveProperty('objectKey');
  });
});

describe('content-type helpers', () => {
  test('every allowed content type maps to a kind, a cap, and an extension', () => {
    for (const contentType of UPLOAD_CONTENT_TYPES) {
      expect(['image', 'video', 'document']).toContain(getUploadKindForContentType(contentType));
      expect(getMaxBytesForUploadContentType(contentType)).toBeGreaterThan(0);
      expect(getFileExtensionForUploadContentType(contentType)).toMatch(/^[a-z0-9]+$/);
    }
  });

  test('the image cap is the compressed-image ceiling from the tokens (ADR-013)', () => {
    expect(getMaxBytesForUploadContentType('image/jpeg')).toBe(tokens.upload.maxImageBytes);
    expect(getMaxBytesForUploadContentType('video/mp4')).toBe(tokens.upload.maxVideoBytes);
  });
});

describe('folder authorization', () => {
  const none = new Set<string>();

  test('her answer files have a private folder of their own, photos and PDFs only (RAPP-610)', () => {
    expect(UPLOAD_FOLDERS).toContain('intake-answers');
    expect(isFolderWritableBy('intake-answers', 'player', none)).toBe(true);
    const request = { folder: 'intake-answers', contentLength: 2048 };
    expect(
      uploadUrlRequestSchema.safeParse({ ...request, contentType: 'application/pdf' }).success,
    ).toBe(true);
    expect(
      uploadUrlRequestSchema.safeParse({ ...request, contentType: 'image/webp' }).success,
    ).toBe(true);
    expect(uploadUrlRequestSchema.safeParse({ ...request, contentType: 'video/mp4' }).success).toBe(
      false,
    );
    expect(
      uploadUrlRequestSchema.safeParse({ ...request, contentType: 'application/msword' }).success,
    ).toBe(false);
  });

  test('allows player feedback images in their dedicated private folder', () => {
    expect(UPLOAD_FOLDERS).toContain('feedback');
    expect(isFolderWritableBy('feedback' as never, 'player', none)).toBe(true);
  });

  test('team folders are closed to players and entities, whatever they claim to hold', () => {
    for (const folder of STAFF_ONLY_UPLOAD_FOLDERS) {
      const codes = new Set(TEAM_FOLDER_PERMISSIONS[folder]);
      expect(isFolderWritableBy(folder, 'player', codes)).toBe(false);
      expect(isFolderWritableBy(folder, 'entity', codes)).toBe(false);
    }
  });

  test('a team folder opens with one of its permissions, and only then (RAPP-233)', () => {
    for (const folder of STAFF_ONLY_UPLOAD_FOLDERS) {
      const [code] = TEAM_FOLDER_PERMISSIONS[folder];
      expect(isFolderWritableBy(folder, 'staff', new Set([code!]))).toBe(true);
      // No permissions is also what a session without its second factor gets.
      expect(isFolderWritableBy(folder, 'staff', none)).toBe(false);
    }
    expect(
      isFolderWritableBy('organization-branding', 'admin', new Set(['announcements.edit'])),
    ).toBe(false);
  });

  test('the preview account uploads to no folder (RAPP-370)', () => {
    for (const folder of UPLOAD_FOLDERS) {
      const codes = new Set(Object.values(TEAM_FOLDER_PERMISSIONS).flat());
      expect(isFolderWritableBy(folder, 'preview', codes)).toBe(false);
    }
  });

  test('community folders are open to every signed-in role but the preview', () => {
    const staffOnlyFolders: readonly string[] = STAFF_ONLY_UPLOAD_FOLDERS;
    const communityFolders = UPLOAD_FOLDERS.filter((folder) => !staffOnlyFolders.includes(folder));
    expect(communityFolders.length).toBeGreaterThan(0);
    for (const folder of communityFolders) {
      for (const role of ['player', 'staff', 'admin', 'entity'] as const) {
        expect(isFolderWritableBy(folder, role, none)).toBe(true);
      }
    }
  });
});

describe('uploadUrlResponseSchema', () => {
  test('parses a well-formed mint response', () => {
    const response = {
      uploadUrl: 'https://account.r2.cloudflarestorage.com/bucket/key?X-Amz-Signature=abc',
      objectKey: 'org/gallery/user/2026/07/file.jpg',
      expiresAt: '2026-07-23T10:00:00.000Z',
      requiredHeaders: { 'content-type': 'image/jpeg' },
    };
    expect(uploadUrlResponseSchema.parse(response)).toEqual(response);
  });

  test('rejects a response whose upload URL is not a URL', () => {
    expect(
      uploadUrlResponseSchema.safeParse({
        uploadUrl: 'not-a-url',
        objectKey: 'k',
        expiresAt: '2026-07-23T10:00:00.000Z',
        requiredHeaders: {},
      }).success,
    ).toBe(false);
  });
});
