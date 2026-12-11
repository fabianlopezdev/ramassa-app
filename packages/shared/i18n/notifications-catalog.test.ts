import { expect, test } from 'bun:test';
import ar from './locales/ar/notifications.json';
import ca from './locales/ca/notifications.json';
import en from './locales/en/notifications.json';
import es from './locales/es/notifications.json';
import fa from './locales/fa/notifications.json';

const PLURAL_FORM = /_(zero|one|two|few|many|other)$/;

test('the notification workspace has the same complete catalog in all five languages', () => {
  const catalanKeys = Object.keys(ca).sort();
  const catalanCounts = (base: string) =>
    catalanKeys.includes(`${base}_one`) || catalanKeys.includes(`${base}_other`);
  for (const catalog of [es, en, ar, fa]) {
    // Arabic counts with six plural forms where Catalan has two (RAPP-901), so
    // `chosenCount_few` is a form of a key Catalan counts and no stray key.
    const keys = Object.keys(catalog).filter(
      (key) =>
        catalanKeys.includes(key) ||
        !(PLURAL_FORM.test(key) && catalanCounts(key.replace(PLURAL_FORM, ''))),
    );
    expect(keys.sort()).toEqual(catalanKeys);
    expect(Object.values(catalog).every((value) => value.trim().length > 0)).toBe(true);
  }
});
