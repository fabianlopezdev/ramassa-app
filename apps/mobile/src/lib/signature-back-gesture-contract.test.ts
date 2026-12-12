/**
 * Drawing a signature never sends her to another step (RAPP-1062).
 *
 * From iOS 26 a native stack screen goes back on a sideways drag anywhere on
 * it, unless `fullScreenGestureEnabled` is false. A signature is a sideways
 * drag, and the pad's touch handler cannot win against that native gesture,
 * so every stack screen that can show a signature pad turns it off. A system
 * back she does make (the edge swipe, Android's back) leaves without the
 * screen's own Back, so her strokes and ticks go to her draft as she gives them.
 *
 * These checks read the wiring, because the guarantee lives there: a new
 * signing screen added without the option would bring the fault back.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

const sourceRoot = resolve(import.meta.dir, '..');
const read = (path: string) => readFileSync(resolve(sourceRoot, path), 'utf8');

const appLayout = read('app/(app)/_layout.tsx');
const wizardLayout = read('app/(app)/onboarding/_layout.tsx');

describe('the back swipe while she signs', () => {
  test('no step of her Onboarding goes back on a drag across the screen', () => {
    expect(wizardLayout).toMatch(
      /const wizardScreenOptions = \{ headerShown: false, fullScreenGestureEnabled: false \} as const;/,
    );
    expect(wizardLayout).toContain('<Stack screenOptions={wizardScreenOptions} />');
  });

  test('every other screen with a signature pad keeps the drag for the pad', () => {
    const options = (name: string) =>
      appLayout.match(
        new RegExp(
          `<Stack\\.Screen name="${name.replace(/[[\]/]/g, '\\$&')}" options=\\{(\\w+)\\}`,
        ),
      )?.[1];
    for (const name of [
      'signing-mode',
      'terms-update',
      'authorization',
      'form/[responseId]',
      'handover/[participantId]',
    ]) {
      expect(options(name)).toBe('noSwipeBackOptions');
    }
    // A form staff build may hold a signature; its edge swipe still goes back.
    expect(options('incident/new')).toBe('edgeSwipeBackOptions');
    expect(appLayout).toContain(
      'const edgeSwipeBackOptions = { fullScreenGestureEnabled: false } as const;',
    );
  });
});

describe('what she gave survives a system back', () => {
  test('the terms screen keeps her ticks and strokes in her draft as she gives them', () => {
    const terms = read('app/(app)/onboarding/terms/[screenId].tsx');
    expect(terms).toContain('onDraftChange={(next) => persist(undefined, next)}');
    expect(terms).toContain('currentStep: currentStep ?? latest?.currentStep');
    const walker = read('components/forms/form-walker.tsx');
    expect(walker).toContain('}, [answers, signatures.strokes, consents.ticks]);');
  });

  test('the other Onboarding screens keep a stroke or a tick the moment she gives it', () => {
    const blocks = read('components/onboarding/form-blocks.tsx');
    expect(blocks).toContain('if (form === undefined) keepSignaturesInDraft(changed);');
    const consents = read('components/onboarding/screen-consents.tsx');
    expect(consents).toContain('if (form === undefined) keepTicksInDraft(changed);');
  });
});
