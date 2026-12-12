import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import arAuth from './locales/ar/auth.json';
import arOnboarding from './locales/ar/onboarding.json';
import caAuth from './locales/ca/auth.json';
import caOnboarding from './locales/ca/onboarding.json';
import enAuth from './locales/en/auth.json';
import enOnboarding from './locales/en/onboarding.json';
import esAuth from './locales/es/auth.json';
import esOnboarding from './locales/es/onboarding.json';
import faAuth from './locales/fa/auth.json';
import faOnboarding from './locales/fa/onboarding.json';
import frAuth from './locales/fr/auth.json';
import frOnboarding from './locales/fr/onboarding.json';

const onboarding = {
  ca: caOnboarding,
  es: esOnboarding,
  en: enOnboarding,
  fr: frOnboarding,
  ar: arOnboarding,
  fa: faOnboarding,
};
const auth = { ca: caAuth, es: esAuth, en: enAuth, fr: frAuth, ar: arAuth, fa: faAuth };

describe("the players' sign-up wording (RAPP-1063)", () => {
  test('no Catalan catalog uses the Spanish "tú"', () => {
    const directory = join(import.meta.dir, 'locales/ca');
    const found = readdirSync(directory).flatMap((file) =>
      Object.entries(
        JSON.parse(readFileSync(join(directory, file), 'utf8')) as Record<string, string>,
      )
        .filter(([, value]) => /(^|[^\p{L}])tú([^\p{L}]|$)/iu.test(value))
        .map(([key]) => `${file}:${key}`),
    );
    expect(found).toEqual([]);
  });

  test('her childcare question speaks to her, as every other step does', () => {
    expect(caOnboarding.childcareNeedOwnLabel).toBe(
      'Necessites servei de cangur durant els entrenaments?',
    );
    expect(esOnboarding.childcareNeedOwnLabel).toStartWith('¿Necesitas');
    expect(enOnboarding.childcareNeedOwnLabel).toStartWith('Do you need');
    expect(frOnboarding.childcareNeedOwnLabel).toStartWith('As-tu besoin');
    // Arabic marks her as a woman; Farsi asks her with the polite "you" of its other steps.
    expect(arOnboarding.childcareNeedOwnLabel).toContain('تحتاجين');
    expect(faOnboarding.childcareNeedOwnLabel).toContain('دارید');
    // Staff and entities keep the question about her.
    expect(caOnboarding.childcareNeedLabel).toStartWith('Necessita ');
  });

  test('the code step says nothing was sent when she already had a code', () => {
    for (const [language, catalog] of Object.entries(auth)) {
      expect(catalog.emailOtpOwnCodeBody, language).toContain('{{email}}');
      expect(catalog.emailOtpOwnCodeBody, language).not.toBe(catalog.emailOtpSentBody);
    }
    expect(caAuth.emailOtpOwnCodeBody).not.toContain('enviat');
    expect(esAuth.emailOtpOwnCodeBody).not.toContain('enviado');
    expect(enAuth.emailOtpOwnCodeBody).not.toContain('sent');
    expect(frAuth.emailOtpOwnCodeBody).not.toContain('envoyé');
    expect(arAuth.emailOtpOwnCodeBody).toContain('أدخلي');
  });

  test('each new line is a real translation in all six languages', () => {
    for (const key of ['childcareNeedOwnLabel'] as const) {
      const values = Object.values(onboarding).map((catalog) => catalog[key]);
      expect(new Set(values).size).toBe(values.length);
    }
    const codeLines = Object.values(auth).map((catalog) => catalog.emailOtpOwnCodeBody);
    expect(new Set(codeLines).size).toBe(codeLines.length);
  });
});
