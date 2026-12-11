/**
 * Custom server entry (RAPP-1054): the built-in TanStack Start handler, with
 * the dashboard security headers added to every response the Worker sends.
 * `main` in wrangler.jsonc names this file.
 */

import {
  createServerEntry,
  createStartHandler,
  defaultStreamHandler,
} from '@tanstack/react-start/server';
import { isJoinPagePath, JOIN_PAGE_HEADERS } from './lib/join-link';
import { buildContentSecurityPolicy, withSecurityHeaders } from './lib/security-headers';

// The inner entry turns a thrown error into Start's error response, so error
// pages get the headers too.
const startEntry = createServerEntry({ fetch: createStartHandler(defaultStreamHandler) });

// Literal member access so Vite replaces the values at build time.
const contentSecurityPolicy = buildContentSecurityPolicy({
  supabaseUrl: import.meta.env.EXPO_PUBLIC_SUPABASE_URL as string | undefined,
  mediaWorkerUrl: import.meta.env.EXPO_PUBLIC_MEDIA_WORKER_URL as string | undefined,
  translationWorkerUrl: import.meta.env.EXPO_PUBLIC_TRANSLATION_WORKER_URL as string | undefined,
  sentryDsn: import.meta.env.VITE_SENTRY_DSN as string | undefined,
});

export default createServerEntry({
  async fetch(request, options) {
    const response = withSecurityHeaders(
      await startEntry.fetch(request, options),
      contentSecurityPolicy,
    );
    // The public join page (RAPP-1056) sends no referrer and is never cached.
    if (isJoinPagePath(new URL(request.url).pathname)) {
      for (const [name, value] of Object.entries(JOIN_PAGE_HEADERS)) {
        response.headers.set(name, value);
      }
    }
    return response;
  },
});
