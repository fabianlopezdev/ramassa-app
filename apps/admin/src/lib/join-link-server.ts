/**
 * Server functions of the join page (RAPP-1056). They run in the dashboard
 * Worker and call the database as the anonymous role, with a client that has
 * no session: a team member who happens to be signed in on the same phone
 * joins nobody with her own rights.
 *
 * Every answer is the same whatever happened, so the page can never tell
 * whether an address already has an account. Failures are swallowed without a
 * log line, because the only inputs are a secret token and a person's address.
 */

import { createServerFn } from '@tanstack/react-start';
import { getRequestHeader } from '@tanstack/react-start/server';
import { z } from 'zod';
import { parseAcceptLanguageHeader } from '@ramassa/shared/i18n';
import { createSupabaseClient, type SupabaseSessionStorage } from '@ramassa/shared/supabase';
import { JOIN_TOKEN_MAX_LENGTH, joinPageLanguage, safeInstallUrl } from './join-link';
import { adminClientEnv } from './supabase';

/** Session storage that keeps nothing, so each call is anonymous. */
const noSessionStorage: SupabaseSessionStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function anonymousClient() {
  return createSupabaseClient({
    supabaseUrl: adminClientEnv.EXPO_PUBLIC_SUPABASE_URL,
    supabaseAnonKey: adminClientEnv.EXPO_PUBLIC_SUPABASE_ANON_KEY,
    storage: noSessionStorage,
  });
}

const joinTokenSchema = z.string().max(JOIN_TOKEN_MAX_LENGTH);

const joinRequestSchema = z.object({
  token: joinTokenSchema,
  // Checked again by the database, the way staff invitations check it.
  email: z.string().max(254),
});

/** The one answer the page gets for every join request. */
const JOIN_ANSWER = { received: true } as const;

export const sendJoinRequest = createServerFn({ method: 'POST' })
  .validator(joinRequestSchema)
  .handler(async ({ data }) => {
    try {
      await anonymousClient().rpc('join_with_link', { p_token: data.token, p_email: data.email });
    } catch {
      // The same answer below, whatever failed.
    }
    return JOIN_ANSWER;
  });

export const getJoinInstallUrl = createServerFn({ method: 'POST' })
  .validator(z.object({ token: joinTokenSchema }))
  .handler(async ({ data }) => {
    try {
      const { data: installUrl } = await anonymousClient().rpc('join_link_install_url', {
        p_token: data.token,
      });
      return { installUrl: safeInstallUrl(installUrl) };
    } catch {
      return { installUrl: null };
    }
  });

/** The browser's language for the server render; the page keeps no choice. */
export const getJoinPageLanguage = createServerFn({ method: 'GET' }).handler(
  () => joinPageLanguage(parseAcceptLanguageHeader(getRequestHeader('accept-language'))).language,
);
