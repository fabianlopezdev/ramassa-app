/**
 * Temporades with no current season (RAPP-1002): one sentence and one button
 * to the season authorization overview, where a season is prepared and made
 * current. With a current season the empty state is absent.
 */
import { render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';

mock.module('@tanstack/react-router', () => ({
  Link: ({
    to,
    children,
    ...rest
  }: {
    readonly to: string;
    readonly children: ReactNode;
    readonly 'data-testid'?: string;
  }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
const { SeasonRegistrations } = await import('./season-registrations');

const onRemind = mock(async () => 0);

test('with no current season the page points to where a season is prepared', () => {
  const view = render(
    <SeasonRegistrations season={null} registrations={[]} canRemind onRemind={onRemind} />,
  );
  const empty = view.getByTestId('season-registrations-empty');
  expect(empty.textContent).toMatch(/seasonNoCurrent|Encara no hi ha cap temporada vigent\./);
  const link = view.getByTestId('season-prepare-link');
  expect(link.getAttribute('href')).toBe('/forms/authorization');
  expect(link.textContent).toMatch(/seasonPrepareAction|Prepara la temporada/);
});

test('with a current season the empty state is absent', () => {
  const view = render(
    <SeasonRegistrations
      season={{
        id: '00000000-0000-4000-8000-000000000001',
        name: '2026-2027',
        startsOn: '2026-09-01',
        isCurrent: true,
      }}
      registrations={[]}
      canRemind
      onRemind={onRemind}
    />,
  );
  expect(view.queryByTestId('season-registrations-empty')).toBeNull();
  expect(view.queryByTestId('season-prepare-link')).toBeNull();
  expect(view.getByTestId('season-registrations')).toBeTruthy();
});
