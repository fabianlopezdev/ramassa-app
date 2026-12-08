/**
 * The staff participant detail: the pure readings the screen makes of her
 * record and her timeline (RAPP-24). Her record itself is `ParticipantRecord`
 * (`participant-detail-actions.ts`): her account and her answers by field.
 */

import { ENTITIES_ENABLED } from '../entities-rollout';
import {
  MENTORING_STATUS_KEYS,
  MENTORING_STATUSES,
  MENTORING_TOPIC_KEYS,
  MENTORING_TOPICS,
  type MentoringTopic,
} from '../mentoring';
import { EQUIPMENT_ITEMS } from '../schemas/equipment';

/**
 * Whether she joined, read the way `update_participant_profile` reads it: only
 * an invited woman is completed in parts. A joined player may never have
 * accepted the terms (records from before them), so `terms_accepted_at` cannot
 * say it (RAPP-653).
 */
export function hasJoined(participant: { readonly role: string }): boolean {
  return participant.role !== 'invited';
}

/**
 * Every source of participant activity the product will have. Named here, once,
 * so the tabs on this screen and the branches later phases add to
 * `public.participant_activity()` cannot drift into two vocabularies: a tab with
 * no matching branch is an empty section nobody can explain, and a branch with
 * no matching tab is data the screen silently drops.
 *
 * Order is the order the tabs appear in, which is roughly how often the team
 * asks: attendance first. Each kind is something a player does in the app
 * today, or material staff hand her (RAPP-998).
 */
export const PARTICIPANT_ACTIVITY_KINDS = [
  'attendance',
  'event_signup',
  'message',
  'forum_post',
  'feedback',
  'mentoring',
  'incident',
  'equipment',
  'service_interest',
  'referral_update',
] as const;

export type ParticipantActivityKind = (typeof PARTICIPANT_ACTIVITY_KINDS)[number];

/** The kinds the screens offer: referral updates wait for the entities (RAPP-997). */
export const SHOWN_PARTICIPANT_ACTIVITY_KINDS: readonly ParticipantActivityKind[] =
  PARTICIPANT_ACTIVITY_KINDS.filter((kind) => ENTITIES_ENABLED || kind !== 'referral_update');

/** The one row shape every activity source resolves to. */
export interface ParticipantActivityEntry {
  readonly id: string;
  readonly kind: ParticipantActivityKind;
  readonly occurred_at: string;
  readonly title: string;
  readonly detail: string | null;
}

/** The tab a staff member has selected: one source, or the whole timeline. */
export type ParticipantActivityFilter = ParticipantActivityKind | 'all';

/**
 * `all` is every entry rather than a seventh kind, which sounds obvious and is
 * exactly the bug that makes a timeline open empty on its default tab.
 */
export function filterParticipantActivity(
  entries: readonly ParticipantActivityEntry[],
  filter: ParticipantActivityFilter,
): readonly ParticipantActivityEntry[] {
  const shown = entries.filter((entry) => SHOWN_PARTICIPANT_ACTIVITY_KINDS.includes(entry.kind));
  return filter === 'all' ? shown : shown.filter((entry) => entry.kind === filter);
}

const ACTIVITY_DETAIL_KEYS: Partial<Record<ParticipantActivityKind, Record<string, string>>> = {
  attendance: {
    present: 'attendance:statusPresent',
    absent: 'attendance:statusAbsent',
    excused: 'attendance:statusExcused',
  },
  event_signup: {
    interested: 'participants:activity.signup.interested',
    confirmed: 'participants:activity.signup.confirmed',
    cancelled: 'participants:activity.signup.cancelled',
  },
  forum_post: {
    post: 'forum:moderationTarget.post',
    reply: 'forum:moderationTarget.reply',
  },
  mentoring: Object.fromEntries(
    MENTORING_STATUSES.map((status) => [status, `mentoring:${MENTORING_STATUS_KEYS[status]}`]),
  ),
  incident: {
    open: 'incidents:statusOpen',
    closed: 'incidents:statusClosed',
  },
  equipment: {
    given: 'participants:material.mode.given',
    lent: 'participants:material.mode.lent',
  },
};

/**
 * The translation key for an entry whose detail is a stored code (attendance
 * and sign-ups, RAPP-283; forum, mentoring, incidents and material, RAPP-998),
 * or null when the detail is already text to show as it is. An unknown code is
 * shown as it is, so it is never hidden.
 */
export function activityDetailKey(
  entry: Pick<ParticipantActivityEntry, 'kind' | 'detail'>,
): string | null {
  if (entry.detail === null) return null;
  return ACTIVITY_DETAIL_KEYS[entry.kind]?.[entry.detail] ?? null;
}

const BUILT_IN_ITEMS: ReadonlySet<string> = new Set(EQUIPMENT_ITEMS);
const MENTORING_TOPIC_SET: ReadonlySet<string> = new Set(MENTORING_TOPICS);

/**
 * The translation key for an entry whose title is a stored code (RAPP-998): a
 * mentoring topic, or a built-in item of material. Null when the title is
 * already text to show as it is, which includes the name of a custom item.
 */
export function activityTitleKey(
  entry: Pick<ParticipantActivityEntry, 'kind' | 'title'>,
): string | null {
  if (entry.kind === 'mentoring' && MENTORING_TOPIC_SET.has(entry.title)) {
    return `mentoring:${MENTORING_TOPIC_KEYS[entry.title as MentoringTopic]}`;
  }
  if (entry.kind === 'equipment' && BUILT_IN_ITEMS.has(entry.title)) {
    return `equipment:${entry.title}`;
  }
  return null;
}

/** A staff note as the thread renders it, with the author it is signed by. */
export interface ParticipantNoteRow {
  readonly id: string;
  readonly body: string;
  readonly created_at: string;
  readonly author_id: string;
  readonly author: { readonly first_name: string; readonly last_name: string } | null;
}

/**
 * The name a note is signed with, or nothing.
 *
 * An author row the caller cannot read comes back from the embed as null, and
 * the honest answer is the ABSENCE of a name: the screen then says "unknown" in
 * the reader's own language, instead of this module inventing an untranslated
 * placeholder or, worse, rendering "null null" over a colleague's signature.
 */
export function noteAuthorName(note: Pick<ParticipantNoteRow, 'author'>): string | null {
  return note.author === null ? null : `${note.author.first_name} ${note.author.last_name}`;
}

/**
 * The note columns, with the author embedded through the FK by NAME.
 *
 * The constraint name is not decoration. `participant_notes` points at
 * `profiles` twice (the subject and the author), so an unqualified embed is
 * ambiguous and PostgREST refuses it rather than guessing; naming the
 * constraint is what says "the author, not the participant".
 */
export const PARTICIPANT_NOTE_COLUMNS =
  'id, body, created_at, author_id, author:profiles!participant_notes_author_id_fkey(first_name, last_name)';
