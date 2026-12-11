/**
 * The production build profiles (RAPP-1052): the real Android app for Google
 * Play, and the same app as an APK behind an install link outside Google Play. Sources, read 2026-12-11: https://docs.expo.dev/eas/json/ (`buildType`,
 * `channel`, `environment`, `track`, `releaseStatus`) and
 * https://docs.expo.dev/build-reference/app-versions/ (remote version source).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import type { ExpoConfig } from 'expo/config';
import {
  REAL_APP_UPDATES_CHANNEL,
  REAL_APP_UPDATES_CHANNEL_ENV,
  REAL_APP_UPDATES_OFF,
  resolveAppConfig,
} from './app.config';
import { isProductionBuildProfile, PRODUCTION_BUILD_PROFILES } from './scripts/check-eas-build-env';

interface BuildProfile {
  readonly distribution?: string;
  readonly environment?: string;
  readonly channel?: string;
  readonly autoIncrement?: boolean | string;
  readonly env?: Record<string, string>;
  readonly android?: { readonly buildType?: string };
}

interface EasJson {
  readonly cli: { readonly appVersionSource?: string };
  readonly build: Record<string, BuildProfile>;
  readonly submit: Record<string, { readonly android?: Record<string, string> }>;
}

const easJson = JSON.parse(readFileSync(join(import.meta.dir, 'eas.json'), 'utf8')) as EasJson;
const production = easJson.build['production'];

describe('the production profile builds the real Android app for Google Play (RAPP-1052)', () => {
  test('it exists', () => {
    expect(production).toBeDefined();
  });

  test('it reads the EAS production environment', () => {
    expect(production?.environment).toBe('production');
  });

  test('it builds an Android App Bundle for the store', () => {
    expect(production?.distribution).toBe('store');
    expect(production?.android?.buildType).toBe('app-bundle');
  });

  test('Expo servers hold the version code and raise it on every build', () => {
    expect(easJson.cli.appVersionSource).toBe('remote');
    expect(production?.autoIncrement).toBe(true);
  });

  test('it has no update channel, so no over-the-air update can reach it', () => {
    expect(production?.channel).toBeUndefined();
    expect(production?.env?.[REAL_APP_UPDATES_CHANNEL_ENV]).toBeUndefined();
    expect(resolveAppConfig(baseConfig(), production?.env ?? {}).updates).toBeUndefined();
  });

  test('it never sets the staging variant or the test sign-in flag', () => {
    expect(production?.env?.['APP_VARIANT']).toBeUndefined();
    expect(production?.env?.['EXPO_PUBLIC_TEST_SIGN_IN']).toBeUndefined();
  });

  test('a later upload goes to the internal testing track as a draft', () => {
    expect(easJson.submit['production']?.android?.['track']).toBe('internal');
    expect(easJson.submit['production']?.android?.['releaseStatus']).toBe('draft');
  });
});

const productionLink = easJson.build['production-link'];

function baseConfig(): ExpoConfig {
  const appJson = JSON.parse(readFileSync(join(import.meta.dir, 'app.json'), 'utf8')) as {
    expo: ExpoConfig;
  };
  return appJson.expo;
}

describe('the production-link profile builds the real app as an install link (RAPP-1052)', () => {
  test('it reads the EAS production environment', () => {
    expect(productionLink?.environment).toBe('production');
  });

  test('it builds an APK for internal distribution, so a plain link installs it', () => {
    expect(productionLink?.distribution).toBe('internal');
    expect(productionLink?.android?.buildType).toBe('apk');
  });

  test('it raises the same remote version code as the store build', () => {
    expect(productionLink?.autoIncrement).toBe(true);
  });

  test('it never sets the staging variant or the test sign-in flag', () => {
    expect(productionLink?.env?.['APP_VARIANT']).toBeUndefined();
    expect(productionLink?.env?.['EXPO_PUBLIC_TEST_SIGN_IN']).toBeUndefined();
  });

  test('updates are on, on the production channel, by the owner decision of 2026-12-11', () => {
    expect(productionLink?.channel).toBeUndefined();
    expect(productionLink?.env).toEqual({
      [REAL_APP_UPDATES_CHANNEL_ENV]: REAL_APP_UPDATES_CHANNEL,
    });
  });

  test('switched off for a future build, it resolves to the real app with no update address', () => {
    const resolved = resolveAppConfig(baseConfig(), {
      ...productionLink?.env,
      [REAL_APP_UPDATES_CHANNEL_ENV]: REAL_APP_UPDATES_OFF,
    });
    expect(resolved.name).toBe('Ramassà');
    expect(resolved.android?.package).toBe('com.ramassa.app');
    expect(resolved.updates).toBeUndefined();
    expect(resolved.runtimeVersion).toBeUndefined();
  });

  test('it resolves to the real app with updates on the production channel', () => {
    const resolved = resolveAppConfig(baseConfig(), productionLink?.env ?? {});
    expect(resolved.name).toBe('Ramassà');
    expect(resolved.android?.package).toBe('com.ramassa.app');
    expect(resolved.updates?.url).toBe('https://u.expo.dev/8c8deaa4-cc83-42e4-9572-6f0f0d933969');
    expect(resolved.updates?.requestHeaders).toEqual({ 'expo-channel-name': 'production' });
    expect(resolved.runtimeVersion).toEqual({ policy: 'fingerprint' });
  });

  test('it has no submit profile: nothing from it goes to Google Play', () => {
    expect(easJson.submit['production-link']).toBeUndefined();
  });
});

describe('no build profile mixes the staging variant with production (RAPP-1052)', () => {
  const profiles = Object.entries(easJson.build);

  test('every profile on the production environment is checked as a production build', () => {
    const onProduction = profiles
      .filter(([, profile]) => profile.environment === 'production')
      .map(([name]) => name);
    expect(onProduction.sort()).toEqual([...PRODUCTION_BUILD_PROFILES].sort());
    for (const name of onProduction) expect(isProductionBuildProfile(name)).toBe(true);
  });

  test('a profile named as production always reads the production environment', () => {
    for (const [name, profile] of profiles) {
      if (isProductionBuildProfile(name)) expect(profile.environment).toBe('production');
    }
  });

  test('the staging variant never reads the production environment or a production channel', () => {
    for (const [, profile] of profiles) {
      if (profile.env?.['APP_VARIANT'] === undefined) continue;
      expect(profile.environment).not.toBe('production');
      expect(profile.channel).not.toBe('production');
      expect(profile.env[REAL_APP_UPDATES_CHANNEL_ENV]).toBeUndefined();
    }
  });

  test('a production profile never takes the staging channel', () => {
    for (const [, profile] of profiles) {
      if (profile.environment === 'production') expect(profile.channel).not.toBe('staging');
    }
  });

  test('the staging variant refuses the real app update channel', () => {
    expect(() =>
      resolveAppConfig(baseConfig(), {
        APP_VARIANT: 'staging',
        [REAL_APP_UPDATES_CHANNEL_ENV]: REAL_APP_UPDATES_CHANNEL,
      }),
    ).toThrow(REAL_APP_UPDATES_CHANNEL_ENV);
  });
});
