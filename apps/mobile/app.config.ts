/**
 * Dynamic app config (RAPP-620). `app.json` stays the single base config;
 * Expo reads it first and passes it here as `config`
 * (https://docs.expo.dev/workflow/configuration/, "Dynamic configuration").
 *
 * Variants follow https://docs.expo.dev/tutorial/eas/multiple-app-variants/:
 * the build profile sets `APP_VARIANT` in its `env`, and this file switches the
 * identity on it.
 *
 * - `APP_VARIANT` unset: the normal app. The config is returned untouched, so
 *   production, development and preview resolve exactly as from app.json.
 * - `APP_VARIANT=staging`: "Ramassà Staging", Android `com.ramassa.app.staging`,
 *   installed next to the real app and pointed at staging by the EAS "preview"
 *   environment. It always takes over-the-air updates from the staging channel.
 * - `RAMASSA_UPDATES_CHANNEL=production` on the normal app: the same app with
 *   expo-updates on, for the install link build (RAPP-1052). Off by default.
 *
 * iOS staging waits for Fabián's choice between Ramassà's Apple enrolment and a
 * temporary Fabulous Apps identifier (RAPP-83). Until `STAGING_IOS_BUNDLE_ID`
 * is set, the staging config has no iOS bundle identifier, so EAS CLI stops an
 * iOS build before it creates credentials, and any iOS native step (prebuild,
 * run:ios, the build worker) throws the reason below.
 */
import type { ConfigContext, ExpoConfig } from 'expo/config';
import { withInfoPlist } from 'expo/config-plugins';

/** The variant's environment: `APP_VARIANT`, `STAGING_IOS_BUNDLE_ID`, `STAGING_APPLE_TEAM_ID`. */
export type AppVariantEnv = Readonly<Record<string, string | undefined>>;

export const STAGING_VARIANT = 'staging';
export const STAGING_APP_NAME = 'Ramassà Staging';
export const STAGING_ANDROID_PACKAGE = 'com.ramassa.app.staging';
/**
 * The name the iPhone staging project is generated from (RAPP-906). Plain
 * ASCII on purpose. EAS derives the Xcode target from the app name with an
 * older `@expo/config-plugins` than SDK 58: it drops an accented letter
 * ("RamassStaging"), while the prebuild on the build server keeps its base
 * letter ("RamassaStaging"), and the build stops at "Configure Xcode project".
 * The home screen keeps the accent through `CFBundleDisplayName`.
 */
export const STAGING_IOS_PROJECT_NAME = 'Ramassa Staging';

/** Created only under Ramassà's own Apple and Google accounts (RAPP-83). */
const PRODUCTION_IDENTIFIER = 'com.ramassa.app';

/** Apple allows letters, digits, hyphens and periods, in at least two segments. */
const IOS_BUNDLE_IDENTIFIER_PATTERN = /^[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

export const IOS_STAGING_BLOCKED_MESSAGE =
  'iOS staging builds are blocked (RAPP-620): STAGING_IOS_BUNDLE_ID is not set. ' +
  "Fabián first chooses between Ramassà's Apple enrolment and a temporary Fabulous Apps " +
  'identifier. Then set STAGING_IOS_BUNDLE_ID (and STAGING_APPLE_TEAM_ID if the team ' +
  'changes) in the staging build profile or the EAS preview environment. ' +
  'The identifier com.ramassa.app is never used for staging.';

/** The EAS Update endpoint for a project (https://docs.expo.dev/eas-update/getting-started/). */
export function easUpdateUrl(projectId: string): string {
  return `https://u.expo.dev/${projectId}`;
}

function isStagingVariant(env: AppVariantEnv): boolean {
  const variant = env['APP_VARIANT']?.trim() ?? '';
  if (variant === '') return false;
  if (variant === STAGING_VARIANT) return true;
  throw new Error(
    `Unknown APP_VARIANT "${variant}". Leave it unset for the normal app, or set it to "${STAGING_VARIANT}".`,
  );
}

function readStagingIosBundleIdentifier(env: AppVariantEnv): string | undefined {
  const identifier = env['STAGING_IOS_BUNDLE_ID']?.trim() ?? '';
  if (identifier === '') return undefined;
  if (identifier === PRODUCTION_IDENTIFIER) {
    throw new Error(
      `STAGING_IOS_BUNDLE_ID must differ from ${PRODUCTION_IDENTIFIER}, which belongs to the real app.`,
    );
  }
  if (!IOS_BUNDLE_IDENTIFIER_PATTERN.test(identifier)) {
    throw new Error(
      `STAGING_IOS_BUNDLE_ID "${identifier}" is not a valid bundle identifier (letters, digits, hyphens, periods).`,
    );
  }
  return identifier;
}

function readEasProjectId(config: ExpoConfig): string {
  const projectId: unknown = config.extra?.['eas']?.projectId;
  if (typeof projectId !== 'string' || projectId === '') {
    throw new Error('EAS Update needs extra.eas.projectId in app.json.');
  }
  return projectId;
}

/** Any iOS native step on a staging config without an iOS identifier stops here. */
function withIosStagingBlocked(config: ExpoConfig): ExpoConfig {
  return withInfoPlist(config, () => {
    throw new Error(IOS_STAGING_BLOCKED_MESSAGE);
  });
}

/**
 * Over-the-air updates for the real app (RAPP-1052). The install link build
 * (`production-link` in eas.json) sets this variable in its `env`. "off" or
 * unset keeps the real app exactly as app.json describes it, with expo-updates
 * off. "production" turns expo-updates on and points the build at the
 * `production` channel. Only these two values are accepted.
 */
export const REAL_APP_UPDATES_CHANNEL_ENV = 'RAMASSA_UPDATES_CHANNEL';
export const REAL_APP_UPDATES_OFF = 'off';
export const REAL_APP_UPDATES_CHANNEL = 'production';

function readRealAppUpdatesChannel(env: AppVariantEnv): string | undefined {
  const value = env[REAL_APP_UPDATES_CHANNEL_ENV]?.trim() ?? '';
  if (value === '' || value === REAL_APP_UPDATES_OFF) return undefined;
  if (value === REAL_APP_UPDATES_CHANNEL) return value;
  throw new Error(
    `${REAL_APP_UPDATES_CHANNEL_ENV} "${value}" is not accepted. Use "${REAL_APP_UPDATES_OFF}" or "${REAL_APP_UPDATES_CHANNEL}".`,
  );
}

/**
 * The real app with updates on. The channel goes in as the request header
 * (https://docs.expo.dev/eas-update/getting-started/, "Configure update
 * channels in app.json"), so one value in the build profile switches it.
 */
function withRealAppUpdates(config: ExpoConfig, channel: string): ExpoConfig {
  return {
    ...config,
    updates: {
      ...config.updates,
      url: easUpdateUrl(readEasProjectId(config)),
      requestHeaders: { ...config.updates?.requestHeaders, 'expo-channel-name': channel },
    },
    runtimeVersion: { policy: 'fingerprint' },
  };
}

export function resolveAppConfig(config: ExpoConfig, env: AppVariantEnv): ExpoConfig {
  const realAppUpdatesChannel = readRealAppUpdatesChannel(env);
  if (!isStagingVariant(env)) {
    return realAppUpdatesChannel === undefined
      ? config
      : withRealAppUpdates(config, realAppUpdatesChannel);
  }
  if (realAppUpdatesChannel !== undefined) {
    throw new Error(
      `${REAL_APP_UPDATES_CHANNEL_ENV} belongs to the real app. The staging variant takes its updates from the staging channel only.`,
    );
  }

  const iosBundleIdentifier = readStagingIosBundleIdentifier(env);
  // google-services.json lists both Android packages, the real one and the
  // staging one (RAPP-978). The Google Services Gradle plugin picks the client
  // that matches the package and throws when none does
  // (https://firebase.google.com/docs/android/google-services-plugin-and-file),
  // so the staging package must stay in that file for staging to build and to
  // register for notifications.
  const android = { ...config.android, package: STAGING_ANDROID_PACKAGE };
  const ios = { ...config.ios };
  delete ios.bundleIdentifier;
  if (iosBundleIdentifier !== undefined) {
    ios.bundleIdentifier = iosBundleIdentifier;
    ios.appleTeamId = env['STAGING_APPLE_TEAM_ID']?.trim() || config.ios?.appleTeamId;
    ios.infoPlist = { ...ios.infoPlist, CFBundleDisplayName: STAGING_APP_NAME };
  }

  const staging: ExpoConfig = {
    ...config,
    // The identifier is set by the `staging-ios` build profile only, so the
    // Android staging app keeps its name with the accent.
    name: iosBundleIdentifier === undefined ? STAGING_APP_NAME : STAGING_IOS_PROJECT_NAME,
    android,
    ios,
    // https://docs.expo.dev/versions/latest/sdk/updates/ (Configuration):
    // `updates.url` turns expo-updates on for this variant only.
    updates: { ...config.updates, url: easUpdateUrl(readEasProjectId(config)) },
    // https://docs.expo.dev/eas-update/runtime-versions/: the fingerprint
    // changes whenever native code changes, so an update never reaches a build
    // it cannot run on.
    runtimeVersion: { policy: 'fingerprint' },
  };
  return iosBundleIdentifier === undefined ? withIosStagingBlocked(staging) : staging;
}

export default ({ config }: ConfigContext): ExpoConfig =>
  resolveAppConfig(config as ExpoConfig, process.env);
