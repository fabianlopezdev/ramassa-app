import { RaisedActionButton } from '@/components/forms/raised-action-button';
import { SelectionChoiceSurface } from '@/components/forms/selection-choice-surface';
import { Icon, type IconName, type IconWeight } from '@/components/icons/icon';
import { PressableScale } from '@/components/motion/pressable-scale';
import type { AttendanceSyncState } from '@/lib/attendance';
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
 * One player on the sheet, in one line (RAPP-1065): her mark, the punctuality
 * choice and her card side by side, with the two punctuality buttons stacked.
 * The row is always as tall as those two buttons, marked or not, so a mark
 * never moves the list, and nothing under the row waits empty for them.
 */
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
  const punctualityChoiceStyle = useMemo(
    () => ({
      ...continuousCorners,
      // A whole tap target with the raised edge under the face.
      minHeight:
        tokens.tapTarget.min * Math.max(1, fontScale) - tokens.languageChoice.shadowBlockOffset,
    }),
    [fontScale],
  );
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
  const hasSyncLine = status !== null || syncState !== 'synced';

  return (
    <View className="gap-sm px-lg pb-sm">
      <View className="flex-row items-stretch gap-sm">
        <SelectionChoiceSurface
          testID={`attendance-player-${playerId}`}
          label={accessibilityLabel}
          onPress={handlePress}
          className="flex-1"
          paddingClassName="px-md"
          contentClassName="grow flex-row items-center gap-sm py-sm"
        >
          <Icon
            name={attendanceStatusIcons[visualStatus].name}
            weight={attendanceStatusIcons[visualStatus].weight}
            size={tokens.fontSize['2xl']}
            color={attendanceStatusColors[visualStatus]}
          />
          <View className="flex-1 gap-xs">
            <Text className={`text-start text-md font-bold text-neutral-900 ${languageFontClass}`}>
              {name}
            </Text>
            <Text
              testID={`attendance-status-${playerId}-${visualStatus}`}
              className={`text-start text-sm font-semibold text-neutral-800 ${languageFontClass}`}
            >
              {statusLabel}
            </Text>
            {/* The sync line keeps its place before the first mark, so the first mark moves nothing. */}
            <Text
              testID={hasSyncLine ? `attendance-sync-${playerId}-${syncState}` : undefined}
              accessibilityLiveRegion={hasSyncLine ? 'polite' : 'none'}
              accessibilityElementsHidden={!hasSyncLine}
              importantForAccessibility={hasSyncLine ? 'auto' : 'no-hide-descendants'}
              className={`text-start text-xs ${
                syncState === 'rejected' ? 'font-semibold text-error' : 'text-neutral-600'
              } ${hasSyncLine ? '' : 'opacity-0'} ${languageFontClass}`}
            >
              {syncLabel}
            </Text>
          </View>
        </SelectionChoiceSurface>
        {/*
          Punctuality after Present (RAPP-1032), stacked in its own column of
          the row. Every row keeps the column, so nothing moves when it
          appears: it is only hidden, and out of reach of touch and the screen
          reader, while the mark is not Present.
        */}
        <View
          testID={`attendance-punctuality-${playerId}`}
          accessibilityRole="radiogroup"
          accessibilityLabel={punctualityGroupLabel}
          className={`justify-center gap-xs ${isPresent ? '' : 'opacity-0'}`}
          pointerEvents={isPresent ? 'auto' : 'none'}
          accessibilityElementsHidden={!isPresent}
          importantForAccessibility={isPresent ? 'auto' : 'no-hide-descendants'}
        >
          <SelectionChoiceSurface
            testID={`attendance-punctual-${playerId}`}
            label={`${punctualLabel}: ${name}`}
            accessibilityRole="radio"
            isSelected={punctual === true}
            onPress={handlePunctual}
            paddingClassName="px-sm"
            rowStyle={punctualityChoiceStyle}
            contentClassName="items-center justify-center"
          >
            <Text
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
            rowStyle={punctualityChoiceStyle}
            contentClassName="items-center justify-center"
          >
            <Text
              className={`text-center text-sm font-semibold text-neutral-900 ${languageFontClass}`}
            >
              {notPunctualLabel}
            </Text>
          </SelectionChoiceSurface>
        </View>
        {onOpenCard === undefined ? null : (
          // Beside the row, outside its pressable: a tap on the row still cycles the mark.
          <SelectionChoiceSurface
            testID={`attendance-open-card-${playerId}`}
            label={openCardLabel}
            onPress={handleOpenCard}
            paddingClassName="px-md"
            contentClassName="grow items-center justify-center"
          >
            <Icon
              name="id-card"
              weight="boldDuotone"
              size={tokens.fontSize['2xl']}
              color={tokens.colors.primary.dark}
            />
          </SelectionChoiceSurface>
        )}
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
