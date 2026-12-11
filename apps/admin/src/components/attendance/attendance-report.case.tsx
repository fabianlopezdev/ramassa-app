/**
 * The session page is the attendance sheet (RAPP-1006): a coach with
 * `attendance.mark` clicks Present, Absent or Excused and the row and the
 * totals change at once; a refused write puts the stored mark back. After
 * Present, punctual or not punctual (RAPP-1032).
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import * as attendance from '@ramassa/shared/attendance';
import { AppError } from '@ramassa/shared/errors';

const STORED_AT = '2026-12-08T10:00:00.000Z';
let permissions = new Set<string>(['attendance.mark']);

const upsertAttendanceMark = mock(
  async (
    _client: unknown,
    input: {
      readonly occurrenceId: string;
      readonly playerId: string;
      readonly status: attendance.AttendanceStatus;
      readonly markedAt: string;
      readonly punctual?: boolean | null;
    },
  ): Promise<attendance.AttendanceMark> => ({
    id: `mark-${input.playerId}`,
    occurrence_id: input.occurrenceId,
    player_id: input.playerId,
    status: input.status,
    punctual: input.status === 'present' ? (input.punctual ?? null) : null,
    marked_by: 'coach',
    marked_at: input.markedAt,
    updated_at: input.markedAt,
  }),
);

mock.module('@/lib/supabase', () => ({ supabase: {} }));
mock.module('@ramassa/shared/attendance', () => ({
  ...attendance,
  upsertAttendanceMark,
  subscribeToAttendance: () => () => undefined,
}));
mock.module('@ramassa/shared/auth', () => ({ useAuth: () => ({ permissions }) }));
mock.module('@/components/auth/step-up', () => ({
  useStepUp: () => (run: () => Promise<unknown>) => run(),
}));
mock.module('@tanstack/react-router', () => ({
  Link: ({ to, children }: { readonly to: string; readonly children: ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
const { AttendanceOccurrenceReport } = await import('./attendance-report');

const OCCURRENCE = 'occ-1';
const ANNA = 'player-anna';
const BERTA = 'player-berta';
const CLARA = 'player-clara';

const sheet: attendance.AttendanceSheet = {
  occurrence: { id: OCCURRENCE, event_id: 'event-1', starts_at: STORED_AT, ends_at: null },
  event: {
    id: 'event-1',
    title: {
      ca: 'Entrenament',
      es: 'Entreno',
      en: 'Training',
    } as attendance.AttendanceEvent['title'],
    location: 'Camp',
  },
  participants: [
    {
      id: BERTA,
      first_name: 'Berta',
      last_name: 'B',
      is_active: true,
      signed_up: true,
      mark: null,
    },
    {
      id: ANNA,
      first_name: 'Anna',
      last_name: 'A',
      is_active: true,
      signed_up: false,
      mark: {
        id: 'mark-anna',
        occurrence_id: OCCURRENCE,
        player_id: ANNA,
        status: 'present',
        marked_by: 'coach',
        marked_at: STORED_AT,
        updated_at: STORED_AT,
      },
    },
    {
      id: CLARA,
      first_name: 'Clara',
      last_name: 'C',
      is_active: true,
      signed_up: false,
      mark: null,
    },
  ],
};

function renderSheet() {
  return render(
    <I18nextProvider i18n={createAdminI18n('en')}>
      <AttendanceOccurrenceReport sheet={sheet} />
    </I18nextProvider>,
  );
}

function statCard(view: ReturnType<typeof renderSheet>, label: string): string {
  const term = view.getAllByText(label).find((node) => node.tagName === 'DT');
  return term?.nextElementSibling?.textContent ?? '';
}

test('a coach sees every expected player with three choices and the totals', () => {
  permissions = new Set(['attendance.mark']);
  const view = renderSheet();
  expect(view.getAllByTestId(/^attendance-mark-/)).toHaveLength(3);
  // Three choices per row, and the two punctuality choices of the one Present row.
  expect(view.getAllByRole('radio')).toHaveLength(11);
  expect(view.getByText('Signed up')).toBeTruthy();
  expect(statCard(view, 'Present')).toBe('1');
  expect(view.getByTestId('attendance-summary').textContent).toBe('1 of 3 marked');
  view.unmount();
});

test('clicking Absent marks the row at once with a later tap time', async () => {
  permissions = new Set(['attendance.mark']);
  upsertAttendanceMark.mockClear();
  const view = renderSheet();
  const group = view.getByTestId(`attendance-mark-${ANNA}`);
  fireEvent.click(within(group).getByRole('radio', { name: 'Absent' }));

  expect(within(group).getByRole('radio', { name: 'Absent' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  expect(statCard(view, 'Absent')).toBe('1');
  expect(statCard(view, 'Present')).toBe('0');
  await waitFor(() => expect(upsertAttendanceMark).toHaveBeenCalledTimes(1));
  const input = upsertAttendanceMark.mock.calls[0]![1];
  expect(input).toMatchObject({ occurrenceId: OCCURRENCE, playerId: ANNA, status: 'absent' });
  expect(Date.parse(input.markedAt)).toBeGreaterThan(Date.parse(STORED_AT));
  view.unmount();
});

test('a refused write puts the stored mark back and shows why', async () => {
  permissions = new Set(['attendance.mark']);
  upsertAttendanceMark.mockImplementationOnce(async () => {
    throw new AppError('AUTH-3');
  });
  const view = renderSheet();
  const group = view.getByTestId(`attendance-mark-${ANNA}`);
  fireEvent.click(within(group).getByRole('radio', { name: 'Excused' }));

  const alert = await view.findByRole('alert');
  expect(alert.textContent).toBe(createAdminI18n('en').t('errors:AUTH-3'));
  expect(within(group).getByRole('radio', { name: 'Present' }).getAttribute('aria-checked')).toBe(
    'true',
  );
  expect(statCard(view, 'Excused')).toBe('0');
  view.unmount();
});

test('a reader with reports only sees badges and no buttons', () => {
  permissions = new Set(['attendance.reports']);
  const view = renderSheet();
  expect(view.queryAllByTestId(/^attendance-mark-/)).toHaveLength(0);
  expect(view.queryAllByRole('radio')).toHaveLength(0);
  expect(view.getAllByText('Not marked')).toHaveLength(2);
  view.unmount();
});

test('after Present the punctuality choice appears in its kept place and can be taken back', async () => {
  permissions = new Set(['attendance.mark']);
  upsertAttendanceMark.mockClear();
  const view = renderSheet();
  const anna = view.getByTestId(`attendance-punctual-${ANNA}`);
  const berta = view.getByTestId(`attendance-punctual-${BERTA}`);
  // Berta is not marked: her line is there but hidden, so nothing moves when it shows.
  expect(berta.className).toContain('invisible');
  expect(berta.getAttribute('aria-hidden')).toBe('true');
  expect(anna.className).not.toContain('invisible');
  expect(within(anna).getByRole('radio', { name: 'Punctual' }).getAttribute('aria-checked')).toBe(
    'false',
  );

  fireEvent.click(within(anna).getByRole('radio', { name: 'Not punctual' }));
  expect(statCard(view, 'Not punctual')).toBe('1');
  await waitFor(() => expect(upsertAttendanceMark).toHaveBeenCalledTimes(1));
  expect(upsertAttendanceMark.mock.calls[0]![1]).toMatchObject({
    playerId: ANNA,
    status: 'present',
    punctual: false,
  });

  fireEvent.click(within(anna).getByRole('radio', { name: 'Not punctual' }));
  await waitFor(() => expect(upsertAttendanceMark).toHaveBeenCalledTimes(2));
  expect(upsertAttendanceMark.mock.calls[1]![1]).toMatchObject({ punctual: null });
  expect(statCard(view, 'Not punctual')).toBe('0');

  fireEvent.click(
    within(view.getByTestId(`attendance-mark-${BERTA}`)).getByRole('radio', { name: 'Present' }),
  );
  expect(berta.className).not.toContain('invisible');
  expect(upsertAttendanceMark.mock.calls[2]?.[1]).not.toHaveProperty('punctual');
  view.unmount();
});
