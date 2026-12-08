import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
  ATTENTION_ENTRY_PATHS,
  ATTENTION_FOLD_LABEL_KEY,
  ATTENTION_LABEL_KEYS,
  attentionKindOf,
  entryCount,
  foldCount,
  type MenuAttention,
} from './menu-attention';
import { STAFF_NAV_ITEMS } from './nav-items';

const NOTHING: MenuAttention = {
  messages: 0,
  incidents: 0,
  mentoring: 0,
  feedback: 0,
  forumReports: 0,
  galleryReports: 0,
  stories: 0,
};

const CONTACT = [
  { to: '/incidents', paths: ['/incidents', '/forms/incidents'] },
  { to: '/messages', paths: ['/messages'] },
  { to: '/mentoring', paths: ['/mentoring', '/forms/mentoring'] },
  { to: '/feedback', paths: ['/feedback', '/forms/feedback'] },
];

describe('attentionKindOf', () => {
  test('an entry counts by its list page, whichever view it opens', () => {
    expect(attentionKindOf({ to: '/incidents', paths: ['/incidents', '/forms/incidents'] })).toBe(
      'incidents',
    );
    expect(attentionKindOf({ to: '/content/stories' })).toBe('stories');
  });

  test('an entry that opens only on its form, or never waits, counts nothing', () => {
    expect(attentionKindOf({ to: '/forms/incidents', paths: ['/forms/incidents'] })).toBeNull();
    expect(attentionKindOf({ to: '/content/announcements' })).toBeNull();
  });

  test('every counted page is a page of the menu', () => {
    const pages = new Set<string>(STAFF_NAV_ITEMS.map((item) => item.to));
    for (const path of Object.values(ATTENTION_ENTRY_PATHS)) expect(pages.has(path)).toBe(true);
  });
});

describe('foldCount', () => {
  test('a fold sums the numbers of its entries', () => {
    const attention = { ...NOTHING, incidents: 1, messages: 3, mentoring: 2, feedback: 4 };
    expect(foldCount(CONTACT, attention)).toBe(10);
    expect(entryCount(CONTACT[1]!, attention)).toBe(3);
  });

  test('a fold whose entries count but where nothing waits is 0', () => {
    expect(foldCount(CONTACT, NOTHING)).toBe(0);
  });

  test('a fold whose entries never count is null', () => {
    expect(foldCount([{ to: '/content/announcements' }], { ...NOTHING, feedback: 5 })).toBeNull();
  });
});

describe('the names of the numbers', () => {
  const locales = join(
    import.meta.dir,
    '..',
    '..',
    '..',
    '..',
    'packages',
    'shared',
    'i18n',
    'locales',
  );
  const keys = [...Object.values(ATTENTION_LABEL_KEYS), ATTENTION_FOLD_LABEL_KEY];

  for (const language of ['ca', 'es', 'en']) {
    test(`every name has a singular and a plural in ${language}`, () => {
      for (const key of keys) {
        const [namespace, path] = key.split(':') as [string, string];
        const catalog: unknown = JSON.parse(
          readFileSync(join(locales, language, `${namespace}.json`), 'utf8'),
        );
        const parent = path
          .split('.')
          .slice(0, -1)
          .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], catalog);
        const leaf = path.split('.').at(-1)!;
        const strings = parent as Record<string, unknown>;
        expect(typeof strings[`${leaf}_one`]).toBe('string');
        expect(typeof strings[`${leaf}_other`]).toBe('string');
      }
    });
  }
});
