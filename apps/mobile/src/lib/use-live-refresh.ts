import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

/** How often an open screen asks again while she reads it. */
export const LIVE_REFRESH_MS = 15_000;

/**
 * A screen that shows what l'equip tècnic publishes asks again when it opens,
 * when she comes back to it, when the app returns to the front, and every few
 * seconds while it is on view (RAPP-1013). Nothing runs while the screen is
 * hidden or the app is in the background. `false` keeps only the first three,
 * for a screen whose query has its own interval.
 */
export function useLiveRefresh(
  refresh: () => unknown,
  intervalMs: number | false = LIVE_REFRESH_MS,
): void {
  const isFocused = useIsFocused();
  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );
  useEffect(() => {
    if (!isFocused) return undefined;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    const timer =
      intervalMs === false
        ? null
        : setInterval(() => {
            if (AppState.currentState === 'active') void refresh();
          }, intervalMs);
    return () => {
      appState.remove();
      if (timer !== null) clearInterval(timer);
    };
  }, [intervalMs, isFocused, refresh]);
}
