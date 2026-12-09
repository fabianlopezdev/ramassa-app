/**
 * Estat (RAPP-995): Desactiva asks first with the phone's words, Reactiva and
 * the forum toggle act at once, the rows follow her rights, and a refusal is
 * said inside the card.
 */
import { TooltipProvider } from '@/components/ui/tooltip';
import { fireEvent, render as renderSection, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactElement } from 'react';
import type { ParticipantRecord } from '@ramassa/shared/participants';
import { ParticipantStatusSection } from './participant-status-section';

// The rows read their source in a tooltip, and the app root provides the tooltips.
const render = (section: ReactElement) => renderSection(section, { wrapper: TooltipProvider });

function participant(overrides: Partial<ParticipantRecord> = {}): ParticipantRecord {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    first_name: 'Joana',
    last_name: 'Prova',
    is_active: true,
    is_forum_banned: false,
    ...overrides,
  } as ParticipantRecord;
}

function section(
  options: {
    readonly record?: ParticipantRecord;
    readonly canChangeStatus?: boolean;
    readonly canChangeForum?: boolean;
    readonly onSetActive?: (active: boolean) => Promise<void>;
    readonly onSetForumPostingDisabled?: (disabled: boolean) => Promise<void>;
  } = {},
) {
  return (
    <ParticipantStatusSection
      participant={options.record ?? participant()}
      canChangeStatus={options.canChangeStatus ?? true}
      canChangeForum={options.canChangeForum ?? true}
      onSetActive={options.onSetActive ?? (async () => undefined)}
      onSetForumPostingDisabled={options.onSetForumPostingDisabled ?? (async () => undefined)}
    />
  );
}

test('Desactiva asks first and runs once on confirm', async () => {
  const onSetActive = mock<(active: boolean) => Promise<void>>(async () => undefined);
  const view = render(section({ onSetActive }));
  fireEvent.click(view.getByTestId('participant-status-active-action'));
  expect(onSetActive).not.toHaveBeenCalled();
  const dialog = await waitFor(() => view.getByRole('alertdialog'));
  expect(dialog.textContent).toContain('profile.deactivateBody');
  fireEvent.click(view.getByTestId('confirm-delete'));
  await waitFor(() => expect(onSetActive).toHaveBeenCalledTimes(1));
  expect(onSetActive).toHaveBeenCalledWith(false);
  await waitFor(() => expect(view.queryByRole('alertdialog')).toBeNull());
});

test('Cancel deactivates nothing', async () => {
  const onSetActive = mock<(active: boolean) => Promise<void>>(async () => undefined);
  const view = render(section({ onSetActive }));
  fireEvent.click(view.getByTestId('participant-status-active-action'));
  fireEvent.click(
    await waitFor(() => view.getByRole('button', { name: /onboardingBoard\.cancel/ })),
  );
  await waitFor(() => expect(view.queryByRole('alertdialog')).toBeNull());
  expect(onSetActive).not.toHaveBeenCalled();
});

test('Reactiva acts at once', async () => {
  const onSetActive = mock<(active: boolean) => Promise<void>>(async () => undefined);
  const view = render(section({ record: participant({ is_active: false }), onSetActive }));
  fireEvent.click(view.getByTestId('participant-status-active-action'));
  await waitFor(() => expect(onSetActive).toHaveBeenCalledWith(true));
  expect(view.queryByRole('alertdialog')).toBeNull();
});

test('the forum toggle acts at once with the opposite value', async () => {
  const onSetForumPostingDisabled = mock<(disabled: boolean) => Promise<void>>(
    async () => undefined,
  );
  const view = render(section({ onSetForumPostingDisabled }));
  fireEvent.click(view.getByTestId('participant-status-forum-action'));
  await waitFor(() => expect(onSetForumPostingDisabled).toHaveBeenCalledWith(true));
  view.unmount();

  const banned = render(
    section({ record: participant({ is_forum_banned: true }), onSetForumPostingDisabled }),
  );
  fireEvent.click(banned.getByTestId('participant-status-forum-action'));
  await waitFor(() => expect(onSetForumPostingDisabled).toHaveBeenLastCalledWith(false));
  expect(banned.queryByRole('alertdialog')).toBeNull();
});

test('an invited woman has no Perfil row', () => {
  const view = render(
    section({
      record: participant({ role: 'invited' } as Partial<ParticipantRecord>),
      canChangeStatus: false,
    }),
  );
  expect(view.queryByTestId('participant-status-active')).toBeNull();
  expect(view.getByTestId('participant-status-forum')).toBeTruthy();
});

test('no rights, no card', () => {
  const view = render(section({ canChangeStatus: false, canChangeForum: false }));
  expect(view.queryByTestId('participant-status-section')).toBeNull();
});

test('a refusal stays on screen', async () => {
  const view = render(
    section({
      onSetActive: async () => {
        throw new Error('refused');
      },
    }),
  );
  fireEvent.click(view.getByTestId('participant-status-active-action'));
  fireEvent.click(await waitFor(() => view.getByTestId('confirm-delete')));
  await waitFor(() => expect(view.getByRole('alert').textContent).toContain('statusChangeFailed'));
  expect(view.getByRole('alertdialog')).toBeTruthy();
});

test('both rows split name and value like every Fitxa row, the action at the end of the value', () => {
  const view = render(section());
  for (const row of ['participant-status-active', 'participant-status-forum']) {
    const columns = view.getByTestId(`${row}-columns`);
    // Two columns, shares of the whole row: the button never narrows the name column.
    expect(columns.children).toHaveLength(2);
    expect(columns.className).toContain('sm:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]');
    const valueColumn = columns.children[1] as HTMLElement;
    expect(valueColumn.contains(view.getByTestId(`${row}-value`))).toBe(true);
    expect(valueColumn.lastElementChild?.contains(view.getByTestId(`${row}-action`))).toBe(true);
  }
});

test('Estat draws like every Fitxa card: an icon before the title, rows inset (RAPP-995)', () => {
  const view = render(section({}));
  const card = view.getByTestId('participant-status-section');
  expect(card.querySelector('header svg')).not.toBeNull();
  expect(card.querySelector('ul')?.className).toContain('px-5');
  expect(view.getByTestId('participant-status-active-columns').className).not.toContain('px-5');
});
