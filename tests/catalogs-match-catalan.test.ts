/**
 * Every language says what the Catalan says (RAPP-1044). These checks run on
 * the real catalogs, so a player-side text that exists in Catalan cannot ship
 * missing, empty or still in Catalan in another player language.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { flatten, PLAYER_LANGUAGES, STAFF_ONLY_NAMESPACES } from '../scripts/verify-i18n-keys';

const localesRoot = resolve(import.meta.dir, '../packages/shared/i18n/locales');

// Exists in Catalan only, on purpose: it proves the fallback to Catalan.
const catalanOnlyKeys = new Set(['common:fallbackSentinel']);

// Texts that are the same in Catalan and in Arabic or Farsi on purpose:
// names, document codes, a sample phone number and a placeholder-only line.
const sameInEveryScript = new Set([
  'common:appName',
  'common:languageName.ca',
  'common:languageName.es',
  'common:languageName.en',
  'common:languageName.fr',
  'common:languageName.ar',
  'common:languageName.fa',
  'onboarding:phonePlaceholder',
  'onboarding:documentTypeNie',
  'player-services:option.nie',
  'player-services:option.tie',
  'messaging:messageFrom',
]);

const readCatalog = (language: string, file: string): Map<string, string> => {
  try {
    return flatten(
      JSON.parse(readFileSync(resolve(localesRoot, language, `${file}.json`), 'utf8')),
    );
  } catch {
    return new Map();
  }
};

const playerFiles = readdirSync(resolve(localesRoot, 'ca'))
  .map((name) => name.replace(/\.json$/, ''))
  // Staff-only namespaces carry their file name (`entity-services`), so the set matches files.
  .filter((file) => !STAFF_ONLY_NAMESPACES.has(file));

describe('player-side catalogs', () => {
  test('every Catalan text exists, not empty, in every player language', () => {
    const gaps: string[] = [];
    for (const file of playerFiles) {
      const catalan = readCatalog('ca', file);
      for (const language of PLAYER_LANGUAGES.filter((code) => code !== 'ca')) {
        const catalog = readCatalog(language, file);
        for (const key of catalan.keys()) {
          if (catalanOnlyKeys.has(`${file}:${key}`)) continue;
          if ((catalog.get(key) ?? '').trim().length === 0) gaps.push(`${language}/${file}:${key}`);
        }
      }
    }
    expect(gaps).toEqual([]);
  });

  test('Arabic and Farsi never show a Catalan text unchanged', () => {
    const copies: string[] = [];
    for (const file of playerFiles) {
      const catalan = readCatalog('ca', file);
      for (const language of ['ar', 'fa']) {
        for (const [key, text] of readCatalog(language, file)) {
          if (sameInEveryScript.has(`${file}:${key}`)) continue;
          if (catalan.get(key) === text) copies.push(`${language}/${file}:${key}`);
        }
      }
    }
    expect(copies).toEqual([]);
  });
});

describe('the Suggeriments section in English', () => {
  test('says suggestions in every English text, app and dashboard', () => {
    const feedbackTexts: string[] = [];
    for (const name of readdirSync(resolve(localesRoot, 'en'))) {
      const file = name.replace(/\.json$/, '');
      for (const [key, text] of readCatalog('en', file)) {
        if (/feedback/i.test(text)) feedbackTexts.push(`en/${file}:${key}`);
      }
    }
    expect(feedbackTexts).toEqual([]);
  });
});
