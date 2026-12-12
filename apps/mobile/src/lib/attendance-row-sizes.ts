/**
 * The sizes of a player's row on the attendance sheet (RAPP-1065): two lines
 * of one height, the button to her card on the first and the two punctuality
 * choices on the second. Each small control's touch reaches the whole height
 * of its own line and stops there, so no touch area crosses into the other
 * line, and the card button's reaches only into the gap before it, so it never
 * takes a tap meant for her name.
 */
import type { Insets } from 'react-native';
import { tokens } from '@ramassa/shared/tokens';

const { shadowInlineOffset, shadowBlockOffset } = tokens.languageChoice;

/** One line of the row: the touch floor agreed for this sheet. */
const ATTENDANCE_LINE_HEIGHT = 44;
/** The face of the card button and of each punctuality choice: the regular raised icon face. */
export const ATTENDANCE_CONTROL_FACE = tokens.spacing.xl;
/** The card's own padding: where the ring starts, and where the faces at the end stop. */
export const ATTENDANCE_ROW_INSET = tokens.spacing.md;
/** The end padding of each line, so a raised face (and not its edge) stops at the inset. */
export const ATTENDANCE_LINE_END_PADDING = ATTENDANCE_ROW_INSET - shadowInlineOffset;
/** The gap between her name and the card button, and between the two lines' parts. */
export const ATTENDANCE_CARD_BUTTON_GAP = tokens.spacing.sm;
/** The mark's ring at the start of the first line. */
export const ATTENDANCE_RING_SIZE = tokens.fontSize['2xl'];
/** Where the words of both lines start: after the ring, so her mark sits under her name. */
export const ATTENDANCE_TEXT_START =
  ATTENDANCE_ROW_INSET + ATTENDANCE_RING_SIZE + ATTENDANCE_CARD_BUTTON_GAP;

export interface AttendanceRowSizes {
  readonly lineHeight: number;
  readonly punctualityFaceHeight: number;
  readonly punctualityHitSlop: Required<Insets>;
  readonly cardButtonHitSlop: Required<Insets>;
}

export function attendanceRowSizes(fontScale: number): AttendanceRowSizes {
  const scale = Math.max(1, fontScale);
  const lineHeight = ATTENDANCE_LINE_HEIGHT * scale;
  const punctualityFaceHeight = ATTENDANCE_CONTROL_FACE * scale;
  // Above and below a raised face and its edge, to the line's own edges.
  const toLineEdges = (faceHeight: number) => {
    const room = Math.max(0, lineHeight - faceHeight - shadowBlockOffset);
    // The bottom takes the exact rest, so at any text scale the touch ends on the line's edge.
    const top = Math.floor(room / 2);
    return { top, bottom: room - top };
  };
  // Across, to the minimum tap target, but never past the gap before it or the inset after it.
  const across = Math.ceil(
    (tokens.tapTarget.min - ATTENDANCE_CONTROL_FACE - shadowInlineOffset) / 2,
  );
  return {
    lineHeight,
    punctualityFaceHeight,
    punctualityHitSlop: { ...toLineEdges(punctualityFaceHeight), left: 0, right: 0 },
    cardButtonHitSlop: {
      ...toLineEdges(ATTENDANCE_CONTROL_FACE),
      left: Math.min(across, ATTENDANCE_CARD_BUTTON_GAP),
      right: Math.min(across, ATTENDANCE_LINE_END_PADDING),
    },
  };
}
