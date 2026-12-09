/**
 * One font size for every label of a switch (RAPP-1024).
 *
 * Each option of a switch is a fixed share of the screen, so on a narrow phone
 * a word such as "Documents" no longer fits its option at the full size and
 * would break inside itself. The switch measures each label on one line at the
 * full size, and this decides the size all its labels share: the largest that
 * fits the widest label on one line, never above the full size. Every label
 * takes it, so the options of one switch never show different sizes.
 *
 * Below `minScale` the text would be too small to read. There the labels keep
 * the largest size at which every single word fits and wrap between words, on
 * two lines at most. If even one word cannot fit at `minScale` (very large
 * system text), the labels stay at `minScale` on one line and end in an
 * ellipsis, so a word is never cut across two lines.
 */
export interface SegmentLabelWidths {
  /** The label on one line at the full size. */
  readonly width: number;
  /** Its longest word at the full size. */
  readonly longestWordWidth: number;
}

export interface SegmentLabelFit {
  /** What the full size is multiplied by: 1 at most. */
  readonly scale: number;
  readonly maxLines: 1 | 2;
}

/** Before anything is measured: the full size, as the switch always drew it. */
export const UNMEASURED_LABEL_FIT: SegmentLabelFit = { scale: 1, maxLines: 2 };

// Room for rounding between the measured width and the drawn one.
const FIT_MARGIN = 0.98;

function scaleToFit(slotWidth: number, widest: number): number {
  if (widest <= 0) return 1;
  return Math.min(1, Math.floor(((slotWidth * FIT_MARGIN) / widest) * 100) / 100);
}

export function segmentLabelFit(
  slotWidth: number,
  labels: readonly SegmentLabelWidths[],
  minScale: number,
): SegmentLabelFit {
  if (slotWidth <= 0 || labels.length === 0) return UNMEASURED_LABEL_FIT;
  const oneLineScale = scaleToFit(slotWidth, Math.max(...labels.map((label) => label.width)));
  if (oneLineScale >= minScale) return { scale: oneLineScale, maxLines: 1 };
  const wordScale = scaleToFit(
    slotWidth,
    Math.max(...labels.map((label) => label.longestWordWidth)),
  );
  if (wordScale >= minScale) return { scale: wordScale, maxLines: 2 };
  return { scale: minScale, maxLines: 1 };
}

/** The label and each of its words: what the switch measures for one label. */
export function labelAndWords(label: string): readonly string[] {
  const words = label.split(/\s+/u).filter((word) => word.length > 0);
  return words.length > 1 ? [label, ...words] : [label];
}
