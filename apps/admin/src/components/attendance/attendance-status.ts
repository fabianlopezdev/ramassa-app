import type { AttendanceStatus } from '@ramassa/shared/attendance';

/** The catalog key of a mark's word, shared by the session page and its list. */
export function attendanceStatusKey(status: AttendanceStatus) {
  if (status === 'present') return 'statusPresent' as const;
  return status === 'absent' ? ('statusAbsent' as const) : ('statusExcused' as const);
}
