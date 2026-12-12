import type { IconName } from '@/components/icons/icon';
import { RaisedIconCard } from '@/components/layout/raised-icon-card';
import { memo, useCallback } from 'react';

interface AttendanceOccurrenceRowProps {
  readonly id: string;
  /** Its activity's category icon on Avui; none on an activity's own page. */
  readonly icon?: IconName;
  readonly title: string;
  /** The line under the title: the time and place on Avui, the progress on an activity. */
  readonly detail: string;
  readonly accessibilityLabel: string;
  readonly languageFontClass: string;
  readonly onOpen: (id: string) => void;
}

/** One session that opens its attendance sheet: on Avui and on an activity's page (RAPP-1064). */
export const AttendanceOccurrenceRow = memo(function AttendanceOccurrenceRow({
  id,
  icon,
  title,
  detail,
  accessibilityLabel,
  languageFontClass,
  onOpen,
}: AttendanceOccurrenceRowProps) {
  const handleOpen = useCallback(() => onOpen(id), [id, onOpen]);

  return (
    <RaisedIconCard
      testID={`attendance-occurrence-${id}`}
      icon={icon}
      title={title}
      detail={detail}
      accessibilityLabel={accessibilityLabel}
      languageFontClass={languageFontClass}
      onOpen={handleOpen}
    />
  );
});
