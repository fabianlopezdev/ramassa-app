import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { SelectionChoiceSurface } from '@/components/forms/selection-choice-surface';
import { Icon, type IconName, type IconWeight } from '@/components/icons/icon';
import { RaisedSurfaceEdge, raisedSurfaceWrapperStyle } from '@/components/layout/raised-surface';
import { PressableScale } from '@/components/motion/pressable-scale';
import type { AttendanceSyncState } from '@/lib/attendance';
import {
  ATTENDANCE_CARD_BUTTON_GAP,
  ATTENDANCE_LINE_END_PADDING,
  ATTENDANCE_RING_SIZE,
  ATTENDANCE_ROW_INSET,
  ATTENDANCE_TEXT_START,
  attendanceRowSizes,
} from '@/lib/attendance-row-sizes';
import { continuousCorners } from '@/lib/continuous-corners';
import { memo, useCallback, useMemo } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import type { AttendanceStatus } from '@ramassa/shared/attendance';
import type { AppErrorCode } from '@ramassa/shared/errors';
import { tokens } from '@ramassa/shared/tokens';

// An empty ring while nobody is marked; a filled two-tone mark once she is.
// Shared with her own history on La meva assistència (RAPP-896).
export const attendanceStatusIcons: Record<
  AttendanceStatus | 'unmarked',
  { readonly name: IconName; readonly weight: IconWeight }
> = {
  unmarked: { name: 'circle', weight: 'linear' },
  present: { name: 'check-circle', weight: 'boldDuotone' },
  absent: { name: 'close-circle', weight: 'boldDuotone' },
  excused: { name: 'question-circle', weight: 'boldDuotone' },
};

// Her card, from a separate control beside the row (RAPP-799).

export const attendanceStatusColors: Record<AttendanceStatus | 'unmarked', string> = {
  unmarked: tokens.colors.neutral[500],
  present: tokens.colors.success,
  absent: tokens.colors.error,
  excused: tokens.colors.warning,
};

export function attendanceStatusKey(status: AttendanceStatus | null) {
  if (status === null) return 'statusUnmarked' as const;
  if (status === 'present') return 'statusPresent' as const;
  if (status === 'absent') return 'statusAbsent' as const;
  return 'statusExcused' as const;
}

export function attendanceSyncKey(state: AttendanceSyncState, rejection: AppErrorCode | null) {
  if (state === 'pending') return 'syncPending' as const;
  if (state === 'retrying') return 'syncRetrying' as const;
  if (state === 'rejected') {
    return rejection === 'AUTH-3' ? ('syncRejectedPermission' as const) : ('syncRejected' as const);
  }
  return 'syncSynced' as const;
}

/**
 * The sync state as a small mark beside her mark's words (RAPP-1065), so no
 * sentence wraps and moves the card; the screen reader hears it in words.
 */
const attendanceSyncIcons: Record<
  AttendanceSyncState,
  { readonly name: IconName; readonly color: string } | null
> = {
  synced: null,
  pending: { name: 'clock', color: tokens.colors.neutral[600] },
  retrying: { name: 'clock', color: tokens.colors.neutral[600] },
  rejected: { name: 'close-circle', color: tokens.colors.error },
};

interface AttendanceRowProps {
  readonly playerId: string;
  readonly name: string;
  readonly status: AttendanceStatus | null;
  readonly markedAt: string | null;
  readonly syncState: AttendanceSyncState;
  readonly accessibilityLabel: string;
  readonly statusLabel: string;
  readonly syncLabel: string;
  readonly languageFontClass: string;
  /** Shown only for a refused mark (RAPP-237). */
  readonly retryLabel: string;
  readonly discardLabel: string;
  readonly onRetry: (playerId: string) => void;
  readonly onDiscard: (playerId: string) => void;
  /** Present only for a reader who may open participant cards. */
  readonly onOpenCard?: (playerId: string) => void;
  readonly openCardLabel: string;
  readonly onMark: (
    playerId: string,
    status: AttendanceStatus | null,
    markedAt: string | null,
  ) => void;
  /** After Present, punctual or not (RAPP-1032); `null` while nothing is said. */
  readonly punctual: boolean | null;
  readonly punctualLabel: string;
  readonly notPunctualLabel: string;
  /** The screen reader's name for the two punctuality choices of this row. */
  readonly punctualityGroupLabel: string;
  readonly onMarkPunctual: (
    playerId: string,
    punctual: boolean | null,
    markedAt: string | null,
  ) => void;
}

/**
 * One player on the sheet (RAPP-1065): one card, edge to edge, of two lines
 * that keep one height in every state.
 * - Line 1: her mark's ring and her name on one line, then a small button to
 *   her card.
 * - Line 2: her mark in words under her name, with a small clock while it
 *   waits to sync. Once she is Present, the two punctuality choices sit at the
 *   end of it, ending where the card button ends.
 * A tap on either line's words changes the mark. Each line is one tap target
 * of the 44 point line height, so the card is two targets and its border tall.
 * The sizes and touch areas come from `attendanceRowSizes`, which is tested.
 */
const lineEnd = { paddingEnd: ATTENDANCE_LINE_END_PADDING, gap: ATTENDANCE_CARD_BUTTON_GAP };

export const AttendanceRow = memo(function AttendanceRow({
  playerId,
  name,
  status,
  markedAt,
  syncState,
  accessibilityLabel,
  statusLabel,
  syncLabel,
  languageFontClass,
  retryLabel,
  discardLabel,
  onRetry,
  onDiscard,
  onOpenCard,
  openCardLabel,
  onMark,
  punctual,
  punctualLabel,
  notPunctualLabel,
  punctualityGroupLabel,
  onMarkPunctual,
}: AttendanceRowProps) {
  const { fontScale } = useWindowDimensions();
  const sizes = useMemo(() => {
    const row = attendanceRowSizes(fontScale);
    const line = { height: row.lineHeight, minHeight: row.lineHeight };
    return {
      ...row,
      // The ring starts at the card's padding and her name after it.
      nameLine: { ...line, paddingStart: ATTENDANCE_ROW_INSET, gap: ATTENDANCE_CARD_BUTTON_GAP },
      // Her mark's words start where her name starts.
      statusLine: { ...line, paddingStart: ATTENDANCE_TEXT_START },
      punctualityFace: { ...continuousCorners, height: row.punctualityFaceHeight },
    };
  }, [fontScale]);
  const handlePress = useCallback(
    () => onMark(playerId, status, markedAt),
    [markedAt, onMark, playerId, status],
  );
  const handleRetry = useCallback(() => onRetry(playerId), [onRetry, playerId]);
  const handleDiscard = useCallback(() => onDiscard(playerId), [onDiscard, playerId]);
  const handleOpenCard = useCallback(() => onOpenCard?.(playerId), [onOpenCard, playerId]);
  // A second tap on the chosen one takes the choice back.
  const handlePunctual = useCallback(
    () => onMarkPunctual(playerId, punctual === true ? null : true, markedAt),
    [markedAt, onMarkPunctual, playerId, punctual],
  );
  const handleNotPunctual = useCallback(
    () => onMarkPunctual(playerId, punctual === false ? null : false, markedAt),
    [markedAt, onMarkPunctual, playerId, punctual],
  );
  const visualStatus = status ?? 'unmarked';
  const isPresent = status === 'present';
  const syncIcon = attendanceSyncIcons[syncState];
  // The screen reader hears the sync state with the mark, on the first line.
  const markLabel =
    syncState === 'synced' ? accessibilityLabel : `${accessibilityLabel}. ${syncLabel}`;

  return (
    <View className="gap-sm px-lg pb-xs">
      <View style={raisedSurfaceWrapperStyle} className="relative">
        <RaisedSurfaceEdge />
        {/*
          The face's border is drawn over the lines, so each line's tap target
          runs to the face's edge and the face is two targets tall.
        */}
        <View style={continuousCorners} className="overflow-hidden rounded-lg bg-white">
          <View style={lineEnd} className="flex-row items-center">
            <PressableScale
              testID={`attendance-player-${playerId}`}
              accessibilityRole="button"
              accessibilityLabel={markLabel}
              onPress={handlePress}
              haptic="selection"
              style={sizes.nameLine}
              className="flex-1 flex-row items-center"
            >
              <Icon
                name={attendanceStatusIcons[visualStatus].name}
                weight={attendanceStatusIcons[visualStatus].weight}
                size={ATTENDANCE_RING_SIZE}
                color={attendanceStatusColors[visualStatus]}
              />
              <Text
                numberOfLines={1}
                className={`flex-1 text-start text-md font-bold text-neutral-900 ${languageFontClass}`}
              >
                {name}
              </Text>
            </PressableScale>
            {onOpenCard === undefined ? null : (
              <RaisedActionButton
                testID={`attendance-open-card-${playerId}`}
                label={openCardLabel}
                icon="id-card"
                isLabelHidden
                hitSlop={sizes.cardButtonHitSlop}
                onPress={handleOpenCard}
              />
            )}
          </View>
          <View style={lineEnd} className="flex-row items-center">
            {/* The same tap as the first line; the screen reader has it there already. */}
            <View
              className="flex-1"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <PressableScale
                testID={`attendance-status-line-${playerId}`}
                accessibilityLabel={markLabel}
                onPress={handlePress}
                haptic="selection"
                style={sizes.statusLine}
                className="flex-row items-center gap-xs"
              >
                <Text
                  testID={`attendance-status-${playerId}-${visualStatus}`}
                  numberOfLines={1}
                  className={`shrink text-start text-sm font-semibold text-neutral-800 ${languageFontClass}`}
                >
                  {statusLabel}
                </Text>
                {syncIcon === null ? null : (
                  <View testID={`attendance-sync-${playerId}-${syncState}`}>
                    <Icon
                      name={syncIcon.name}
                      weight="linear"
                      size={tokens.fontSize.md}
                      color={syncIcon.color}
                    />
                  </View>
                )}
              </PressableScale>
            </View>
            {/* Punctuality after Present (RAPP-1032): two choices, none chosen at first. */}
            {isPresent ? (
              <View
                testID={`attendance-punctuality-${playerId}`}
                accessibilityRole="radiogroup"
                accessibilityLabel={punctualityGroupLabel}
                className="flex-row items-center gap-sm"
              >
                <SelectionChoiceSurface
                  testID={`attendance-punctual-${playerId}`}
                  label={`${punctualLabel}: ${name}`}
                  accessibilityRole="radio"
                  isSelected={punctual === true}
                  onPress={handlePunctual}
                  paddingClassName="px-sm"
                  rowStyle={sizes.punctualityFace}
                  hitSlop={sizes.punctualityHitSlop}
                  contentClassName="items-center justify-center"
                >
                  <Text
                    numberOfLines={1}
                    className={`text-center text-sm font-semibold text-neutral-900 ${languageFontClass}`}
                  >
                    {punctualLabel}
                  </Text>
                </SelectionChoiceSurface>
                <SelectionChoiceSurface
                  testID={`attendance-not-punctual-${playerId}`}
                  label={`${notPunctualLabel}: ${name}`}
                  accessibilityRole="radio"
                  isSelected={punctual === false}
                  onPress={handleNotPunctual}
                  paddingClassName="px-sm"
                  rowStyle={sizes.punctualityFace}
                  hitSlop={sizes.punctualityHitSlop}
                  contentClassName="items-center justify-center"
                >
                  <Text
                    numberOfLines={1}
                    className={`text-center text-sm font-semibold text-neutral-900 ${languageFontClass}`}
                  >
                    {notPunctualLabel}
                  </Text>
                </SelectionChoiceSurface>
              </View>
            ) : null}
          </View>
          <View
            pointerEvents="none"
            accessible={false}
            style={continuousCorners}
            className="absolute inset-0 rounded-lg border border-primary"
          />
        </View>
      </View>
      {syncState === 'rejected' ? (
        // Outside the row's pressable: a tap on the row cycles the status, and
        // these two act on the refused change itself.
        <View
          testID={`attendance-rejected-${playerId}`}
          className="flex-row flex-wrap items-center gap-sm"
        >
          <RaisedActionButton
            testID={`attendance-retry-${playerId}`}
            label={retryLabel}
            accessibilityLabel={`${retryLabel}: ${name}`}
            onPress={handleRetry}
          />
          <PressableScale
            testID={`attendance-discard-${playerId}`}
            accessibilityRole="button"
            accessibilityLabel={`${discardLabel}: ${name}`}
            onPress={handleDiscard}
            haptic="selection"
            className="min-h-recommended justify-center px-md"
          >
            <Text className={`text-sm font-medium text-neutral-700 ${languageFontClass}`}>
              {discardLabel}
            </Text>
          </PressableScale>
        </View>
      ) : null}
    </View>
  );
});
