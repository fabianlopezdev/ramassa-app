/**
 * The real run (RAPP-1068): the plan's invitations, one row at a time, each in
 * its own database transaction (one `create_participant_invite` call creates
 * her account, her profile, her answers and the audit line, or nothing).
 *
 * - An address that already belongs to an account is skipped and counted:
 *   that is the database's own refusal, expected on a second run.
 * - The hourly ceiling of invitations per team member stops the run cleanly:
 *   run it again after the hour and the rows already invited are skipped.
 * - Any other error stops the run at that row; nothing after it is tried.
 */

import type { InvitePayload, PlannedInvite } from './plan';

export type CreateOutcome =
  | { readonly kind: 'created' }
  | { readonly kind: 'already-account' }
  | { readonly kind: 'rate-limited' }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string };

export interface InviteWriter {
  createInvite(payload: InvitePayload): Promise<CreateOutcome>;
}

export interface LoadResult {
  readonly created: readonly number[];
  readonly alreadyAccount: readonly number[];
  /** The row the run stopped at, and why; null when every row was tried. */
  readonly stopped: {
    readonly rowNumber: number;
    readonly reason: 'rate-limited' | 'failed';
    readonly code?: string;
    readonly message?: string;
  } | null;
  /** Rows of the plan not tried because the run stopped. */
  readonly notTried: readonly number[];
}

/** A database error as an outcome: the refusals the loader expects, or a failure. */
export function outcomeOfError(error: {
  readonly code?: string;
  readonly message?: string;
}): CreateOutcome {
  const code = error.code ?? '';
  const message = error.message ?? '';
  // 23505: the RPC refuses an address that already has a profile (`INVITE_ALREADY_HAS_ACCOUNT`).
  if (code === '23505') return { kind: 'already-account' };
  if (message.startsWith('rate limit reached')) return { kind: 'rate-limited' };
  return { kind: 'failed', code, message };
}

export async function loadInvites(
  invites: readonly PlannedInvite[],
  writer: InviteWriter,
  onProgress: (rowNumber: number, outcome: CreateOutcome['kind']) => void = () => {},
): Promise<LoadResult> {
  const created: number[] = [];
  const alreadyAccount: number[] = [];
  for (const [index, invite] of invites.entries()) {
    let outcome: CreateOutcome;
    try {
      outcome = await writer.createInvite(invite.payload);
    } catch (thrown) {
      // A network failure is unexpected too: the row may or may not exist, so stop.
      outcome = {
        kind: 'failed',
        code: 'network',
        message: thrown instanceof Error ? thrown.message : 'unknown',
      };
    }
    onProgress(invite.rowNumber, outcome.kind);
    if (outcome.kind === 'created') created.push(invite.rowNumber);
    else if (outcome.kind === 'already-account') alreadyAccount.push(invite.rowNumber);
    else {
      return {
        created,
        alreadyAccount,
        stopped:
          outcome.kind === 'rate-limited'
            ? { rowNumber: invite.rowNumber, reason: 'rate-limited' }
            : {
                rowNumber: invite.rowNumber,
                reason: 'failed',
                code: outcome.code,
                message: outcome.message,
              },
        notTried: invites.slice(index).map((each) => each.rowNumber),
      };
    }
  }
  return { created, alreadyAccount, stopped: null, notTried: [] };
}
