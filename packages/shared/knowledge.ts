import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { isCategoryColor } from './category-colors';
import { AppError } from './errors';
import { getContentLanguageFallbacks } from './i18n/localized-content';
import { photoFocusSchema } from './photo-focus';
import {
  languageCodeSchema,
  publishedTranslationsSchema,
  type LanguageCode,
} from './schemas/language';
import {
  MAX_STORY_IMAGES,
  participantStoryResendSchema,
  participantStorySubmissionSchema,
  type ParticipantStoryResend,
  type ParticipantStorySubmission,
} from './story-submission';
import { tokens } from './tokens';
import type { Database } from './types/database';

export const KNOWLEDGE_CONTENT_TYPES = [
  'article',
  'tutorial',
  'video',
  'external_link',
  'participant_story',
] as const;
export const STORY_STATUSES = [
  'submitted',
  'in_review',
  'changes_requested',
  'published',
  'rejected',
] as const;
export const KNOWLEDGE_KIND_FILTERS = ['all', 'articles', 'stories'] as const;
/**
 * The three lists staff see in the dashboard (RAPP-999): Guies and Documents
 * in Ajuda, Històries in Comunitat, the same split the player app shows.
 */
export const KNOWLEDGE_STAFF_SCOPES = ['guides', 'stories', 'documents'] as const;
export type KnowledgeStaffScope = (typeof KNOWLEDGE_STAFF_SCOPES)[number];
export const KNOWLEDGE_STORY_STATUS_FILTERS = ['all', ...STORY_STATUSES] as const;
export const MAX_KNOWLEDGE_TITLE_LENGTH = 200;
export const MAX_KNOWLEDGE_BLOCK_TEXT_LENGTH = 10_000;
export const MAX_KNOWLEDGE_STEP_TITLE_LENGTH = 300;
export const MAX_KNOWLEDGE_IMAGE_ALT_LENGTH = 500;
export const MAX_KNOWLEDGE_REVIEWER_NOTE_LENGTH = 2_000;
export const KNOWLEDGE_PAGE_SIZE = 25;

export type KnowledgeContentType = (typeof KNOWLEDGE_CONTENT_TYPES)[number];
export type StoryStatus = (typeof STORY_STATUSES)[number];
export type KnowledgeKindFilter = (typeof KNOWLEDGE_KIND_FILTERS)[number];
export type KnowledgeStoryStatusFilter = (typeof KNOWLEDGE_STORY_STATUS_FILTERS)[number];

const nonEmptyText = (maximum: number) => z.string().trim().min(1).max(maximum);
const optionalObjectKey = z.string().trim().min(1).max(2_000).nullable();

export const knowledgeBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('paragraph'),
    text: nonEmptyText(MAX_KNOWLEDGE_BLOCK_TEXT_LENGTH),
  }),
  z
    .object({
      type: z.literal('step'),
      title: nonEmptyText(MAX_KNOWLEDGE_STEP_TITLE_LENGTH),
      text: nonEmptyText(MAX_KNOWLEDGE_BLOCK_TEXT_LENGTH),
      imageUrl: optionalObjectKey,
      imageAlt: nonEmptyText(MAX_KNOWLEDGE_IMAGE_ALT_LENGTH).nullable(),
    })
    .superRefine((block, context) => {
      if (block.imageUrl !== null && block.imageAlt === null) {
        context.addIssue({
          code: 'custom',
          path: ['imageAlt'],
          message: 'A step image requires alternative text',
        });
      }
      if (block.imageUrl === null && block.imageAlt !== null) {
        context.addIssue({
          code: 'custom',
          path: ['imageAlt'],
          message: 'Alternative text requires an image',
        });
      }
    }),
]);

export type KnowledgeBlock = z.infer<typeof knowledgeBlockSchema>;
export const knowledgeBlocksSchema = z.array(knowledgeBlockSchema).min(1).max(50);

/** The body per language, with no language required: a document with a file has none. */
const localizedKnowledgeBlocksSchema = z.object({
  ca: knowledgeBlocksSchema.optional(),
  es: knowledgeBlocksSchema.optional(),
  en: knowledgeBlocksSchema.optional(),
  fr: knowledgeBlocksSchema.optional(),
  ar: knowledgeBlocksSchema.optional(),
  fa: knowledgeBlocksSchema.optional(),
});

function hasAnyBodyLanguage(body: z.infer<typeof localizedKnowledgeBlocksSchema>): boolean {
  return languageCodeSchema.options.some((language) => body[language] !== undefined);
}

export const localizedKnowledgeBodySchema =
  localizedKnowledgeBlocksSchema.refine(hasAnyBodyLanguage);
export type LocalizedKnowledgeBody = z.infer<typeof localizedKnowledgeBodySchema>;

/**
 * A document in Ajuda can be an uploaded file instead of a written body
 * (RAPP-1039): a PDF, a Word file or an Excel file, as the club asked. The
 * older Word and Excel formats (.doc, .xls) are left out: every current Office
 * saves the newer ones, and the old ones can carry macros to the players'
 * phones. The size limit is the internal documents' one. A document holds one
 * file per app language (RAPP-1076). The database check accepts the same three
 * types, each only with its own extension.
 */
const KNOWLEDGE_FILE_TYPES = {
  'application/pdf': { extension: 'pdf', downloadKey: 'downloadPdf' },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': {
    extension: 'docx',
    downloadKey: 'downloadWord',
  },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': {
    extension: 'xlsx',
    downloadKey: 'downloadExcel',
  },
} as const;
export type KnowledgeFileContentType = keyof typeof KNOWLEDGE_FILE_TYPES;
export const KNOWLEDGE_FILE_CONTENT_TYPES = Object.keys(KNOWLEDGE_FILE_TYPES) as [
  KnowledgeFileContentType,
  ...KnowledgeFileContentType[],
];
/**
 * The file picker's filter in the browser's format: each type and each
 * extension, as a browser can leave the type of a Word or Excel file empty.
 */
export const KNOWLEDGE_FILE_ACCEPT = [
  ...KNOWLEDGE_FILE_CONTENT_TYPES,
  ...Object.values(KNOWLEDGE_FILE_TYPES).map(({ extension }) => `.${extension}`),
].join(',');
export const MAX_KNOWLEDGE_FILE_NAME_LENGTH = 255;

export const knowledgeFileSchema = z.object({
  objectKey: z.string().trim().min(1).max(2_000),
  name: nonEmptyText(MAX_KNOWLEDGE_FILE_NAME_LENGTH),
  contentType: z.enum(KNOWLEDGE_FILE_CONTENT_TYPES),
  size: z.int().min(1).max(tokens.upload.maxDocumentBytes),
});
export type KnowledgeFile = z.infer<typeof knowledgeFileSchema>;

/** A document's files, one per app language at most (RAPP-1076). */
export const knowledgeFilesSchema = z.object({
  ca: knowledgeFileSchema.optional(),
  es: knowledgeFileSchema.optional(),
  en: knowledgeFileSchema.optional(),
  fr: knowledgeFileSchema.optional(),
  ar: knowledgeFileSchema.optional(),
  fa: knowledgeFileSchema.optional(),
});
export type KnowledgeFiles = z.infer<typeof knowledgeFilesSchema>;

export function hasKnowledgeFiles(files: KnowledgeFiles): boolean {
  return languageCodeSchema.options.some((language) => files[language] !== undefined);
}

/**
 * The file a reader opens (RAPP-1076): the one in her language; with none, the
 * Spanish one; with none, the first in the app's language order.
 */
export function resolveKnowledgeFile(
  files: KnowledgeFiles,
  language: LanguageCode,
): KnowledgeFile | null {
  return (
    files[language] ??
    files.es ??
    languageCodeSchema.options.map((candidate) => files[candidate]).find((file) => file) ??
    null
  );
}

export type KnowledgeFileCheck =
  | { readonly ok: true; readonly contentType: KnowledgeFileContentType }
  | { readonly ok: false; readonly code: 'UPLOAD-2' | 'UPLOAD-3' };

/**
 * A file chosen on the device. Its extension and the type the device declares
 * must name the same accepted type: a file named `.docx` that says it is a PDF
 * is refused (UPLOAD-2). When one of the two is missing, the other decides. A
 * file over the size limit is refused with UPLOAD-3.
 */
export function checkKnowledgeFile(file: {
  readonly name: string;
  readonly contentType: string;
  readonly size: number;
}): KnowledgeFileCheck {
  const extension = /\.([A-Za-z0-9]+)$/.exec(file.name.trim())?.[1]?.toLowerCase();
  const byExtension =
    extension === undefined
      ? undefined
      : (KNOWLEDGE_FILE_CONTENT_TYPES.find(
          (type) => KNOWLEDGE_FILE_TYPES[type].extension === extension,
        ) ?? null);
  const declared = file.contentType === '' ? undefined : file.contentType;
  const contentType = byExtension ?? declared;
  const isAccepted =
    byExtension !== null &&
    contentType !== undefined &&
    (declared === undefined || declared === contentType) &&
    (KNOWLEDGE_FILE_CONTENT_TYPES as readonly string[]).includes(contentType);
  if (!isAccepted) return { ok: false, code: 'UPLOAD-2' };
  if (file.size <= 0 || file.size > tokens.upload.maxDocumentBytes) {
    return { ok: false, code: 'UPLOAD-3' };
  }
  return { ok: true, contentType: contentType as KnowledgeFileContentType };
}

/** The label of the button that opens a document's file, naming its type. */
export function knowledgeFileDownloadKey(
  contentType: KnowledgeFileContentType,
): (typeof KNOWLEDGE_FILE_TYPES)[KnowledgeFileContentType]['downloadKey'] {
  return KNOWLEDGE_FILE_TYPES[contentType].downloadKey;
}

export const knowledgeTitleSchema = z
  .object({
    ca: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
    es: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
    en: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
    fr: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
    ar: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
    fa: nonEmptyText(MAX_KNOWLEDGE_TITLE_LENGTH).optional(),
  })
  .refine((title) => languageCodeSchema.options.some((language) => title[language] !== undefined));
export type KnowledgeLocalizedText = z.infer<typeof knowledgeTitleSchema>;

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,15}$/;
const VIMEO_ID = /^\d{6,12}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com', 'player.vimeo.com']);

export function normalizeVideoEmbedUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase();
  if (YOUTUBE_HOSTS.has(host)) {
    const pathParts = url.pathname.split('/').filter(Boolean);
    const videoId =
      host === 'youtu.be'
        ? pathParts[0]
        : pathParts[0] === 'embed'
          ? pathParts[1]
          : url.searchParams.get('v');
    return videoId !== null && videoId !== undefined && YOUTUBE_ID.test(videoId)
      ? `https://www.youtube-nocookie.com/embed/${videoId}`
      : null;
  }

  if (VIMEO_HOSTS.has(host)) {
    const pathParts = url.pathname.split('/').filter(Boolean);
    const videoId = pathParts[0] === 'video' ? pathParts[1] : pathParts[0];
    return videoId !== undefined && VIMEO_ID.test(videoId)
      ? `https://player.vimeo.com/video/${videoId}`
      : null;
  }
  return null;
}

const storyTransitions: Readonly<Record<StoryStatus, readonly StoryStatus[]>> = {
  submitted: ['in_review'],
  in_review: ['changes_requested', 'published', 'rejected'],
  changes_requested: ['submitted'],
  published: [],
  rejected: [],
};

export function canTransitionStoryStatus(from: StoryStatus, to: StoryStatus): boolean {
  return storyTransitions[from].includes(to);
}

function hasEveryLanguage<T>(
  value: Partial<Record<LanguageCode, T>>,
): value is Record<LanguageCode, T> {
  return languageCodeSchema.options.every((language) => value[language] !== undefined);
}

export function hasAlignedKnowledgeBlocks(body: LocalizedKnowledgeBody): boolean {
  if (!hasEveryLanguage(body)) return false;
  const source = body.ca;
  return languageCodeSchema.options.every((language) => {
    const translated = body[language];
    return (
      translated.length === source.length &&
      translated.every((block, index) => block.type === source[index]?.type)
    );
  });
}

export const knowledgeArticleInputSchema = z
  .object({
    categoryId: z.uuid(),
    title: knowledgeTitleSchema,
    /** Empty for a document with a file; the checks below ask for it otherwise. */
    body: localizedKnowledgeBlocksSchema,
    /** The uploaded files of a document, one per language (RAPP-1076); none for a written resource. */
    files: knowledgeFilesSchema.default({}),
    /** Notify every player when it is published (RAPP-1077). Never for a story. */
    notifyPlayers: z.boolean().default(false),
    imageUrl: optionalObjectKey,
    /** The part of the cover cards keep (RAPP-932); null keeps the default crop. */
    imageFocus: photoFocusSchema.nullable(),
    videoUrl: z.string().trim().min(1).max(2_000).nullable(),
    externalUrl: z.url().nullable(),
    contentType: z.enum(KNOWLEDGE_CONTENT_TYPES),
    storyStatus: z.enum(STORY_STATUSES).nullable(),
    authorId: z.uuid().nullable(),
    submissionLanguage: languageCodeSchema.nullable().default(null),
    storyImageUrls: z.array(z.string().trim().min(1).max(2_000)).max(MAX_STORY_IMAGES).default([]),
    publicationConsent: z.boolean().nullable().default(null),
    publicationConsentAt: z.iso.datetime({ offset: true }).nullable().default(null),
    publicationConsentVersion: z.string().trim().min(1).max(100).nullable().default(null),
    reviewerNote: z.string().trim().max(MAX_KNOWLEDGE_REVIEWER_NOTE_LENGTH).nullable(),
    isPublished: z.boolean(),
    publishedAt: z.iso.datetime({ offset: true }).nullable(),
    expiresAt: z.iso.datetime({ offset: true }).nullable(),
  })
  .superRefine((article, context) => {
    const hasFile = hasKnowledgeFiles(article.files);
    if (hasFile && hasAnyBodyLanguage(article.body)) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'A document is either written or a file',
      });
    }
    if (!hasFile && !hasAnyBodyLanguage(article.body)) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'A written resource needs a body',
      });
    }
    if (
      hasFile &&
      (article.contentType !== 'article' ||
        article.videoUrl !== null ||
        article.externalUrl !== null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['files'],
        message: 'A file is a staff document without a video or an external link',
      });
    }
    if (article.notifyPlayers && article.contentType === 'participant_story') {
      context.addIssue({
        code: 'custom',
        path: ['notifyPlayers'],
        message: 'Only help items notify the players',
      });
    }
    if (article.videoUrl !== null && normalizeVideoEmbedUrl(article.videoUrl) === null) {
      context.addIssue({ code: 'custom', path: ['videoUrl'], message: 'Video URL is not allowed' });
    }
    if (article.externalUrl !== null && !article.externalUrl.startsWith('https://')) {
      context.addIssue({
        code: 'custom',
        path: ['externalUrl'],
        message: 'External links must use HTTPS',
      });
    }
    if (article.expiresAt !== null && article.publishedAt !== null) {
      if (new Date(article.expiresAt).getTime() <= new Date(article.publishedAt).getTime()) {
        context.addIssue({
          code: 'custom',
          path: ['expiresAt'],
          message: 'Expiry must be later than publication',
        });
      }
    }

    const isStory = article.contentType === 'participant_story';
    if (isStory && (article.authorId === null || article.storyStatus === null)) {
      context.addIssue({
        code: 'custom',
        path: ['authorId'],
        message: 'Participant stories require an author and review state',
      });
    }
    if (!isStory && (article.authorId !== null || article.storyStatus !== null)) {
      context.addIssue({
        code: 'custom',
        path: ['storyStatus'],
        message: 'Only participant stories carry author review state',
      });
    }
    if (isStory) {
      const sourceLanguage = article.submissionLanguage ?? 'ca';
      if (
        article.title[sourceLanguage] === undefined ||
        article.body[sourceLanguage] === undefined
      ) {
        context.addIssue({
          code: 'custom',
          path: ['submissionLanguage'],
          message: 'Participant story content must retain its source language',
        });
      }
    }
    if (
      !isStory &&
      (article.submissionLanguage !== null ||
        article.storyImageUrls.length > 0 ||
        article.publicationConsent !== null ||
        article.publicationConsentAt !== null ||
        article.publicationConsentVersion !== null)
    ) {
      context.addIssue({
        code: 'custom',
        path: ['submissionLanguage'],
        message: 'Only participant stories carry submission evidence',
      });
    }
    if (
      !isStory &&
      (article.title.ca === undefined || (!hasFile && article.body.ca === undefined))
    ) {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Staff knowledge drafts require a Catalan source',
      });
    }
    if (isStory && article.storyStatus !== 'published' && article.isPublished) {
      context.addIssue({
        code: 'custom',
        path: ['isPublished'],
        message: 'A story can publish only from the published review state',
      });
    }
    if (isStory && article.storyStatus === 'published' && !article.isPublished) {
      context.addIssue({
        code: 'custom',
        path: ['storyStatus'],
        message: 'A published story must be visible',
      });
    }

    if (!article.isPublished) return;
    if (article.publishedAt === null) {
      context.addIssue({
        code: 'custom',
        path: ['publishedAt'],
        message: 'Published content needs a publication time',
      });
    }
    if (!hasEveryLanguage(article.title)) {
      context.addIssue({
        code: 'custom',
        path: ['title'],
        message: 'Every title language must be complete before publication',
      });
    }
    if (!hasFile && !hasAlignedKnowledgeBlocks(article.body)) {
      context.addIssue({
        code: 'custom',
        path: ['body'],
        message: 'Every body language must have the same complete block structure',
      });
    }
  });

export type KnowledgeArticleInput = z.infer<typeof knowledgeArticleInputSchema>;

export const knowledgeSearchSchema = z.object({
  kind: z.enum(KNOWLEDGE_KIND_FILTERS).catch('all').default('all'),
  storyStatus: z.enum(KNOWLEDGE_STORY_STATUS_FILTERS).catch('all').default('all'),
  page: z.coerce.number().int().min(1).max(10_000).catch(1).default(1),
});
export type KnowledgeSearch = z.infer<typeof knowledgeSearchSchema>;

export interface KnowledgeCategoryRow {
  readonly id: string;
  readonly name: KnowledgeLocalizedText;
  readonly slug: string;
  readonly icon: string;
  /** One of the category palette's colours (RAPP-868), see `@ramassa/shared/category-colors`. */
  readonly color: string;
  readonly sort_order: number;
  /** The club's base documents (RAPP-972): their own card in Ajuda, never a Guies category. */
  readonly is_base_documents: boolean;
}

export interface KnowledgeArticleListRow {
  readonly id: string;
  readonly category_id: string;
  readonly category: KnowledgeCategoryRow;
  readonly title: KnowledgeLocalizedText;
  readonly body: LocalizedKnowledgeBody;
  readonly image_url: string | null;
  /** The cover's focus (RAPP-932): both set, or both null for the default crop. */
  readonly image_focus_x: number | null;
  readonly image_focus_y: number | null;
  readonly video_url: string | null;
  readonly external_url: string | null;
  /**
   * A document's uploaded file (RAPP-1039): the database's mirror of `files`
   * for the phones on an older version. Read `files` instead.
   */
  readonly file_object_key: string | null;
  readonly file_name: string | null;
  readonly file_content_type: string | null;
  readonly file_size: number | null;
  /** A document's files per language as stored (RAPP-1076); read with `knowledgeArticleFiles`. */
  readonly files: unknown;
  /** Staff chose to notify every player when it is published (RAPP-1077). */
  readonly notify_players: boolean;
  readonly content_type: KnowledgeContentType;
  readonly story_status: StoryStatus | null;
  readonly submission_language: LanguageCode | null;
  readonly story_image_urls: readonly string[];
  readonly publication_consent: boolean | null;
  readonly publication_consent_at: string | null;
  readonly publication_consent_version: string | null;
  readonly author_id: string | null;
  readonly author_first_name: string | null;
  /** Who created it: the team member for an article (RAPP-639). */
  readonly created_by: string | null;
  readonly reviewer_note: string | null;
  readonly is_published: boolean;
  readonly published_at: string | null;
  readonly expires_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface KnowledgeArticlePage {
  readonly rows: readonly KnowledgeArticleListRow[];
  readonly total: number;
}

type Client = SupabaseClient<Database>;
const KNOWLEDGE_COLUMNS =
  'id, category_id, category:knowledge_categories!knowledge_articles_category_same_org(id, name, slug, icon, color, sort_order, is_base_documents), title, body, image_url, image_focus_x, image_focus_y, video_url, external_url, file_object_key, file_name, file_content_type, file_size, files, notify_players, content_type, story_status, submission_language, story_image_urls, publication_consent, publication_consent_at, publication_consent_version, author_id, author_first_name, created_by, reviewer_note, is_published, published_at, expires_at, created_at, updated_at';

const KNOWLEDGE_CATEGORY_COLUMNS = 'id, name, slug, icon, color, sort_order, is_base_documents';

export async function fetchKnowledgeCategories(
  client: Client,
  options: { readonly signal?: AbortSignal } = {},
): Promise<KnowledgeCategoryRow[]> {
  let query = client
    .from('knowledge_categories')
    .select(KNOWLEDGE_CATEGORY_COLUMNS)
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return (data ?? []) as KnowledgeCategoryRow[];
}

export const MAX_KNOWLEDGE_CATEGORY_NAME_LENGTH = 200;
export const MAX_KNOWLEDGE_CATEGORY_ICON_LENGTH = 100;
const KNOWLEDGE_CATEGORY_SORT_STEP = 10;

/**
 * A guide category as staff save it (RAPP-869): the name in every language,
 * as the database's `knowledge_categories_name_complete` check asks, and a
 * colour from the one category palette that services also use.
 */
export const knowledgeCategoryInputSchema = z.object({
  name: publishedTranslationsSchema(nonEmptyText(MAX_KNOWLEDGE_CATEGORY_NAME_LENGTH)),
  slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  icon: nonEmptyText(MAX_KNOWLEDGE_CATEGORY_ICON_LENGTH),
  color: z.string().refine(isCategoryColor),
});
export type KnowledgeCategoryInput = z.infer<typeof knowledgeCategoryInputSchema>;

/** A new category goes after the last one, so the list keeps the order staff already see. */
export async function createKnowledgeCategory(
  client: Client,
  rawInput: KnowledgeCategoryInput,
): Promise<KnowledgeCategoryRow> {
  const input = knowledgeCategoryInputSchema.parse(rawInput);
  const last = await client
    .from('knowledge_categories')
    .select('sort_order')
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (last.error) throw new AppError('DB-1', { message: last.error.message });
  const { data, error } = await client
    .from('knowledge_categories')
    .insert({
      ...input,
      sort_order: (last.data?.sort_order ?? 0) + KNOWLEDGE_CATEGORY_SORT_STEP,
    })
    .select(KNOWLEDGE_CATEGORY_COLUMNS)
    .single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as KnowledgeCategoryRow;
}

export async function updateKnowledgeCategory(
  client: Client,
  categoryId: string,
  rawInput: KnowledgeCategoryInput,
): Promise<KnowledgeCategoryRow> {
  const input = knowledgeCategoryInputSchema.parse(rawInput);
  const { data, error } = await client
    .from('knowledge_categories')
    .update(input)
    .eq('id', z.uuid().parse(categoryId))
    .select(KNOWLEDGE_CATEGORY_COLUMNS)
    .single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as KnowledgeCategoryRow;
}

/** The database refuses this while a guide still uses the category (its foreign key). */
export async function deleteKnowledgeCategory(client: Client, categoryId: string): Promise<void> {
  const { error } = await client
    .from('knowledge_categories')
    .delete()
    .eq('id', z.uuid().parse(categoryId));
  if (error) throw new AppError('DB-1', { message: error.message });
}

/** A document's stored files per language (RAPP-1076); none for a written resource. */
export function knowledgeArticleFiles(
  article: Pick<KnowledgeArticleListRow, 'files'>,
): KnowledgeFiles {
  const stored =
    article.files !== null && typeof article.files === 'object'
      ? (article.files as Record<string, unknown>)
      : {};
  const files: KnowledgeFiles = {};
  for (const language of languageCodeSchema.options) {
    const parsed = knowledgeFileSchema.safeParse(stored[language]);
    if (parsed.success) files[language] = parsed.data;
  }
  return files;
}

/** The file a reader opens in her language (RAPP-1076), or null for a written resource. */
export function knowledgeArticleFile(
  article: Pick<KnowledgeArticleListRow, 'files'>,
  language: LanguageCode,
): KnowledgeFile | null {
  return resolveKnowledgeFile(knowledgeArticleFiles(article), language);
}

/** The kind of list an article belongs to in the dashboard (RAPP-999). */
export function knowledgeScopeOf(
  article: Pick<KnowledgeArticleListRow, 'content_type' | 'category'>,
): KnowledgeStaffScope {
  if (article.content_type === 'participant_story') return 'stories';
  return article.category.is_base_documents ? 'documents' : 'guides';
}

/** The club's base documents category (RAPP-972), or null when it has none. */
async function fetchBaseDocumentsCategoryId(
  client: Client,
  signal: AbortSignal | undefined,
): Promise<string | null> {
  let query = client.from('knowledge_categories').select('id').eq('is_base_documents', true);
  if (signal !== undefined) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data?.id ?? null;
}

/**
 * One page of articles. With a `scope` (the dashboard's lists, RAPP-999) the
 * scope picks the rows and `kind` is ignored: stories, the base documents, or
 * every other guide, as the phone's Guies leaves the base documents out.
 * Without one it filters by `kind`, as the staff phone asks.
 */
export async function fetchKnowledgeArticles(
  client: Client,
  search: KnowledgeSearch,
  options: { readonly signal?: AbortSignal; readonly scope?: KnowledgeStaffScope } = {},
): Promise<KnowledgeArticlePage> {
  const { scope } = options;
  const baseDocumentsId =
    scope === 'guides' || scope === 'documents'
      ? await fetchBaseDocumentsCategoryId(client, options.signal)
      : null;
  if (scope === 'documents' && baseDocumentsId === null) return { rows: [], total: 0 };
  let query = client.from('knowledge_articles').select(KNOWLEDGE_COLUMNS, { count: 'exact' });
  const kind = scope === undefined ? search.kind : scope === 'stories' ? 'stories' : 'articles';
  if (kind === 'articles') query = query.neq('content_type', 'participant_story');
  if (kind === 'stories') query = query.eq('content_type', 'participant_story');
  if (scope === 'documents' && baseDocumentsId !== null) {
    query = query.eq('category_id', baseDocumentsId);
  }
  if (scope === 'guides' && baseDocumentsId !== null) {
    query = query.neq('category_id', baseDocumentsId);
  }
  const appliesStoryStatus = scope === undefined || scope === 'stories';
  if (appliesStoryStatus && search.storyStatus !== 'all') {
    query = query.eq('story_status', search.storyStatus);
  }
  const from = (search.page - 1) * KNOWLEDGE_PAGE_SIZE;
  query = query
    .order('updated_at', { ascending: false })
    .order('id', { ascending: true })
    .range(from, from + KNOWLEDGE_PAGE_SIZE - 1);
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error, count } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return { rows: (data ?? []) as unknown as KnowledgeArticleListRow[], total: count ?? 0 };
}

export async function fetchKnowledgeArticle(
  client: Client,
  articleId: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<KnowledgeArticleListRow> {
  let query = client.from('knowledge_articles').select(KNOWLEDGE_COLUMNS).eq('id', articleId);
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query.single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as unknown as KnowledgeArticleListRow;
}

export interface ResolvedKnowledgeBlocks {
  readonly language: LanguageCode;
  readonly blocks: readonly KnowledgeBlock[];
}

export function resolveLocalizedKnowledgeBlocks(
  body: LocalizedKnowledgeBody,
  language: LanguageCode,
): ResolvedKnowledgeBlocks | undefined {
  for (const candidate of getContentLanguageFallbacks(language)) {
    const blocks = body[candidate];
    if (blocks !== undefined && blocks.length > 0) return { language: candidate, blocks };
  }
  return undefined;
}

/** Published resources only. Own pending stories use the separate owner query. */
export async function fetchPlayerKnowledgeArticles(
  client: Client,
  options: { readonly signal?: AbortSignal } = {},
): Promise<readonly KnowledgeArticleListRow[]> {
  let query = client
    .from('knowledge_articles')
    .select(KNOWLEDGE_COLUMNS)
    .eq('is_published', true)
    .order('published_at', { ascending: false, nullsFirst: false })
    .order('id', { ascending: true });
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return (data ?? []) as unknown as KnowledgeArticleListRow[];
}

export async function fetchOwnParticipantStories(
  client: Client,
  authorId: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<readonly KnowledgeArticleListRow[]> {
  let query = client
    .from('knowledge_articles')
    .select(KNOWLEDGE_COLUMNS)
    .eq('content_type', 'participant_story')
    .eq('author_id', authorId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return (data ?? []) as unknown as KnowledgeArticleListRow[];
}

export interface ParticipantStoryStatusRow {
  readonly id: string;
  /** Her title, in the language she wrote it (X5). */
  readonly title: KnowledgeLocalizedText;
  readonly story_status: StoryStatus;
  /** The team's note to her, readable by its author (X5). */
  readonly reviewer_note: string | null;
  /** The language she wrote it in; her edits stay in it (RAPP-814). */
  readonly submission_language: LanguageCode | null;
  readonly body: LocalizedKnowledgeBody;
  readonly created_at: string;
  readonly updated_at: string;
}

export async function fetchOwnParticipantStoryStatuses(
  client: Client,
  authorId: string,
  options: { readonly signal?: AbortSignal } = {},
): Promise<readonly ParticipantStoryStatusRow[]> {
  let query = client
    .from('knowledge_articles')
    .select(
      'id, title, story_status, reviewer_note, submission_language, body, created_at, updated_at',
    )
    .eq('content_type', 'participant_story')
    .eq('author_id', authorId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: true });
  if (options.signal !== undefined) query = query.abortSignal(options.signal);
  const { data, error } = await query;
  if (error) throw new AppError('DB-1', { message: error.message });
  return (data ?? []) as ParticipantStoryStatusRow[];
}

export async function submitParticipantStory(
  client: Client,
  rawInput: ParticipantStorySubmission,
): Promise<KnowledgeArticleListRow> {
  const input = participantStorySubmissionSchema.parse(rawInput);
  const title = { [input.language]: input.title };
  const body = { [input.language]: [{ type: 'paragraph', text: input.story }] };
  const { data, error } = await client
    .from('knowledge_articles')
    .insert({
      category_id: input.categoryId,
      title,
      body,
      content_type: 'participant_story',
      story_status: 'submitted',
      author_id: input.authorId,
      submission_language: input.language,
      story_image_urls: input.imageObjectKeys,
      publication_consent: input.publicationConsent,
      publication_consent_version: input.consentVersion,
      is_published: false,
    })
    .select(KNOWLEDGE_COLUMNS)
    .single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as unknown as KnowledgeArticleListRow;
}

/**
 * The title and text she starts from when the team sent her story back for
 * changes: her own words, in the language she wrote them. Null for any other
 * story, which she cannot edit.
 */
export function participantStoryEditableDraft(
  story: Pick<ParticipantStoryStatusRow, 'story_status' | 'submission_language' | 'title' | 'body'>,
): { readonly title: string; readonly story: string } | null {
  if (story.story_status !== 'changes_requested' || story.submission_language === null) {
    return null;
  }
  const language = story.submission_language;
  const blocks = story.body[language] ?? [];
  const text = blocks
    .flatMap((block) => (block.type === 'paragraph' ? [block.text] : [block.title, block.text]))
    .join('\n\n');
  return { title: story.title[language] ?? '', story: text };
}

export async function resendParticipantStory(
  client: Client,
  rawInput: ParticipantStoryResend,
): Promise<void> {
  const input = participantStoryResendSchema.parse(rawInput);
  const { error } = await client.rpc('resend_participant_story', {
    p_story_id: input.storyId,
    p_title: input.title,
    p_story: input.story,
  });
  if (error) throw new AppError('DB-1', { message: error.message });
}

function toDatabaseValues(input: KnowledgeArticleInput, includeAuthorId = true) {
  return {
    category_id: input.categoryId,
    title: input.title,
    body: input.body,
    image_url: input.imageUrl,
    image_focus_x: input.imageUrl === null ? null : (input.imageFocus?.x ?? null),
    image_focus_y: input.imageUrl === null ? null : (input.imageFocus?.y ?? null),
    video_url: input.videoUrl === null ? null : normalizeVideoEmbedUrl(input.videoUrl),
    external_url: input.externalUrl,
    // The old single-file columns follow `files` in the database (RAPP-1076).
    files: input.files,
    notify_players: input.notifyPlayers,
    content_type: input.contentType,
    story_status: input.storyStatus,
    ...(includeAuthorId ? { author_id: input.authorId } : {}),
    reviewer_note: input.reviewerNote,
    is_published: input.isPublished,
    published_at: input.publishedAt,
    expires_at: input.expiresAt,
  };
}

export async function createKnowledgeArticle(
  client: Client,
  rawInput: KnowledgeArticleInput,
): Promise<KnowledgeArticleListRow> {
  const input = knowledgeArticleInputSchema.parse(rawInput);
  const { data, error } = await client
    .from('knowledge_articles')
    .insert(toDatabaseValues(input))
    .select(KNOWLEDGE_COLUMNS)
    .single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as unknown as KnowledgeArticleListRow;
}

export async function updateKnowledgeArticle(
  client: Client,
  articleId: string,
  rawInput: KnowledgeArticleInput,
): Promise<KnowledgeArticleListRow> {
  const input = knowledgeArticleInputSchema.parse(rawInput);
  const { data, error } = await client
    .from('knowledge_articles')
    .update(toDatabaseValues(input, false))
    .eq('id', articleId)
    .select(KNOWLEDGE_COLUMNS)
    .single();
  if (error) throw new AppError('DB-1', { message: error.message });
  return data as unknown as KnowledgeArticleListRow;
}

export async function transitionParticipantStory(
  client: Client,
  articleId: string,
  from: StoryStatus,
  to: StoryStatus,
  reviewerNote: string | null,
): Promise<void> {
  if (!canTransitionStoryStatus(from, to)) throw new AppError('VALIDATION-1');
  const { data, error } = await client
    .from('knowledge_articles')
    .update({ story_status: to, reviewer_note: reviewerNote })
    .eq('id', articleId)
    .eq('story_status', from)
    .select('id');
  if (error || data?.length !== 1) {
    throw new AppError('DB-1', { message: error?.message ?? 'Story state changed concurrently' });
  }
}

/**
 * A translation of one text into several languages: the reviewed text per
 * target language. The web admin and the phone each pass their own Worker call.
 */
export type TranslateKnowledgeText = (
  text: string,
  from: LanguageCode,
  to: readonly LanguageCode[],
) => Promise<Partial<Record<LanguageCode, string>>>;

/**
 * Machine translations of a body, block by block, keeping its structure: the
 * source blocks stay as they are, and every other language gets the same
 * blocks with translated text. A step keeps its image.
 */
export async function translateKnowledgeBody(
  sourceBlocks: readonly KnowledgeBlock[],
  sourceLanguage: LanguageCode,
  translate: TranslateKnowledgeText,
): Promise<LocalizedKnowledgeBody> {
  const targetLanguages = languageCodeSchema.options.filter(
    (language) => language !== sourceLanguage,
  );
  const translatedBlocks = await Promise.all(
    sourceBlocks.map(async (block) => {
      if (block.type === 'paragraph') {
        return {
          type: 'paragraph',
          source: block,
          text: await translate(block.text, sourceLanguage, targetLanguages),
        } as const;
      }
      const [title, text, imageAlt] = await Promise.all([
        translate(block.title, sourceLanguage, targetLanguages),
        translate(block.text, sourceLanguage, targetLanguages),
        block.imageAlt === null ? null : translate(block.imageAlt, sourceLanguage, targetLanguages),
      ]);
      return { type: 'step', source: block, title, text, imageAlt } as const;
    }),
  );

  const body: Partial<Record<LanguageCode, KnowledgeBlock[]>> = {
    [sourceLanguage]: [...sourceBlocks],
  };
  for (const language of targetLanguages) {
    body[language] = translatedBlocks.map((translated) => {
      if (translated.type === 'paragraph') {
        return { type: 'paragraph', text: translated.text[language] ?? '' };
      }
      return {
        type: 'step',
        title: translated.title[language] ?? '',
        text: translated.text[language] ?? '',
        imageUrl: translated.source.imageUrl,
        imageAlt: translated.imageAlt?.[language] ?? null,
      };
    });
  }
  return body as LocalizedKnowledgeBody;
}

/** Puts the uploaded step images (by block position) into every language. */
export function applyStepImageUrls(
  body: LocalizedKnowledgeBody,
  imageUrls: Readonly<Record<number, string>>,
): LocalizedKnowledgeBody {
  return Object.fromEntries(
    Object.entries(body).map(([language, blocks]) => [
      language,
      blocks?.map((block, index) =>
        block.type === 'step' && imageUrls[index] !== undefined
          ? { ...block, imageUrl: imageUrls[index] }
          : block,
      ),
    ]),
  ) as LocalizedKnowledgeBody;
}

/**
 * The story state a save stores: unchanged when not publishing, published from
 * review, and a published story stays published when its text is corrected.
 * Staff resources have no story state.
 */
export function nextStoryPublicationState(
  currentStatus: StoryStatus | null,
  publishing: boolean,
): StoryStatus | null {
  if (currentStatus === null) return null;
  if (!publishing) return currentStatus;
  if (currentStatus === 'published' || currentStatus === 'in_review') return 'published';
  throw new AppError('VALIDATION-1');
}

export async function deleteKnowledgeArticle(client: Client, articleId: string): Promise<void> {
  const { error } = await client.from('knowledge_articles').delete().eq('id', articleId);
  if (error) throw new AppError('DB-1', { message: error.message });
}
