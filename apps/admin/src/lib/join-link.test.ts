import { describe, expect, test } from 'bun:test';
import { createI18n, createInMemoryLanguageStorage } from '@ramassa/shared/i18n';
import {
  isAppleMobileDevice,
  isJoinPagePath,
  JOIN_PAGE_HEADERS,
  JOIN_TOKEN_MAX_LENGTH,
  joinPageLanguage,
  readJoinToken,
  safeInstallUrl,
  withoutJoinToken,
} from './join-link';

const PLAYER_LANGUAGES = ['ca', 'es', 'en', 'fr', 'ar', 'fa'] as const;
const JOIN_KEYS = [
  'joinTitle',
  'joinAction',
  'joinDone',
  'joinDownload',
  'joinIphoneLater',
  'emailLabel',
  'emailPlaceholder',
  'emailInvalid',
] as const;

describe('the token', () => {
  test('comes from the fragment', () => {
    expect(readJoinToken('#abc-DEF_123')).toBe('abc-DEF_123');
    expect(readJoinToken('abc')).toBe('abc');
    expect(readJoinToken('')).toBe('');
    expect(readJoinToken('#')).toBe('');
  });

  test('is cut at the length the database reads', () => {
    expect(readJoinToken(`#${'x'.repeat(500)}`)).toHaveLength(JOIN_TOKEN_MAX_LENGTH);
  });

  test('is cut from addresses recorded for error reports', () => {
    expect(withoutJoinToken('https://admin.example.com/join#secret')).toBe(
      'https://admin.example.com/join',
    );
    expect(withoutJoinToken('/join#secret')).toBe('/join');
    expect(withoutJoinToken('https://admin.example.com/participants#tab')).toBe(
      'https://admin.example.com/participants#tab',
    );
    expect(withoutJoinToken('https://admin.example.com/join')).toBe(
      'https://admin.example.com/join',
    );
  });
});

describe('the install address', () => {
  test('is accepted over https only', () => {
    expect(safeInstallUrl('https://example.com/ramassa.apk')).toBe(
      'https://example.com/ramassa.apk',
    );
    expect(safeInstallUrl('http://example.com/ramassa.apk')).toBeNull();
    expect(safeInstallUrl('javascript:alert(1)')).toBeNull();
    expect(safeInstallUrl('not a url')).toBeNull();
    expect(safeInstallUrl('')).toBeNull();
    expect(safeInstallUrl(null)).toBeNull();
    expect(safeInstallUrl(42)).toBeNull();
  });
});

describe('the device', () => {
  test('an iPhone, an iPod and an iPad are Apple devices', () => {
    for (const userAgent of [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15',
      'Mozilla/5.0 (iPod touch; CPU iPhone OS 16_0 like Mac OS X)',
      'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)',
    ]) {
      expect(isAppleMobileDevice({ userAgent, maxTouchPoints: 5 })).toBe(true);
    }
  });

  test('an iPad that reports a Mac counts by its touch screen', () => {
    const userAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15';
    expect(isAppleMobileDevice({ userAgent, maxTouchPoints: 5 })).toBe(true);
    expect(isAppleMobileDevice({ userAgent, maxTouchPoints: 0 })).toBe(false);
  });

  test('an Android phone is not', () => {
    expect(
      isAppleMobileDevice({
        userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0',
        maxTouchPoints: 5,
      }),
    ).toBe(false);
  });
});

describe('the language', () => {
  test('follows the browser, in all six languages', () => {
    expect(joinPageLanguage(['fa-IR', 'en'])).toEqual({ language: 'fa', direction: 'rtl' });
    expect(joinPageLanguage(['ar'])).toEqual({ language: 'ar', direction: 'rtl' });
    expect(joinPageLanguage(['fr-FR'])).toEqual({ language: 'fr', direction: 'ltr' });
    expect(joinPageLanguage(['es-ES'])).toEqual({ language: 'es', direction: 'ltr' });
  });

  test('is Catalan when the browser names none of them', () => {
    expect(joinPageLanguage(['de-DE'])).toEqual({ language: 'ca', direction: 'ltr' });
    expect(joinPageLanguage([])).toEqual({ language: 'ca', direction: 'ltr' });
  });

  test('every text of the page exists in every language, without falling back', () => {
    for (const language of PLAYER_LANGUAGES) {
      const i18n = createI18n({
        languageStorage: { ...createInMemoryLanguageStorage(), getLanguage: () => language },
      });
      for (const key of JOIN_KEYS) {
        expect(i18n.exists(`auth:${key}`, { lng: language, fallbackLng: false })).toBe(true);
      }
      if (language !== 'ca') {
        const catalan = createI18n({
          languageStorage: { ...createInMemoryLanguageStorage(), getLanguage: () => 'ca' },
        });
        expect(i18n.t('auth:joinDone')).not.toBe(catalan.t('auth:joinDone'));
      }
    }
  });
});

describe('the response headers', () => {
  test('apply to the join page only', () => {
    expect(isJoinPagePath('/join')).toBe(true);
    expect(isJoinPagePath('/join/')).toBe(true);
    expect(isJoinPagePath('/joined')).toBe(false);
    expect(isJoinPagePath('/login')).toBe(false);
  });

  test('send no referrer and keep no copy', () => {
    expect(JOIN_PAGE_HEADERS['Referrer-Policy']).toBe('no-referrer');
    expect(JOIN_PAGE_HEADERS['Cache-Control']).toBe('no-store');
  });
});
