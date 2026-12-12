import { describe, expect, test } from 'bun:test';
import { tokens } from '@ramassa/shared/tokens';
import {
  ATTENDANCE_CARD_BUTTON_GAP,
  ATTENDANCE_CONTROL_FACE,
  ATTENDANCE_LINE_END_PADDING,
  ATTENDANCE_ROW_INSET,
  ATTENDANCE_TEXT_START,
  attendanceRowSizes,
} from './attendance-row-sizes';

const { shadowInlineOffset, shadowBlockOffset } = tokens.languageChoice;
// A raised control's pressable box is its face plus the raised edge.
const touchHeight = (face: number, slop: { top: number; bottom: number }) =>
  slop.top + face + shadowBlockOffset + slop.bottom;

describe('the attendance row keeps every small control at 44 points of touch', () => {
  for (const fontScale of [0.85, 1, 1.3, 2]) {
    test(`at text scale ${fontScale}`, () => {
      const sizes = attendanceRowSizes(fontScale);
      expect(sizes.lineHeight).toBeGreaterThanOrEqual(44);

      // The card button: 44 tall at least, and exactly its line, so its touch
      // never reaches the punctuality choices on the line below.
      const card = touchHeight(ATTENDANCE_CONTROL_FACE, sizes.cardButtonHitSlop);
      expect(card).toBeGreaterThanOrEqual(44);
      expect(card).toBe(sizes.lineHeight);
      const cardWidth =
        sizes.cardButtonHitSlop.left +
        ATTENDANCE_CONTROL_FACE +
        shadowInlineOffset +
        sizes.cardButtonHitSlop.right;
      expect(cardWidth).toBeGreaterThanOrEqual(44);
      // Toward her name it stays inside the gap, so a tap near the name marks.
      expect(sizes.cardButtonHitSlop.left).toBeLessThanOrEqual(ATTENDANCE_CARD_BUTTON_GAP);
      expect(sizes.cardButtonHitSlop.right).toBeLessThanOrEqual(ATTENDANCE_LINE_END_PADDING);

      // Each punctuality choice: 44 tall at least, and exactly its line.
      const punctuality = touchHeight(sizes.punctualityFaceHeight, sizes.punctualityHitSlop);
      expect(punctuality).toBeGreaterThanOrEqual(44);
      expect(punctuality).toBe(sizes.lineHeight);
      expect(sizes.punctualityHitSlop.left).toBe(0);
      expect(sizes.punctualityHitSlop.right).toBe(0);
    });
  }
});

test('the faces at the end stop at the card padding, and her mark starts under her name', () => {
  expect(ATTENDANCE_LINE_END_PADDING + shadowInlineOffset).toBe(ATTENDANCE_ROW_INSET);
  expect(ATTENDANCE_TEXT_START).toBe(
    ATTENDANCE_ROW_INSET + tokens.fontSize['2xl'] + tokens.spacing.sm,
  );
});
