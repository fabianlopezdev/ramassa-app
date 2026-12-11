import { z } from 'zod';
import { photoFocusSchema } from '../photo-focus';
import { languageCodeSchema } from './language';

export const FORUM_POST_MAX_LENGTH = 2_000;
export const FORUM_REPLY_MAX_LENGTH = 1_000;
export const FORUM_FLAG_COMMENT_MAX_LENGTH = 500;
export const FORUM_FLAG_REASONS = [
  'harassment',
  'hate',
  'violence',
  'sexual',
  'privacy',
  'spam',
  'other',
] as const;

export const forumFlagTargetTypeSchema = z.enum(['post', 'reply', 'media']);
export const forumFlagReasonSchema = z.enum(FORUM_FLAG_REASONS);

const forumText = (maximum: number) => z.string().trim().min(1).max(maximum);
const forumImageObjectKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(1_024)
  .regex(/^(?![a-z][a-z0-9+.-]*:)(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\s]+$/i);

export const forumPostInputSchema = z.object({
  categoryId: z.uuid(),
  content: forumText(FORUM_POST_MAX_LENGTH),
  imageObjectKey: forumImageObjectKeySchema.nullish().transform((value) => value ?? null),
  /** The part of the photo cards keep (RAPP-932); left out or null keeps the default crop. */
  imageFocus: photoFocusSchema.nullish().transform((value) => value ?? null),
  /**
   * The language she writes in: her app language (RAPP-1038). The text is
   * translated from it for readers of the other languages. Left out or null,
   * the database uses her preferred language.
   */
  contentLanguage: languageCodeSchema.nullish().transform((value) => value ?? null),
});
export type ForumPostInput = z.input<typeof forumPostInputSchema>;

export const forumReplyInputSchema = z.object({
  postId: z.uuid(),
  content: forumText(FORUM_REPLY_MAX_LENGTH),
  // The answer this one answers, when it is an answer to an answer (RAPP-884).
  // Left out or null, the answer is to the post.
  parentReplyId: z
    .uuid()
    .nullish()
    .transform((value) => value ?? null),
  /**
   * The language she writes in: her app language (RAPP-1038). The text is
   * translated from it for readers of the other languages. Left out or null,
   * the database uses her preferred language.
   */
  contentLanguage: languageCodeSchema.nullish().transform((value) => value ?? null),
});
export type ForumReplyInput = z.input<typeof forumReplyInputSchema>;

export const forumPostEditSchema = z.object({
  postId: z.uuid(),
  content: forumText(FORUM_POST_MAX_LENGTH),
  /**
   * The language she writes in: her app language (RAPP-1038). The text is
   * translated from it for readers of the other languages. Left out or null,
   * the database uses her preferred language.
   */
  contentLanguage: languageCodeSchema.nullish().transform((value) => value ?? null),
});
export type ForumPostEdit = z.input<typeof forumPostEditSchema>;

export const forumFlagInputSchema = z.object({
  targetType: forumFlagTargetTypeSchema,
  targetId: z.uuid(),
  reason: forumFlagReasonSchema,
  comment: z
    .string()
    .trim()
    .max(FORUM_FLAG_COMMENT_MAX_LENGTH)
    .nullish()
    .transform((value) => (value === undefined || value === '' ? null : value)),
});
export type ForumFlagInput = z.infer<typeof forumFlagInputSchema>;

export const forumModerationActionSchema = z.enum(['dismiss', 'hide', 'delete']);
export const forumModerationInputSchema = z.object({
  targetType: forumFlagTargetTypeSchema,
  targetId: z.uuid(),
  action: forumModerationActionSchema,
});
export type ForumModerationInput = z.infer<typeof forumModerationInputSchema>;
