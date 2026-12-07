import { join } from 'node:path';
import { Card, CardTitle, TableCard } from '@/components/ui/card';
import { render } from '@testing-library/react';
import { Glob } from 'bun';
import { describe, expect, test } from 'bun:test';

/**
 * Every card on the dashboard is the shared Card (RAPP-984). The owner found
 * the Equip table on the page colour because its frame was drawn by hand with
 * no background; this guard keeps hand-drawn cards from coming back.
 *
 * A hand-drawn card is one element whose classes hold a large corner
 * (rounded-lg, rounded-xl or rounded-2xl), `border`, and a card look (bg-card,
 * bg-white, p-4, p-5 or p-6). Use Card, TableCard or EmptyState instead.
 */

const SOURCE_ROOT = join(import.meta.dir, '..', '..');

/**
 * Boxes that look like a card but do another job. Each entry is a file and a
 * piece of the offending class string. A stale entry fails the test, so the
 * list stays exactly as long as it needs to be.
 */
const ALLOWED: readonly { file: string; classes: string; reason: string }[] = [
  {
    file: 'components/layout/message-toast.tsx',
    classes: 'pointer-events-auto flex items-start',
    reason: 'A floating toast with a shadow above the page, drawn in one shared place.',
  },
  {
    file: 'components/settings/card-picker.tsx',
    classes: 'rounded-xl border bg-card p-2',
    reason: 'Selectable tiles of a picker; the checked one changes border and tint.',
  },
  {
    file: 'components/onboarding/save-kind-dialog.tsx',
    classes: 'rounded-xl border p-4 text-start transition-colors',
    reason: 'A choice button in a dialog; the chosen one changes border and tint.',
  },
  {
    file: 'components/surveys/survey-workspace.tsx',
    classes: 'rounded-xl border p-4 text-start ${',
    reason: 'A survey button in the list; the selected one changes border and tint.',
  },
  {
    file: 'components/gallery/gallery-moderation.tsx',
    classes: 'min-h-11 rounded-lg border px-4',
    reason: 'A status filter button; the active one is filled.',
  },
  {
    file: 'components/notifications/audience-picker.tsx',
    classes: 'rounded-lg border border-neutral-300 bg-white px-3',
    reason: 'A native select control.',
  },
  {
    file: 'components/notifications/notification-workspace.tsx',
    classes: 'rounded-lg border border-neutral-300 bg-white px-3',
    reason: 'Native select and input controls.',
  },
  {
    file: 'components/surveys/survey-workspace.tsx',
    classes: 'rounded-lg border border-neutral-300 bg-white px-3',
    reason: 'A native select control.',
  },
  {
    file: 'components/feedback/staff-feedback-inbox.tsx',
    classes: 'rounded-lg border border-neutral-300 bg-white px-3',
    reason: 'Native select controls of the filters.',
  },
  {
    file: 'components/messaging/web-message-thread.tsx',
    classes: 'bg-muted/30 p-4',
    reason: 'The tinted, scrolling message history of a conversation.',
  },
  {
    file: 'components/content/knowledge-editor.tsx',
    classes: 'bg-muted/20 p-4',
    reason: 'A tinted note that the story has publication consent.',
  },
  {
    file: 'components/content/translation-review-panel.tsx',
    classes: 'bg-muted/20 p-4',
    reason: 'The tinted panel of translation suggestions under a field.',
  },
  {
    file: 'components/content/event-category-manager.tsx',
    classes: 'rounded-lg border bg-card p-3',
    reason: 'A draggable row of the category list.',
  },
  {
    file: 'components/entity/entity-management-panel.tsx',
    classes: 'border-destructive/30 bg-destructive/5 p-4',
    reason: 'A tinted warning that asks to confirm a deactivation.',
  },
  {
    file: 'components/entity/entity-dashboard.tsx',
    classes: 'border-primary/25 bg-primary/5 p-4',
    reason: 'A tinted privacy note in place of the hidden numbers.',
  },
  {
    file: 'components/participants/new-participant.tsx',
    classes: 'rounded-xl border bg-muted p-4',
    reason: 'A tinted summary of the referral the form was filled from.',
  },
  {
    file: 'components/settings/question-type-fields.tsx',
    classes: 'bg-muted/40 p-4',
    reason: 'The tinted preview panel beside the question settings.',
  },
  {
    file: 'components/settings/question-type-fields.tsx',
    classes: 'bg-background p-4',
    reason: 'The question drawn as the player sees it, inside the preview panel.',
  },
];

const STRING_LITERAL = /'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g;

function looksLikeACard(classes: string): boolean {
  return (
    /(^|[\s:])rounded-(lg|xl|2xl)(\s|$)/.test(classes) &&
    /(^|\s)border(\s|$)/.test(classes) &&
    /(^|[\s:])(bg-card|bg-white|p-4|p-5|p-6)(\s|$)/.test(classes)
  );
}

function literalsIn(source: string): string[] {
  return [...source.matchAll(STRING_LITERAL)].map(
    (match) => match[1] ?? match[2] ?? match[3] ?? '',
  );
}

/** The text of every className={...} or className="..." in a file. */
function classNameExpressions(source: string): string[] {
  const expressions: string[] = [];
  for (const match of source.matchAll(/className=(\{|"|')/g)) {
    let index = (match.index ?? 0) + match[0].length;
    if (match[1] === '{') {
      const start = index;
      let depth = 1;
      while (depth > 0 && index < source.length) {
        if (source[index] === '{') depth += 1;
        else if (source[index] === '}') depth -= 1;
        index += 1;
      }
      expressions.push(source.slice(start, index - 1));
    } else {
      const quote = match[1] ?? '"';
      expressions.push(quote + source.slice(index, source.indexOf(quote, index)) + quote);
    }
  }
  return expressions;
}

/** Hand-drawn cards in one file: per className (cn() parts joined) and per string constant. */
function handDrawnCards(source: string): string[] {
  const found = new Set<string>();
  for (const expression of classNameExpressions(source)) {
    const classes = literalsIn(expression).join(' ');
    if (looksLikeACard(classes)) found.add(classes);
  }
  for (const literal of literalsIn(source)) {
    if (looksLikeACard(literal)) found.add(literal);
  }
  return [...found];
}

async function scan(): Promise<{ file: string; classes: string }[]> {
  const hits: { file: string; classes: string }[] = [];
  for await (const file of new Glob('**/*.tsx').scan(SOURCE_ROOT)) {
    if (file.startsWith('components/ui/') || file.includes('.test.')) continue;
    const source = await Bun.file(join(SOURCE_ROOT, file)).text();
    for (const classes of handDrawnCards(source)) hits.push({ file, classes });
  }
  return hits;
}

const isAllowed = (hit: { file: string; classes: string }) =>
  ALLOWED.some((entry) => entry.file === hit.file && hit.classes.includes(entry.classes));

describe('the shared Card', () => {
  test('no screen draws a card by hand', async () => {
    const offenders = (await scan())
      .filter((hit) => !isAllowed(hit))
      .map((hit) => `${hit.file}: "${hit.classes.replace(/\s+/g, ' ').trim()}"`);
    expect(offenders).toEqual([]);
  });

  test('every allowed exception still exists', async () => {
    const hits = await scan();
    const stale = ALLOWED.filter(
      (entry) =>
        !hits.some((hit) => hit.file === entry.file && hit.classes.includes(entry.classes)),
    ).map((entry) => `${entry.file}: ${entry.classes}`);
    expect(stale).toEqual([]);
  });

  test('the guard spots a hand-drawn card, joined across cn() parts too', () => {
    expect(handDrawnCards('<div className="rounded-xl border bg-card p-5" />')).toHaveLength(1);
    expect(handDrawnCards("<div className={cn('rounded-xl border', 'p-4')} />")).toHaveLength(1);
    expect(handDrawnCards('<div className="rounded-xl border-t p-5" />')).toHaveLength(0);
  });

  test('a Card is white, bordered and padded', () => {
    const { getByTestId } = render(<Card data-testid="card">Equip</Card>);
    const card = getByTestId('card');
    expect(card.className).toContain('bg-card');
    expect(card.className).toContain('rounded-xl');
    expect(card.className).toContain('border');
    expect(card.className).toContain('p-5');
  });

  test('a Card as its child keeps the element and its attributes', () => {
    const { getByRole } = render(
      <Card asChild className="grid gap-3">
        <section aria-label="Equip">
          <CardTitle asChild>
            <h2>Equip</h2>
          </CardTitle>
        </section>
      </Card>,
    );
    const section = getByRole('region', { name: 'Equip' });
    expect(section.className).toContain('bg-card');
    expect(section.className).toContain('grid gap-3');
    expect(getByRole('heading', { level: 2 }).className).toContain('font-semibold');
  });

  test('a TableCard is white, clips to its corners and has no padding', () => {
    const { getByTestId } = render(<TableCard data-testid="table-card" />);
    const card = getByTestId('table-card');
    expect(card.className).toContain('bg-card');
    expect(card.className).toContain('overflow-hidden');
    expect(card.className).not.toContain('p-5');
  });

  test('a TableCard insets its first and last column like a Card', () => {
    const { getByTestId } = render(<TableCard data-testid="table-card" />);
    const classes = getByTestId('table-card').className.split(/\s+/);
    for (const cell of ['td', 'th']) {
      expect(classes).toContain(`[&_${cell}:first-child]:ps-5`);
      expect(classes).toContain(`[&_${cell}:last-child]:pe-5`);
    }
  });
});
