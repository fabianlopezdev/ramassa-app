/**
 * Security headers for every dashboard response (RAPP-1054). Staff screens show
 * document numbers and health data, so an injection or framing hole needs a
 * second barrier in the browser.
 *
 * Two places send responses and both carry this set. The Worker script answers
 * pages and server functions through `src/server.ts`. Workers Static Assets
 * answers the built JS, CSS and images without running the script, and applies
 * only `public/_headers` to those (Cloudflare docs, "Static Assets > Headers").
 * A test keeps the two lists identical.
 */

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  // Two forms of the same rule: older browsers read the first, current ones the CSP directive.
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  // Features the dashboard never uses. Fullscreen, autoplay and encrypted media
  // keep their defaults because knowledge-base video embeds rely on them.
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), display-capture=(), browsing-topics=()',
};

export interface ContentSecurityPolicyOrigins {
  readonly supabaseUrl?: string;
  readonly mediaWorkerUrl?: string;
  readonly translationWorkerUrl?: string;
  readonly sentryDsn?: string;
}

/** The origin of a configured address, or nothing when it is missing or malformed. */
function originOf(address: string | undefined): string | undefined {
  if (address === undefined || address.trim() === '') return undefined;
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
}

/** The same origin on the WebSocket scheme, for Supabase Realtime. */
function webSocketOriginOf(origin: string): string {
  return origin.replace(/^http/, 'ws');
}

/**
 * The policy is sent as `Content-Security-Policy-Report-Only`: browsers log
 * what it would block and block nothing. Enforcing it needs a signed-in check
 * on a deployed build first (see RAPP-1054). Inline scripts and styles stay
 * allowed because TanStack Start streams its hydration data as inline scripts.
 */
export function buildContentSecurityPolicy(origins: ContentSecurityPolicyOrigins): string {
  const supabaseOrigin = originOf(origins.supabaseUrl);
  const mediaOrigin = originOf(origins.mediaWorkerUrl);
  const translationOrigin = originOf(origins.translationWorkerUrl);
  const sentryOrigin = originOf(origins.sentryDsn);

  const connectSources = [
    "'self'",
    supabaseOrigin,
    supabaseOrigin === undefined ? undefined : webSocketOriginOf(supabaseOrigin),
    mediaOrigin,
    translationOrigin,
    sentryOrigin,
  ].filter((source): source is string => source !== undefined);
  const imageSources = ["'self'", 'data:', 'blob:', mediaOrigin, supabaseOrigin].filter(
    (source): source is string => source !== undefined,
  );
  const mediaSources = ["'self'", 'blob:', mediaOrigin].filter(
    (source): source is string => source !== undefined,
  );

  const directives: ReadonlyArray<readonly [string, readonly string[]]> = [
    ['default-src', ["'self'"]],
    ['script-src', ["'self'", "'unsafe-inline'"]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    ['img-src', imageSources],
    ['media-src', mediaSources],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', connectSources],
    // Knowledge-base articles embed videos from external players.
    ['frame-src', ['https:']],
    ['worker-src', ["'self'", 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'none'"]],
  ];
  return directives.map(([name, sources]) => `${name} ${sources.join(' ')}`).join('; ');
}

/**
 * Returns the response with the security headers set. A response whose headers
 * are immutable (one passed through from `fetch`) is copied first.
 */
export function withSecurityHeaders(response: Response, contentSecurityPolicy: string): Response {
  const headersToSet: Record<string, string> = {
    ...SECURITY_HEADERS,
    'Content-Security-Policy-Report-Only': contentSecurityPolicy,
  };
  try {
    for (const [name, value] of Object.entries(headersToSet)) {
      response.headers.set(name, value);
    }
    return response;
  } catch {
    const copy = new Response(response.body, response);
    for (const [name, value] of Object.entries(headersToSet)) {
      copy.headers.set(name, value);
    }
    return copy;
  }
}
