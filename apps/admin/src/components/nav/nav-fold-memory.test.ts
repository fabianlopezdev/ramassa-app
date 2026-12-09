import { expect, test } from 'bun:test';
import { createFoldMemory } from './nav-fold-memory';

test('after a reload a fold is closed unless it holds the current page (RAPP-1017)', () => {
  const folds = createFoldMemory();
  expect(folds.isOpen('group:forms', false)).toBe(false);
  expect(folds.isOpen('group:app', true)).toBe(true);
  expect(folds.isOpen('parent:contact', true)).toBe(true);
  expect(folds.isOpen('parent:home', false)).toBe(false);
});

test('a fold opened or closed by hand keeps its state while she moves between pages (RAPP-1017)', () => {
  const folds = createFoldMemory();
  expect(folds.isOpen('group:organisation', false)).toBe(false);
  folds.setOpen('group:organisation', true);
  expect(folds.followActive('group:organisation', false)).toBe(true);
  expect(folds.isOpen('group:organisation', false)).toBe(true);
});

test('moving to a page inside a closed fold opens it; closing it there by hand sticks (RAPP-1017)', () => {
  const folds = createFoldMemory();
  expect(folds.isOpen('parent:contact', false)).toBe(false);
  expect(folds.followActive('parent:contact', true)).toBe(true);
  folds.setOpen('parent:contact', false);
  // Its row mounts again (its group was closed and opened) on the same page.
  expect(folds.followActive('parent:contact', true)).toBe(false);
});
