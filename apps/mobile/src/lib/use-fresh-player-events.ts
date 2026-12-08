import { usePlayerEvents } from '@/lib/player-events';
import { useLiveRefresh } from '@/lib/use-live-refresh';
import { useIsFocused } from 'expo-router';

/** How often an open activity asks for its places again. */
const EVENT_PLACES_REFRESH_MS = 15_000;

/**
 * The player's activities for a screen where the places left decide what she
 * can do (RAPP-883). The list is asked for again when the screen opens, when
 * she comes back to it, when the app returns to the front, and every few
 * seconds while she reads, so "Activitat plena" is on the screen before she
 * taps. The timer is the query's own; the rest is the shared live refresh
 * (RAPP-1013).
 */
export function useFreshPlayerEvents() {
  const isFocused = useIsFocused();
  const query = usePlayerEvents({
    refetchInterval: isFocused ? EVENT_PLACES_REFRESH_MS : false,
  });
  useLiveRefresh(query.refetch, false);
  return query;
}
