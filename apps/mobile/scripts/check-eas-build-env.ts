/**
 * EAS Build's `eas-build-pre-install` hook (RAPP-616): a native production
 * build never carries the staging test sign-in flag, and never builds the
 * staging app variant (RAPP-620, `APP_VARIANT` read by app.config.ts).
 *
 * `bun run deploy:check-env` guards the web deploys only. A phone build reads
 * `EXPO_PUBLIC_TEST_SIGN_IN` from its EAS profile or environment and inlines
 * it, so the check runs on the build server too, before anything is installed.
 * A hook that exits non-zero stops the build.
 *
 * Sources: https://docs.expo.dev/build-reference/npm-hooks/ (the hook names,
 * set in package.json `scripts`) and
 * https://docs.expo.dev/eas/environment-variables/usage/ (`EAS_BUILD_PROFILE`,
 * "the build profile name from eas.json", set on every build job).
 *
 * No imports: it runs before the dependencies are installed.
 */

/** The build's environment: the profile, the flag, the variant and the service addresses are read. */
export type EasBuildEnv = Readonly<Record<string, string | undefined>>;

/**
 * The addresses a production build bakes in (RAPP-1052). Without the first two
 * the app stops at its first screen (`parseClientEnv`); without the media
 * address every photo and upload fails.
 */
export const PRODUCTION_REQUIRED_URLS = [
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_MEDIA_WORKER_URL',
] as const;

/**
 * The build profiles that make the real app on production services (RAPP-1052):
 * the store build for Google Play and the install link build outside it. Any
 * other profile whose name starts with "production" is treated the same way,
 * so a new production profile is checked before anyone remembers to list it.
 */
export const PRODUCTION_BUILD_PROFILES = ['production', 'production-link'] as const;

export function isProductionBuildProfile(profile: string): boolean {
  return (
    (PRODUCTION_BUILD_PROFILES as readonly string[]).includes(profile) ||
    profile.startsWith('production')
  );
}

/** Read by app.config.ts: "off" or unset, or "production" to turn updates on. */
const UPDATES_CHANNEL_NAME = 'RAMASSA_UPDATES_CHANNEL';
const PRODUCTION_UPDATES_CHANNEL_VALUES = ['', 'off', 'production'];

/**
 * Hosts that hold made-up data only: the staging Supabase project and the
 * Fabulous Apps workers.dev subdomain (both named in workers/media/wrangler.jsonc).
 * Real players never point at them.
 */
const NON_PRODUCTION_HOST_PARTS = ['lzxqzpwetvvmybzbigly', 'fabian-c63', 'localhost', '127.0.0.1'];

function checkProductionUrl(env: EasBuildEnv, name: string, profile: string): void {
  const value = env[name]?.trim() ?? '';
  if (value === '') {
    throw new Error(`${name} must be set in the EAS production environment (profile "${profile}")`);
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} is not a valid address (profile "${profile}")`);
  }
  if (url.protocol !== 'https:') {
    throw new Error(`${name} must use https for a production build (profile "${profile}")`);
  }
  if (isNonProductionHost(url.hostname)) {
    throw new Error(
      `${name} points at a staging or local service, never at production (profile "${profile}")`,
    );
  }
}

function isNonProductionHost(hostname: string): boolean {
  return NON_PRODUCTION_HOST_PARTS.some((part) => hostname.includes(part));
}

/**
 * The staging variant ("Ramassà Staging") only ever talks to staging or a local
 * machine, and never takes the real app's update channel. A profile that mixes
 * it with production values is refused, whatever its name.
 */
function checkStagingVariant(env: EasBuildEnv, profile: string): void {
  if ((env[UPDATES_CHANNEL_NAME]?.trim() ?? '') !== '') {
    throw new Error(
      `${UPDATES_CHANNEL_NAME} belongs to the real app and never to the staging variant (profile "${profile}")`,
    );
  }
  for (const name of PRODUCTION_REQUIRED_URLS) {
    const value = env[name]?.trim() ?? '';
    if (value === '') continue;
    let hostname: string;
    try {
      hostname = new URL(value).hostname;
    } catch {
      throw new Error(`${name} is not a valid address (profile "${profile}")`);
    }
    if (!isNonProductionHost(hostname)) {
      throw new Error(
        `${name} must point at staging or a local machine for the staging variant, never at production (profile "${profile}")`,
      );
    }
  }
}

/**
 * Throws when a production profile carries the flag with any value but off,
 * any app variant, an unknown update channel, or misses or misdirects a
 * production address. Every other profile (development, preview, staging) may
 * carry the flag and the variant, but a staging variant build never carries
 * production addresses or the real app's update channel.
 */
export function checkEasBuildEnv(env: EasBuildEnv): void {
  const profile = env['EAS_BUILD_PROFILE']?.trim() ?? '';
  if (!isProductionBuildProfile(profile)) {
    if ((env['APP_VARIANT']?.trim() ?? '') !== '') checkStagingVariant(env, profile);
    return;
  }
  const flag = env['EXPO_PUBLIC_TEST_SIGN_IN']?.trim() ?? '';
  if (flag !== '' && flag !== 'false') {
    throw new Error(
      `EXPO_PUBLIC_TEST_SIGN_IN must never be set for a production build (profile "${profile}")`,
    );
  }
  const variant = env['APP_VARIANT']?.trim() ?? '';
  if (variant !== '') {
    throw new Error(
      `APP_VARIANT must never be set for a production build (profile "${profile}", variant "${variant}")`,
    );
  }
  const updatesChannel = env[UPDATES_CHANNEL_NAME]?.trim() ?? '';
  if (!PRODUCTION_UPDATES_CHANNEL_VALUES.includes(updatesChannel)) {
    throw new Error(
      `${UPDATES_CHANNEL_NAME} must be "off" or "production" for a production build (profile "${profile}", value "${updatesChannel}")`,
    );
  }
  for (const name of PRODUCTION_REQUIRED_URLS) checkProductionUrl(env, name, profile);
  if ((env['EXPO_PUBLIC_SUPABASE_ANON_KEY']?.trim() ?? '') === '') {
    throw new Error(
      `EXPO_PUBLIC_SUPABASE_ANON_KEY must be set in the EAS production environment (profile "${profile}")`,
    );
  }
}

if (import.meta.main) {
  try {
    checkEasBuildEnv(process.env);
    console.log('EAS build environment is valid.');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Invalid EAS build environment');
    process.exit(1);
  }
}
