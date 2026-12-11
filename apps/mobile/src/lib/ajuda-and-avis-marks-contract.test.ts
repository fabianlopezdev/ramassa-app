import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

test('Ajuda shows Serveis, Guies, Documents and opens on Serveis (RAPP-1040)', () => {
  const screen = read('app/(app)/(tabs)/services.tsx');
  expect(screen).toContain("type AjudaSegment = 'services' | 'guides' | 'documents';");
  expect(screen).toContain("useState<AjudaSegment>('services')");
  const services = screen.indexOf("testID: 'ajuda-segment-services'");
  const guides = screen.indexOf("testID: 'ajuda-segment-guides'");
  const documents = screen.indexOf("testID: 'ajuda-segment-documents'");
  expect(services).toBeGreaterThan(-1);
  expect(guides).toBeGreaterThan(services);
  expect(documents).toBeGreaterThan(guides);
});

test('a pinned avís carries its mark on the Inici card, drawn over the card (RAPP-1029)', () => {
  const home = read('app/(app)/(tabs)/index.tsx');
  expect(home).toContain("const pinnedLabel = item.is_pinned ? t('pinned') : null;");
  expect(home).toContain('pinnedLabel={pinnedLabel}');
  const card = read('components/announcements/announcement-card.tsx');
  expect(card).toContain("{ label: pinnedLabel, tone: 'accent' }");
  expect(card).toContain('cornerBadge={pinnedBadge}');
  // The badge inside the open avís is the same word in the same tone.
  expect(read('components/announcements/announcement-article.tsx')).toContain(
    `<Badge label={t('pinned')} tone="accent"`,
  );
  const raised = read('components/layout/raised-card.tsx');
  expect(raised).toContain('className="absolute start-lg top-md"');
  expect(raised).toContain('secondBadge={edgeSecondBadge}');
});

test('the mark says Fixat, the word of the dashboard switch (RAPP-1029)', () => {
  const home = (language: string) =>
    JSON.parse(
      readFileSync(
        join(import.meta.dir, '../../../../packages/shared/i18n/locales', language, 'home.json'),
        'utf8',
      ),
    ) as { pinned: string };
  expect(home('ca').pinned).toBe('Fixat');
  expect(home('es').pinned).toBe('Fijado');
});
