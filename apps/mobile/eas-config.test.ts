/**
 * The production build profile (RAPP-1052): the real Android app for Google
 * Play. Sources, read 2026-12-11: https://docs.expo.dev/eas/json/ (`buildType`,
 * `channel`, `environment`, `track`, `releaseStatus`) and
 * https://docs.expo.dev/build-reference/app-versions/ (remote version source).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';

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
