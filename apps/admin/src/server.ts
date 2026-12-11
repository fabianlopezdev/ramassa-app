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
    const response = await startEntry.fetch(request, options);
    return withSecurityHeaders(response, contentSecurityPolicy);
  },
});
