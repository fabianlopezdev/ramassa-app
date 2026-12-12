import { describe, expect, test } from 'bun:test';

const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();
const LANGUAGES = ['ca', 'es', 'en', 'fr', 'ar', 'fa'] as const;
const catalog = async (language: (typeof LANGUAGES)[number]) =>
  (await Bun.file(
    new URL(`../../../../packages/shared/i18n/locales/${language}/messaging.json`, import.meta.url),
  ).json()) as { replyHours: string; replyHoursOutside: string };

describe('the team chat says a person of the team answers, and when (RAPP-971, RAPP-1043)', () => {
  test('her chat always shows the line, and the longer one outside the hours', async () => {
    const thread = await read('../components/messaging/message-thread.tsx');

    expect(thread).toContain(
      "notice={t(isOutsideReplyHours ? 'replyHoursOutside' : 'replyHours')}",
    );
    expect(thread).toContain('testID="message-thread-notice"');
  });

  test('the Catalan says l’equip tècnic, a person, the hours, and that she can write now', async () => {
    const ca = await catalog('ca');
    expect(ca.replyHours).toBe(
      'Escrius directament a l’equip tècnic: et respon una persona de dilluns a divendres, de 9 a 17 h.',
    );
    expect(ca.replyHoursOutside).toBe(
      `${ca.replyHours} Pots escriure ara i et respondran dins d’aquest horari.`,
    );
  });

  test('every language has both lines, and the outside line starts with the inside one', async () => {
    for (const language of LANGUAGES) {
      const { replyHours, replyHoursOutside } = await catalog(language);
      expect(replyHours.length).toBeGreaterThan(0);
      expect(replyHoursOutside.startsWith(`${replyHours} `)).toBe(true);
    }
  });
});
