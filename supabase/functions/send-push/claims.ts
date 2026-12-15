import {
  buildExpoMessage,
  type ExpoPushMessage,
  type LocalizedPushText,
  type PushContent,
  type PushContentType,
} from '../_shared/push.ts';

/** One row of `claim_push_deliveries`, as the function sends it. */
export interface PushDeliveryClaim {
  readonly delivery_id: string;
  readonly publication_id: string;
  readonly push_token_id: string;
  readonly recipient_id: string;
  readonly token: string;
  readonly language: string;
  readonly content_type: PushContentType;
  readonly content_id: string;
  readonly title: LocalizedPushText | null;
  readonly body: LocalizedPushText | null;
  readonly expires_at: string | null;
  readonly attempt_count: number;
}

export interface DeliveryResult {
  readonly delivery_id: string;
  readonly state: 'ticketed' | 'retry' | 'failed' | 'pruned';
  readonly ticket_id?: string;
  readonly error_code?: string;
  readonly next_attempt_at?: string;
}

/**
 * The claimed rows split by whether the function can send them. A row it
 * cannot read is failed on its own (`unreadableDeliveryIds`), so one bad row
 * never stops the rest of the batch. A row without a usable delivery id cannot
 * even be recorded; it is only counted.
 */
export interface ParsedDeliveryClaims {
  readonly readable: readonly PushDeliveryClaim[];
  readonly unreadableDeliveryIds: readonly string[];
  readonly unrecordableCount: number;
}

export interface PreparedDeliveryBatch {
  readonly messages: readonly ExpoPushMessage[];
  readonly sendableClaims: readonly PushDeliveryClaim[];
  readonly invalidResults: readonly DeliveryResult[];
}

/** Types whose words come from the push catalog: the row carries no title and no body. */
const FIXED_COPY_CONTENT_TYPES: ReadonlySet<string> = new Set<PushContentType>([
  'message',
  'forum_flag',
  'referral_update',
  'mentoring_update',
  'incident_report',
]);

/** Types whose words the team wrote: a title per language, and a body per language or none. */
const LOCALIZED_CONTENT_TYPES: ReadonlySet<string> = new Set<PushContentType>([
  'announcement',
  'event',
  'custom_form',
  // A notification sent from the dashboard page "Notificacions push" (RAPP-1013).
  'targeted_notification',
  // A help item published with the choice to notify (RAPP-1077): its title, no body.
  'knowledge_article',
]);

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function objectRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function hasReadableCopy(row: Record<string, unknown>): boolean {
  if (FIXED_COPY_CONTENT_TYPES.has(row.content_type as string)) {
    return row.title === null && row.body === null;
  }
  if (LOCALIZED_CONTENT_TYPES.has(row.content_type as string)) {
    return (
      objectRecord(row.title) !== null && (row.body === null || objectRecord(row.body) !== null)
    );
  }
  return false;
}

function isReadableClaim(row: Record<string, unknown>): boolean {
  return (
    typeof row.delivery_id === 'string' &&
    typeof row.publication_id === 'string' &&
    typeof row.push_token_id === 'string' &&
    typeof row.recipient_id === 'string' &&
    typeof row.token === 'string' &&
    typeof row.language === 'string' &&
    typeof row.content_id === 'string' &&
    hasReadableCopy(row) &&
    (row.expires_at === null || typeof row.expires_at === 'string') &&
    typeof row.attempt_count === 'number'
  );
}

/**
 * Reads the rows of `claim_push_deliveries` one by one. Only an answer that is
 * not a list at all is refused as a whole (the caller turns that into PUSH-7).
 */
export function parseDeliveryClaims(value: unknown): ParsedDeliveryClaims | null {
  if (!Array.isArray(value)) return null;

  const readable: PushDeliveryClaim[] = [];
  const unreadableDeliveryIds: string[] = [];
  let unrecordableCount = 0;

  for (const item of value) {
    const row = objectRecord(item);
    if (row !== null && isReadableClaim(row)) {
      readable.push(row as unknown as PushDeliveryClaim);
    } else if (
      row !== null &&
      typeof row.delivery_id === 'string' &&
      uuidPattern.test(row.delivery_id)
    ) {
      unreadableDeliveryIds.push(row.delivery_id);
    } else {
      unrecordableCount += 1;
    }
  }

  return { readable, unreadableDeliveryIds, unrecordableCount };
}

/** The permanent failure recorded for a claimed row the function cannot read. */
export function unreadableDeliveryResults(
  deliveryIds: readonly string[],
): readonly DeliveryResult[] {
  return deliveryIds.map((deliveryId) => ({
    delivery_id: deliveryId,
    state: 'failed',
    error_code: 'PUSH-3',
  }));
}

/**
 * Builds the Expo message of each claim. A claim whose words cannot be
 * resolved fails on its own with PUSH-3; the others are sent.
 */
export function prepareDeliveryBatch(claims: readonly PushDeliveryClaim[]): PreparedDeliveryBatch {
  const messages: ExpoPushMessage[] = [];
  const sendableClaims: PushDeliveryClaim[] = [];
  const invalidResults: DeliveryResult[] = [];

  for (const claim of claims) {
    try {
      const content: PushContent = {
        contentType: claim.content_type,
        contentId: claim.content_id,
        title: claim.title,
        body: claim.body,
        expiresAt: claim.expires_at,
      };
      messages.push(buildExpoMessage(claim.token, content, claim.language));
      sendableClaims.push(claim);
    } catch {
      invalidResults.push({
        delivery_id: claim.delivery_id,
        state: 'failed',
        error_code: 'PUSH-3',
      });
    }
  }

  return { messages, sendableClaims, invalidResults };
}
