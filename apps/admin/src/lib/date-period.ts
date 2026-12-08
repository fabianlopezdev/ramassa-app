/**
 * Date filters that apply as she types (RAPP-993, RAPP-1003): a date field
 * reports every keystroke, and while a year is typed digit by digit the
 * browser reports 0002, 0020, 0202 as full dates. A period applies only when
 * its dates are complete and the start is not after the end. The Tauler and
 * the audit filters of Dades share these rules.
 */

const COMPLETE_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The club's data starts long after 2000, so a smaller year is one still being typed. */
export const FIRST_USABLE_YEAR = 2000;

/** A whole date (YYYY-MM-DD) whose year is no longer being typed. */
export function isCompleteDate(value: string): boolean {
  return COMPLETE_DATE.test(value) && Number(value.slice(0, 4)) >= FIRST_USABLE_YEAR;
}

/** Both dates complete and the start not after the end. */
export function isUsablePeriod(startDate: string, endDate: string): boolean {
  return isCompleteDate(startDate) && isCompleteDate(endDate) && startDate <= endDate;
}

/** Both dates complete and the start after the end: the end field is marked invalid. */
export function isReversedPeriod(startDate: string, endDate: string): boolean {
  return isCompleteDate(startDate) && isCompleteDate(endDate) && startDate > endDate;
}

/**
 * A period whose ends may be left empty (no bound): each end is empty or
 * complete, and the start is not after the end.
 */
export function isUsableOpenPeriod(startDate: string, endDate: string): boolean {
  const isOpenOrComplete = (value: string) => value === '' || isCompleteDate(value);
  return (
    isOpenOrComplete(startDate) &&
    isOpenOrComplete(endDate) &&
    !isReversedPeriod(startDate, endDate)
  );
}
