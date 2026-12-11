/**
 * The shared join link page (RAPP-1056): the pure pieces, kept apart from the
 * route so they can be tested without a browser.
 *
 * The link is `/join#<token>`. The token sits in the fragment, which a browser
 * never sends to a server: it is in no request line, access log, Worker log or
 * referrer. The page reads it in the browser and sends it in a request body.
 */

import {
  getLanguageDirection,
  resolveInitialLanguage,
  type LayoutDirection,
  type SupportedLanguage,
} from '@ramassa/shared/i18n';

/** The path the page is served at. */
const JOIN_PAGE_PATH = '/join';

/** Longer than any token the database hands out; the database cuts at the same length. */
export const JOIN_TOKEN_MAX_LENGTH = 128;

/** The token from `location.hash`, or an empty string when there is none. */
export function readJoinToken(hash: string): string {
  const fragment = hash.startsWith('#') ? hash.slice(1) : hash;
  return fragment.trim().slice(0, JOIN_TOKEN_MAX_LENGTH);
}

/**
 * The install address the page may link to: https only, so a value that went
 * wrong can never become a script or a plain-text download.
 */
export function safeInstallUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface DeviceHints {
  readonly userAgent: string;
  readonly maxTouchPoints: number;
}

/**
 * True on an iPhone, iPod or iPad. An iPad on iPadOS reports a Mac user agent,
 * so a Mac with a touch screen counts too. The app is Android only for now.
 */
export function isAppleMobileDevice({ userAgent, maxTouchPoints }: DeviceHints): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true;
  return /Macintosh/i.test(userAgent) && maxTouchPoints > 1;
}

/** The page follows the browser's languages, then Catalan. It keeps no choice of its own. */
export function joinPageLanguage(browserLanguages: readonly string[]): {
  readonly language: SupportedLanguage;
  readonly direction: LayoutDirection;
} {
  const language = resolveInitialLanguage({
    persistedLanguage: null,
    deviceLanguages: browserLanguages,
  });
  return { language, direction: getLanguageDirection(language) };
}

/**
 * Headers the join page adds on top of the dashboard set: no referrer at all,
 * no copy in any cache, and no search index.
 */
export const JOIN_PAGE_HEADERS: Readonly<Record<string, string>> = {
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

/** True for the join page and anything below it. */
export function isJoinPagePath(pathname: string): boolean {
  return pathname === JOIN_PAGE_PATH || pathname.startsWith(`${JOIN_PAGE_PATH}/`);
}

/** Removes the fragment of a join page address, for anything that records URLs. */
export function withoutJoinToken(address: string): string {
  try {
    const parsed = new URL(address, 'https://placeholder.invalid');
    if (!isJoinPagePath(parsed.pathname) || parsed.hash === '') return address;
    const hashIndex = address.indexOf('#');
    return hashIndex === -1 ? address : address.slice(0, hashIndex);
  } catch {
    return address;
  }
}
