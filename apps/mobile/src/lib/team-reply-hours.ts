/**
 * Her chat always says that a person of l'equip tècnic answers and when
 * (RAPP-1043). Outside those hours it also says that she can write now and
 * gets an answer within them (RAPP-971).
 */
import { useEffect, useState } from 'react';
import { isWithinTeamReplyHours } from '@ramassa/shared/messaging';

/** How often an open chat checks the clock, so the line appears at 17:00 without leaving. */
const RECHECK_MS = 60_000;

/** True while the team is outside its reply hours. */
export function useOutsideTeamReplyHours(): boolean {
  const [isOutside, setIsOutside] = useState(() => !isWithinTeamReplyHours(new Date()));
  useEffect(() => {
    const recheck = setInterval(() => {
      setIsOutside(!isWithinTeamReplyHours(new Date()));
    }, RECHECK_MS);
    return () => clearInterval(recheck);
  }, []);
  return isOutside;
}
