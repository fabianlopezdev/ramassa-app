import {
  labelAndWords,
  segmentLabelFit,
  UNMEASURED_LABEL_FIT,
  type SegmentLabelFit,
} from '@/lib/segment-label-fit';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type RefObject,
} from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { tokens } from '@ramassa/shared/tokens';

/** The full size of a switch label: `text-lg`. */
export const SEGMENT_LABEL_FULL_SIZE = tokens.fontSize.lg;
/**
 * The smallest label that still reads well: `text-xs`. A third of a 320 point
 * phone leaves "Documents" about 72 points, which `text-sm` already overflows.
 */
const LABEL_MIN_SCALE = tokens.fontSize.xs / SEGMENT_LABEL_FULL_SIZE;
// Wide enough that no label wraps while it is measured on one line.
const MEASURE_LAYER_WIDTH = 4096;
const LABEL_SEPARATOR = '\u0000';

const styles = StyleSheet.create({
  measureLayer: {
    position: 'absolute',
    top: 0,
    start: 0,
    width: MEASURE_LAYER_WIDTH,
    alignItems: 'flex-start',
    opacity: 0,
  },
  measuredLabel: { fontSize: SEGMENT_LABEL_FULL_SIZE },
});

/**
 * The one size the labels of a switch share (RAPP-1024). The labels are drawn
 * in a hidden layer on one line at the full size, word by word too, and
 * measured with the bar in a layout effect: the size is set in the same frame
 * as the first layout, so no label shows at a wrong size first. The hidden
 * labels follow the system text size like the visible ones, so large
 * accessibility text shrinks to fit as well.
 *
 * `labelInset` is what an option takes from its share of the bar before its
 * label: borders, padding, and an icon beside the label. The bar's ref and
 * `onBarLayout` go on the bar; `measureLayer` goes inside it.
 */
export function useSharedLabelFit({
  labels,
  barEndInset,
  labelInset,
  languageFontClass,
}: {
  readonly labels: readonly string[];
  /** Room the bar keeps at its end, outside its options. */
  readonly barEndInset: number;
  readonly labelInset: number;
  readonly languageFontClass: string;
}): {
  readonly fit: SegmentLabelFit;
  readonly barRef: RefObject<View | null>;
  readonly onBarLayout: (event: LayoutChangeEvent) => void;
  readonly measureLayer: JSX.Element;
} {
  const { fontScale } = useWindowDimensions();
  const barRef = useRef<View>(null);
  const textRefs = useRef<Partial<Record<string, Text>>>({});
  const [barWidth, setBarWidth] = useState(0);
  const [textWidths, setTextWidths] = useState<Readonly<Record<string, number>>>({});
  // One string, so the measure runs again only when a label really changes.
  const labelsKey = labels.join(LABEL_SEPARATOR);
  const measuredTexts = useMemo(
    () =>
      labelsKey
        .split(LABEL_SEPARATOR)
        .flatMap(labelAndWords)
        .filter((text, index, all) => all.indexOf(text) === index),
    [labelsKey],
  );

  useLayoutEffect(() => {
    barRef.current?.measure((_x, _y, width) => setBarWidth(width));
    setTextWidths({});
    for (const text of measuredTexts) {
      textRefs.current[text]?.measure((_x, _y, width) =>
        setTextWidths((current) => ({ ...current, [text]: width })),
      );
    }
  }, [measuredTexts, languageFontClass, fontScale]);

  const onBarLayout = useCallback(
    (event: LayoutChangeEvent) => setBarWidth(event.nativeEvent.layout.width),
    [],
  );

  const fit = useMemo(() => {
    const labelList = labelsKey.split(LABEL_SEPARATOR);
    if (measuredTexts.some((text) => textWidths[text] === undefined)) return UNMEASURED_LABEL_FIT;
    const widthOf = (text: string) => textWidths[text] ?? 0;
    const slotWidth = (barWidth - barEndInset) / labelList.length - labelInset;
    return segmentLabelFit(
      slotWidth,
      labelList.map((label) => ({
        width: widthOf(label),
        longestWordWidth: Math.max(...labelAndWords(label).map(widthOf)),
      })),
      LABEL_MIN_SCALE,
    );
  }, [barEndInset, barWidth, labelInset, labelsKey, measuredTexts, textWidths]);

  const measureLayer = (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={styles.measureLayer}
    >
      {measuredTexts.map((text) => (
        <Text
          key={text}
          ref={(node) => {
            if (node === null) delete textRefs.current[text];
            else textRefs.current[text] = node;
          }}
          numberOfLines={1}
          style={styles.measuredLabel}
          className={`font-bold ${languageFontClass}`}
        >
          {text}
        </Text>
      ))}
    </View>
  );
  return { fit, barRef, onBarLayout, measureLayer };
}
