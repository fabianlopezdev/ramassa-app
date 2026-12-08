/**
 * The audit date filters behave like the Tauler's (RAPP-1003, RAPP-993):
 * nothing reloads while a year is typed digit by digit, and a start after the
 * end reloads nothing and marks the end field invalid.
 */
import type { DataExportSearch } from '@/lib/data-export-search';
import { createAdminI18n } from '@/lib/i18n';
import * as router from '@tanstack/react-router';
import { fireEvent, render } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import * as dataExports from '@ramassa/shared/data-exports';

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: {
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
    },
  },
  adminClientEnv: {},
}));
mock.module('@/components/auth/step-up', () => ({
  useStepUp:
    () =>
    async <T,>(run: () => Promise<T>) =>
      run(),
}));
mock.module('@ramassa/shared/data-exports', () => ({
  ...dataExports,
  fetchAuditLogActors: async () => [],
  fetchAuditLogPage: async () => ({
    rows: [],
    has_more: false,
    next_cursor_created_at: null,
    next_cursor_id: null,
  }),
}));
mock.module('@tanstack/react-router', () => ({
  ...router,
  Link: ({ to, children }: { readonly to: string; readonly children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
const { DataExportWorkspace } = await import('./data-export-workspace');

function renderWorkspace(search: DataExportSearch = {}) {
  const onSearchChange = mock<(search: DataExportSearch) => void>(() => undefined);
  const view = render(
    <I18nextProvider i18n={createAdminI18n('en')}>
      <DataExportWorkspace search={search} onSearchChange={onSearchChange} />
    </I18nextProvider>,
  );
  const filters = view.getByTestId('audit-filters');
  const dates = [...filters.querySelectorAll<HTMLInputElement>('input[type="date"]')];
  expect(dates).toHaveLength(2);
  return {
    view,
    onSearchChange,
    start: dates[0] as HTMLInputElement,
    end: dates[1] as HTMLInputElement,
  };
}

test('a year typed digit by digit reloads nothing until the date is complete', () => {
  const { onSearchChange, start } = renderWorkspace();
  for (const value of ['0002-03-01', '0020-03-01', '0202-03-01']) {
    fireEvent.change(start, { target: { value } });
  }
  expect(onSearchChange).not.toHaveBeenCalled();
  fireEvent.change(start, { target: { value: '2026-03-01' } });
  expect(onSearchChange).toHaveBeenCalledTimes(1);
  expect(onSearchChange.mock.calls[0]?.[0]).toMatchObject({ start: '2026-03-01' });
});

test('a start after the end reloads nothing and marks the end invalid', () => {
  const { onSearchChange, start, end } = renderWorkspace({ end: '2026-03-31' });
  fireEvent.change(start, { target: { value: '2026-04-01' } });
  expect(onSearchChange).not.toHaveBeenCalled();
  expect(end.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(end, { target: { value: '2026-04-30' } });
  expect(onSearchChange).toHaveBeenCalledTimes(1);
  expect(onSearchChange.mock.calls[0]?.[0]).toMatchObject({
    start: '2026-04-01',
    end: '2026-04-30',
  });
  expect(end.getAttribute('aria-invalid')).toBeNull();
});

test('clearing a date opens that end of the period', () => {
  const { onSearchChange, start } = renderWorkspace({ start: '2026-03-01' });
  fireEvent.change(start, { target: { value: '' } });
  expect(onSearchChange).toHaveBeenCalledTimes(1);
  expect(onSearchChange.mock.calls[0]?.[0].start).toBeUndefined();
});
