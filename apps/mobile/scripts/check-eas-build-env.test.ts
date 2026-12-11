import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  checkEasBuildEnv,
  isProductionBuildProfile,
  PRODUCTION_BUILD_PROFILES,
} from './check-eas-build-env';

const SCRIPT = join(import.meta.dir, 'check-eas-build-env.ts');

/** Made-up production addresses: the shape the EAS production environment must have. */
const PRODUCTION_ADDRESSES = {
  EXPO_PUBLIC_SUPABASE_URL: 'https://production-project.supabase.co',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'sb_publishable_example',
  EXPO_PUBLIC_MEDIA_WORKER_URL: 'https://ramassa-media-production.ramassa.workers.dev',
} as const;

function runHook(env: Record<string, string>): number {
  const result = Bun.spawnSync(['bun', SCRIPT], {
    env: { PATH: process.env.PATH ?? '', ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return result.exitCode;
}

describe('a native production build never carries the test sign-in flag (RAPP-616)', () => {
  test('the production profile with the flag on is refused', () => {
    expect(() =>
      checkEasBuildEnv({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        EXPO_PUBLIC_TEST_SIGN_IN: 'true',
      }),
    ).toThrow('EXPO_PUBLIC_TEST_SIGN_IN');
    expect(() =>
      checkEasBuildEnv({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        EXPO_PUBLIC_TEST_SIGN_IN: ' true ',
      }),
    ).toThrow('EXPO_PUBLIC_TEST_SIGN_IN');
  });

  test('the production profile without the flag, or with it off, builds', () => {
    for (const flag of [undefined, '', 'false']) {
      expect(() =>
        checkEasBuildEnv({
          ...PRODUCTION_ADDRESSES,
          EAS_BUILD_PROFILE: 'production',
          ...(flag === undefined ? {} : { EXPO_PUBLIC_TEST_SIGN_IN: flag }),
        }),
      ).not.toThrow();
    }
  });

  test('a production profile with any other flag value is refused too', () => {
    expect(() =>
      checkEasBuildEnv({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        EXPO_PUBLIC_TEST_SIGN_IN: '1',
      }),
    ).toThrow('EXPO_PUBLIC_TEST_SIGN_IN');
  });

  test('staging and development profiles may carry the flag', () => {
    for (const profile of ['preview', 'development']) {
      expect(() =>
        checkEasBuildEnv({ EAS_BUILD_PROFILE: profile, EXPO_PUBLIC_TEST_SIGN_IN: 'true' }),
      ).not.toThrow();
    }
  });

  test('the staging profile may carry the flag (RAPP-620)', () => {
    expect(() =>
      checkEasBuildEnv({
        EAS_BUILD_PROFILE: 'staging',
        APP_VARIANT: 'staging',
        EXPO_PUBLIC_TEST_SIGN_IN: 'true',
      }),
    ).not.toThrow();
  });

  test('a production profile never builds the staging variant (RAPP-620)', () => {
    expect(() =>
      checkEasBuildEnv({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        APP_VARIANT: 'staging',
      }),
    ).toThrow('APP_VARIANT');
    expect(() =>
      checkEasBuildEnv({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        APP_VARIANT: ' ',
      }),
    ).not.toThrow();
  });

  test('the hook script exits non-zero for a production build with the flag', () => {
    expect(
      runHook({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production',
        EXPO_PUBLIC_TEST_SIGN_IN: 'true',
      }),
    ).toBe(1);
    expect(runHook({ ...PRODUCTION_ADDRESSES, EAS_BUILD_PROFILE: 'production' })).toBe(0);
    expect(runHook({ EAS_BUILD_PROFILE: 'preview', EXPO_PUBLIC_TEST_SIGN_IN: 'true' })).toBe(0);
    expect(
      runHook({
        EAS_BUILD_PROFILE: 'staging',
        APP_VARIANT: 'staging',
        EXPO_PUBLIC_TEST_SIGN_IN: 'true',
      }),
    ).toBe(0);
    expect(
      runHook({ ...PRODUCTION_ADDRESSES, EAS_BUILD_PROFILE: 'production', APP_VARIANT: 'staging' }),
    ).toBe(1);
  });

  test('a production build without its addresses is refused (RAPP-1052)', () => {
    expect(() => checkEasBuildEnv({ EAS_BUILD_PROFILE: 'production' })).toThrow(
      'EXPO_PUBLIC_SUPABASE_URL',
    );
    const withoutMedia = { ...PRODUCTION_ADDRESSES, EXPO_PUBLIC_MEDIA_WORKER_URL: '' };
    expect(() => checkEasBuildEnv({ ...withoutMedia, EAS_BUILD_PROFILE: 'production' })).toThrow(
      'EXPO_PUBLIC_MEDIA_WORKER_URL',
    );
    const withoutKey = { ...PRODUCTION_ADDRESSES, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' };
    expect(() => checkEasBuildEnv({ ...withoutKey, EAS_BUILD_PROFILE: 'production' })).toThrow(
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
    );
    expect(runHook({ EAS_BUILD_PROFILE: 'production' })).toBe(1);
  });

  test('a production build that points at staging, a local machine or plain http is refused', () => {
    const misdirected = [
      ['EXPO_PUBLIC_SUPABASE_URL', 'https://lzxqzpwetvvmybzbigly.supabase.co'],
      ['EXPO_PUBLIC_SUPABASE_URL', 'http://127.0.0.1:54321'],
      ['EXPO_PUBLIC_MEDIA_WORKER_URL', 'https://ramassa-media-staging.fabian-c63.workers.dev'],
      ['EXPO_PUBLIC_MEDIA_WORKER_URL', 'http://ramassa-media-production.ramassa.workers.dev'],
      ['EXPO_PUBLIC_MEDIA_WORKER_URL', 'not an address'],
    ] as const;
    for (const [name, value] of misdirected) {
      expect(() =>
        checkEasBuildEnv({
          ...PRODUCTION_ADDRESSES,
          EAS_BUILD_PROFILE: 'production',
          [name]: value,
        }),
      ).toThrow(name);
    }
  });

  test('other profiles need no production address', () => {
    for (const profile of ['staging', 'preview', 'development']) {
      expect(() => checkEasBuildEnv({ EAS_BUILD_PROFILE: profile })).not.toThrow();
    }
  });

  test('EAS runs the check before installing anything', () => {
    const manifest = JSON.parse(
      readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8'),
    ) as {
      scripts: Record<string, string>;
    };
    expect(manifest.scripts['eas-build-pre-install']).toBe('bun scripts/check-eas-build-env.ts');
  });
});

describe('the install link build is checked like the store build (RAPP-1052)', () => {
  test('both production profiles are listed, and any other "production" name counts too', () => {
    expect(PRODUCTION_BUILD_PROFILES).toEqual(['production', 'production-link']);
    for (const profile of ['production', 'production-link', 'production-next']) {
      expect(isProductionBuildProfile(profile)).toBe(true);
    }
    for (const profile of ['staging', 'staging-ios', 'preview', 'development', '']) {
      expect(isProductionBuildProfile(profile)).toBe(false);
    }
  });

  test('production-link builds with its production addresses, updates off or on', () => {
    for (const channel of [undefined, 'off', 'production']) {
      expect(() =>
        checkEasBuildEnv({
          ...PRODUCTION_ADDRESSES,
          EAS_BUILD_PROFILE: 'production-link',
          ...(channel === undefined ? {} : { RAMASSA_UPDATES_CHANNEL: channel }),
        }),
      ).not.toThrow();
    }
    expect(
      runHook({
        ...PRODUCTION_ADDRESSES,
        EAS_BUILD_PROFILE: 'production-link',
        RAMASSA_UPDATES_CHANNEL: 'production',
      }),
    ).toBe(0);
  });

  test('production-link is refused under the same conditions as production', () => {
    const link = { ...PRODUCTION_ADDRESSES, EAS_BUILD_PROFILE: 'production-link' };
    expect(() => checkEasBuildEnv({ ...link, EXPO_PUBLIC_TEST_SIGN_IN: 'true' })).toThrow(
      'EXPO_PUBLIC_TEST_SIGN_IN',
    );
    expect(() => checkEasBuildEnv({ ...link, APP_VARIANT: 'staging' })).toThrow('APP_VARIANT');
    expect(() => checkEasBuildEnv({ EAS_BUILD_PROFILE: 'production-link' })).toThrow(
      'EXPO_PUBLIC_SUPABASE_URL',
    );
    expect(() => checkEasBuildEnv({ ...link, EXPO_PUBLIC_SUPABASE_ANON_KEY: '' })).toThrow(
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
    );
    const misdirected = [
      ['EXPO_PUBLIC_SUPABASE_URL', 'https://lzxqzpwetvvmybzbigly.supabase.co'],
      ['EXPO_PUBLIC_SUPABASE_URL', 'http://localhost:54321'],
      ['EXPO_PUBLIC_MEDIA_WORKER_URL', 'https://ramassa-media-staging.fabian-c63.workers.dev'],
      ['EXPO_PUBLIC_MEDIA_WORKER_URL', 'http://ramassa-media-production.ramassa.workers.dev'],
    ] as const;
    for (const [name, value] of misdirected) {
      expect(() => checkEasBuildEnv({ ...link, [name]: value })).toThrow(name);
    }
    expect(runHook({ EAS_BUILD_PROFILE: 'production-link' })).toBe(1);
    expect(runHook({ ...link, APP_VARIANT: 'staging' })).toBe(1);
  });

  test('a production build with an unknown update channel is refused', () => {
    for (const channel of ['staging', 'on', 'prod']) {
      expect(() =>
        checkEasBuildEnv({
          ...PRODUCTION_ADDRESSES,
          EAS_BUILD_PROFILE: 'production-link',
          RAMASSA_UPDATES_CHANNEL: channel,
        }),
      ).toThrow('RAMASSA_UPDATES_CHANNEL');
    }
  });

  test('a staging variant build with production addresses is refused, whatever the profile name', () => {
    for (const profile of ['staging', 'preview', 'link']) {
      expect(() =>
        checkEasBuildEnv({
          ...PRODUCTION_ADDRESSES,
          EAS_BUILD_PROFILE: profile,
          APP_VARIANT: 'staging',
        }),
      ).toThrow('staging variant');
      expect(() =>
        checkEasBuildEnv({
          EAS_BUILD_PROFILE: profile,
          APP_VARIANT: 'staging',
          EXPO_PUBLIC_MEDIA_WORKER_URL: PRODUCTION_ADDRESSES.EXPO_PUBLIC_MEDIA_WORKER_URL,
        }),
      ).toThrow('EXPO_PUBLIC_MEDIA_WORKER_URL');
    }
    expect(
      runHook({ ...PRODUCTION_ADDRESSES, EAS_BUILD_PROFILE: 'staging', APP_VARIANT: 'staging' }),
    ).toBe(1);
  });

  test('a staging variant build with the real app update channel is refused', () => {
    expect(() =>
      checkEasBuildEnv({
        EAS_BUILD_PROFILE: 'staging',
        APP_VARIANT: 'staging',
        RAMASSA_UPDATES_CHANNEL: 'production',
      }),
    ).toThrow('RAMASSA_UPDATES_CHANNEL');
  });

  test('the staging variant with the staging addresses still builds', () => {
    expect(() =>
      checkEasBuildEnv({
        EAS_BUILD_PROFILE: 'staging',
        APP_VARIANT: 'staging',
        EXPO_PUBLIC_SUPABASE_URL: 'https://lzxqzpwetvvmybzbigly.supabase.co',
        EXPO_PUBLIC_MEDIA_WORKER_URL: 'https://ramassa-media-staging.fabian-c63.workers.dev',
      }),
    ).not.toThrow();
    expect(() =>
      checkEasBuildEnv({
        EAS_BUILD_PROFILE: 'development',
        APP_VARIANT: 'staging',
        EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
      }),
    ).not.toThrow();
  });
});
