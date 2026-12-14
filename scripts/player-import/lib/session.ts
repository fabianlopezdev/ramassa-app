/**
 * The loader signs in as one team member, the way the dashboard does
 * (RAPP-1068): the code sent to her email, then the code of her authenticator.
 * Only then is the session at the second level (`aal2`) that
 * `public.has_permission` requires, so every database function checks her
 * permissions exactly as it does for her clicks in the dashboard. The loader
 * never sees a password, a service key or a database connection.
 *
 * Docs: https://supabase.com/docs/reference/javascript/auth-signinwithotp,
 * https://supabase.com/docs/reference/javascript/auth-mfa-challengeandverify.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requestEmailOtp, verifyEmailOtp } from '@ramassa/shared/auth';
import { fetchIntakeCatalog, type IntakeCatalog } from '@ramassa/shared/intake-builder';
import type { Database, Json } from '../../../packages/shared/types/database';
import { outcomeOfError, type CreateOutcome, type InviteWriter } from './load';
import { extraPermissionsOf, type CallerPermissions } from './mapping';
import type { ExistingInvites, InvitePayload } from './plan';

type Client = SupabaseClient<Database>;

/** Asks the person at the keyboard for one line (a code); never echoed back by the loader. */
export type AskLine = (question: string) => Promise<string>;

export function connect(url: string, publishableKey: string): Client {
  return createClient<Database>(url, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: true, detectSessionInUrl: false },
  });
}

/** Email code, then authenticator code. Throws with a plain reason when either is refused. */
export async function signInAsTeamMember(
  client: Client,
  email: string,
  ask: AskLine,
): Promise<void> {
  await requestEmailOtp(client, { email });
  const emailCode = (await ask('Code from the sign-in email: ')).trim();
  await verifyEmailOtp(client, { email, token: emailCode });

  const factors = await client.auth.mfa.listFactors();
  if (factors.error) throw new Error(`could not read the authenticator: ${factors.error.message}`);
  const factor = factors.data.totp.find((each) => each.status === 'verified');
  if (factor === undefined) {
    await client.auth.signOut();
    throw new Error(
      'this account has no authenticator yet: sign in to the dashboard once to set it up, then run again',
    );
  }
  const authenticatorCode = (await ask('Code from the authenticator app: ')).trim();
  const verified = await client.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: authenticatorCode,
  });
  if (verified.error)
    throw new Error(`the authenticator code was refused: ${verified.error.message}`);

  const level = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (level.error || level.data.currentLevel !== 'aal2') {
    throw new Error('the session did not reach the second factor level');
  }
}

async function hasPermission(client: Client, code: string): Promise<boolean> {
  const { data, error } = await client.rpc('has_permission', { p_code: code });
  if (error) throw new Error(`could not read the permission ${code}: ${error.message}`);
  return data === true;
}

/** What the signed-in member may do, as the database answers it for her session. */
export async function readPermissions(
  client: Client,
  catalog: IntakeCatalog,
): Promise<CallerPermissions> {
  const extraCodes = extraPermissionsOf(
    catalog.layout ?? { sections: [], fields: [], placements: [] },
  );
  const [invite, viewPersonal, viewSensitive, ...extra] = await Promise.all([
    hasPermission(client, 'participants.invite'),
    hasPermission(client, 'participants.view_personal'),
    hasPermission(client, 'participants.view_sensitive'),
    ...extraCodes.map((code) => hasPermission(client, code)),
  ]);
  return {
    invite: invite === true,
    viewPersonal: viewPersonal === true,
    viewSensitive: viewSensitive === true,
    extra: new Set(extraCodes.filter((_code, index) => extra[index] === true)),
  };
}

export function readCatalog(client: Client): Promise<IntakeCatalog> {
  return fetchIntakeCatalog(client);
}

/** The organization's invitations, by lowercased address: still open, and accepted. */
export async function readExistingInvites(client: Client): Promise<ExistingInvites> {
  const { data, error } = await client.from('invites').select('email, accepted_at');
  if (error) throw new Error(`could not read the invitations: ${error.message}`);
  const open = new Set<string>();
  const accepted = new Set<string>();
  for (const invite of data ?? []) {
    (invite.accepted_at === null ? open : accepted).add(invite.email.toLowerCase());
  }
  return { open, accepted };
}

/** Whether the organization has a current season, which a seasonal answer needs. */
export async function hasCurrentSeason(client: Client): Promise<boolean> {
  const { data, error } = await client.from('seasons').select('id').eq('is_current', true).limit(1);
  if (error) throw new Error(`could not read the seasons: ${error.message}`);
  return (data ?? []).length > 0;
}

/** Writes through `create_participant_invite`, as `inviteParticipant` in the dashboard does. */
export function inviteWriter(client: Client): InviteWriter {
  return {
    async createInvite(payload: InvitePayload): Promise<CreateOutcome> {
      const { data, error } = await client.rpc('create_participant_invite', {
        payload: payload as unknown as Json,
      });
      if (error) return outcomeOfError(error);
      if (!Array.isArray(data) || data.length === 0) {
        return {
          kind: 'failed',
          code: 'no-row',
          message: 'create_participant_invite returned no row',
        };
      }
      return { kind: 'created' };
    },
  };
}
