import { describe, expect, test } from 'bun:test';
import type { AttendanceParticipant } from '@ramassa/shared/attendance';
import { attendanceSheetItems } from './attendance-sheet-items';

function participant(id: string, signedUp: boolean): AttendanceParticipant {
  return {
    id,
    first_name: id,
    last_name: 'Prova',
    is_active: true,
    signed_up: signedUp,
    mark: null,
  };
}

const describeItems = (items: ReturnType<typeof attendanceSheetItems>) =>
  items.map((item) => (item.kind === 'heading' ? `# ${item.group}` : item.participant.id));

describe('attendanceSheetItems', () => {
  test('the players who signed up come first under their heading, then the rest under theirs', () => {
    const items = attendanceSheetItems([
      participant('carolina', false),
      participant('mariama', true),
      participant('fatou', false),
      participant('noor', true),
    ]);
    expect(describeItems(items)).toEqual([
      '# signedUp',
      'mariama',
      'noor',
      '# notSignedUp',
      'carolina',
      'fatou',
    ]);
    expect(new Set(items.map((item) => item.key)).size).toBe(items.length);
  });

  test('with nobody signed up, or everybody, the list has no headings', () => {
    expect(
      describeItems(attendanceSheetItems([participant('a', false), participant('b', false)])),
    ).toEqual(['a', 'b']);
    expect(describeItems(attendanceSheetItems([participant('a', true)]))).toEqual(['a']);
    expect(attendanceSheetItems([])).toEqual([]);
  });
});
