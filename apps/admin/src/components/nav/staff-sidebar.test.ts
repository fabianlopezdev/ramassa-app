import { SidebarContent } from '@/components/ui/sidebar';
import { render } from '@testing-library/react';
import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { SIDEBAR_CONTENT_CLASS, sidebarSideForDirection } from './staff-sidebar';

test('staff sidebar follows the document writing direction', () => {
  expect(sidebarSideForDirection('ltr')).toBe('left');
  expect(sidebarSideForDirection('rtl')).toBe('right');
});

test('the icon rail scrolls up and down when the menu is taller than the window (RAPP-999)', () => {
  const { container } = render(createElement(SidebarContent, { className: SIDEBAR_CONTENT_CLASS }));
  const classes = (container.firstElementChild?.getAttribute('class') ?? '').split(' ');
  // shadcn's icon-mode overflow-hidden is merged away for overflow-auto of the same variant.
  expect(classes).not.toContain('group-data-[collapsible=icon]:overflow-hidden');
  expect(classes).toContain('group-data-[collapsible=icon]:overflow-auto');
  // No sideways scroll, and no scrollbar drawn.
  expect(classes).toContain('group-data-[collapsible=icon]:overflow-x-hidden');
  expect(classes).toContain('no-scrollbar');
});
