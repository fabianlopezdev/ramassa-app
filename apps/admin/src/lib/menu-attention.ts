/**
 * Which menu entry carries which count (RAPP-1014), kept free of React and of
 * the Supabase client so its test runs bare. An entry is matched by its own
 * pages, so an entry that moves to another group or tab keeps its count.
 */
import type { StaffAttentionCounts, StaffAttentionKind } from '@ramassa/shared/staff-attention';

export type MenuAttentionKind = 'messages' | StaffAttentionKind;
/** Every menu count, unread chats included; 0 where she may not see it. */
export type MenuAttention = StaffAttentionCounts & { readonly messages: number };

/** The menu entry each count belongs to, by the entry's own page. */
export const ATTENTION_ENTRY_PATHS = {
  messages: '/messages',
  incidents: '/incidents',
  mentoring: '/mentoring',
  feedback: '/feedback',
  forumReports: '/forum',
  galleryReports: '/gallery',
  stories: '/content/stories',
} as const satisfies Record<MenuAttentionKind, string>;

/** The accessible name of each number, one literal key each so the i18n gate sees them. */
export const ATTENTION_LABEL_KEYS = {
  messages: 'messaging:unread',
  incidents: 'admin:menuBadge.incidents',
  mentoring: 'admin:menuBadge.mentoring',
  feedback: 'admin:menuBadge.feedback',
  forumReports: 'admin:menuBadge.forumReports',
  galleryReports: 'admin:menuBadge.galleryReports',
  stories: 'admin:menuBadge.stories',
} as const satisfies Record<MenuAttentionKind, string>;

/** The accessible name of a folded row's sum. */
export const ATTENTION_FOLD_LABEL_KEY = 'admin:menuBadge.waiting';

type Entry = { readonly to: string; readonly paths?: readonly string[] };

const ATTENTION_KINDS = Object.keys(ATTENTION_ENTRY_PATHS) as MenuAttentionKind[];

/**
 * The count an entry shows, or null for an entry that never shows one. An
 * entry that opens only on its form view (the design role's Incidents) has
 * no list page among its pages, so it carries no count.
 */
export function attentionKindOf(entry: Entry): MenuAttentionKind | null {
  const pages = entry.paths ?? [entry.to];
  return ATTENTION_KINDS.find((kind) => pages.includes(ATTENTION_ENTRY_PATHS[kind])) ?? null;
}

export function entryCount(entry: Entry, attention: MenuAttention): number {
  const kind = attentionKindOf(entry);
  return kind === null ? 0 : attention[kind];
}

/**
 * A fold's number: the sum of its entries, or null when none of them ever
 * counts (the fold then keeps no room for a number).
 */
export function foldCount(entries: readonly Entry[], attention: MenuAttention): number | null {
  const counted = entries.filter((entry) => attentionKindOf(entry) !== null);
  return counted.length === 0
    ? null
    : counted.reduce((sum, entry) => sum + entryCount(entry, attention), 0);
}
