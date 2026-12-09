import { expect, test } from 'bun:test';
import { labelAndWords, segmentLabelFit, UNMEASURED_LABEL_FIT } from './segment-label-fit';

const MIN_SCALE = 12 / 18;
const oneWord = (width: number) => ({ width, longestWordWidth: width });

test('labels that fit keep the full size and never grow past it', () => {
  expect(segmentLabelFit(120, [oneWord(80), oneWord(60), oneWord(50)], MIN_SCALE)).toEqual({
    scale: 1,
    maxLines: 1,
  });
});

test('the widest label sets one size that every label of the switch takes', () => {
  // "Documents" needs 100 in a 90 slot; "Serveis" and "Guies" fit alone but share its size.
  const fit = segmentLabelFit(90, [oneWord(100), oneWord(70), oneWord(50)], MIN_SCALE);
  expect(fit.maxLines).toBe(1);
  expect(fit.scale).toBe(0.88);
  expect(100 * fit.scale).toBeLessThanOrEqual(90);
});

test('the shared size shrinks as the phone gets narrower and holds at any width', () => {
  const labels = [oneWord(96), oneWord(66), oneWord(46)];
  const scales = [110, 100, 90, 80].map((slot) => segmentLabelFit(slot, labels, MIN_SCALE).scale);
  expect(scales).toEqual([...scales].sort((a, b) => b - a));
  for (const [index, slot] of [110, 100, 90, 80].entries()) {
    expect(96 * (scales[index] ?? 0)).toBeLessThanOrEqual(slot);
  }
});

test('below the readable floor, labels wrap between whole words at a size every word fits', () => {
  // "Peticions d'esborrat" needs 180 on one line; its longest word needs 92.
  const fit = segmentLabelFit(
    90,
    [oneWord(85), oneWord(95), { width: 180, longestWordWidth: 92 }],
    MIN_SCALE,
  );
  expect(fit.maxLines).toBe(2);
  expect(fit.scale).toBeGreaterThanOrEqual(MIN_SCALE);
  expect(95 * fit.scale).toBeLessThanOrEqual(90);
});

test('a word too long even at the floor stays on one line with an ellipsis at the floor size', () => {
  expect(segmentLabelFit(60, [oneWord(200), oneWord(70)], MIN_SCALE)).toEqual({
    scale: MIN_SCALE,
    maxLines: 1,
  });
});

test('nothing measured yet keeps the full size', () => {
  expect(segmentLabelFit(0, [oneWord(100)], MIN_SCALE)).toBe(UNMEASURED_LABEL_FIT);
  expect(segmentLabelFit(100, [], MIN_SCALE)).toBe(UNMEASURED_LABEL_FIT);
});

test('a label is measured whole and word by word', () => {
  expect(labelAndWords('Documents')).toEqual(['Documents']);
  expect(labelAndWords("Peticions d'esborrat")).toEqual([
    "Peticions d'esborrat",
    'Peticions',
    "d'esborrat",
  ]);
  expect(labelAndWords('داستان‌ها')).toEqual(['داستان‌ها']);
  expect(labelAndWords('طلبات الحذف')).toEqual(['طلبات الحذف', 'طلبات', 'الحذف']);
});

test('the Catalan Ajuda switch shares one size that fits "Documents" from 320 points up', () => {
  // Widths of "Documents", "Serveis", "Guies" in the iOS bold system font at 18
  // points, measured with CoreText. An option's label gets a third of the
  // screen less the screen's side room (48), the bar's end room (2), and each
  // option's borders and padding (18).
  const labels = [oneWord(98.6), oneWord(63.9), oneWord(48.8)];
  const sizes = [320, 375, 393, 430].map((screenWidth) => {
    const slotWidth = (screenWidth - 50) / 3 - 18;
    const fit = segmentLabelFit(slotWidth, labels, MIN_SCALE);
    expect(fit.maxLines).toBe(1);
    expect(98.6 * fit.scale).toBeLessThanOrEqual(slotWidth);
    return Math.round(18 * fit.scale * 10) / 10;
  });
  expect(sizes).toEqual([12.8, 16, 17.1, 18]);
});
