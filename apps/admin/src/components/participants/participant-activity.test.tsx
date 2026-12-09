/**
 * The attendance history sits under the "Assistència" filter of the Activitat
 * card (RAPP-1018): given the report, that panel shows it in place of the
 * generic attendance rows, and every other filter leaves it out.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'bun:test';
import type { ParticipantActivityEntry } from '@ramassa/shared/participants';
import { ParticipantActivity } from './participant-activity';

const ENTRIES: readonly ParticipantActivityEntry[] = [
  {
    id: 'attendance-1',
    kind: 'attendance',
    occurred_at: '2026-12-01T17:00:00.000Z',
    title: 'Entrenament',
    detail: null,
  },
  {
    id: 'message-1',
    kind: 'message',
    occurred_at: '2026-12-02T17:00:00.000Z',
    title: 'Hola',
    detail: null,
  },
];

const REPORT = <div data-testid="attendance-report-body">report</div>;

function pickFilter(index: number) {
  // Radix tabs switch on mouse down with the main button.
  fireEvent.mouseDown(screen.getAllByRole('tab')[index]!, { button: 0, ctrlKey: false });
}

test('with the report given, only the attendance panel shows it', () => {
  const { unmount } = render(<ParticipantActivity entries={ENTRIES} attendancePanel={REPORT} />);
  const tabs = screen.getAllByRole('tab');
  const attendanceIndex = tabs.findIndex((tab) => tab.getAttribute('id')?.endsWith('-attendance'));
  const messageIndex = tabs.findIndex((tab) => tab.getAttribute('id')?.endsWith('-message'));
  expect(attendanceIndex).toBeGreaterThan(0);

  // "Tot" mixes the rows and leaves the report out.
  expect(screen.queryByTestId('attendance-report-body')).toBeNull();
  expect(screen.getByTestId('participant-activity-attendance-attendance-1')).toBeTruthy();

  pickFilter(attendanceIndex);
  expect(screen.getByTestId('attendance-report-body')).toBeTruthy();
  expect(screen.queryByTestId('participant-activity-attendance-attendance-1')).toBeNull();

  pickFilter(messageIndex);
  expect(screen.queryByTestId('attendance-report-body')).toBeNull();
  expect(screen.getByTestId('participant-activity-message-message-1')).toBeTruthy();
  unmount();
});

test('without the report, the attendance panel keeps the generic rows', () => {
  const { unmount } = render(<ParticipantActivity entries={ENTRIES} />);
  const tabs = screen.getAllByRole('tab');
  pickFilter(tabs.findIndex((tab) => tab.getAttribute('id')?.endsWith('-attendance')));
  expect(screen.getByTestId('participant-activity-attendance-attendance-1')).toBeTruthy();
  expect(screen.queryByTestId('participant-activity-message-message-1')).toBeNull();
  unmount();
});
