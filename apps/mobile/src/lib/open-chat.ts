/**
 * Whether her chat with the team is the screen in front right now (RAPP-1019).
 * Held in memory only: the notification handler reads it to keep a chat push
 * silent while the message already shows in the open thread.
 */
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState } from 'react-native';

let openOwnChatScreens = 0;

/** True while her chat screen is focused and the app is in the foreground. */
export function isOwnChatOpen(): boolean {
  return openOwnChatScreens > 0;
}

/**
 * Marks her chat as open while the calling screen has focus and the app is
 * active. Losing focus, unmounting or leaving the app clears it.
 */
export function useOwnChatOpenWhileFocused(): void {
  useFocusEffect(
    useCallback(() => {
      let isCounted = false;
      const sync = (isActive: boolean) => {
        if (isActive === isCounted) return;
        isCounted = isActive;
        openOwnChatScreens += isActive ? 1 : -1;
      };
      sync(AppState.currentState === 'active');
      const subscription = AppState.addEventListener('change', (state) => {
        sync(state === 'active');
      });
      return () => {
        subscription.remove();
        sync(false);
      };
    }, []),
  );
}
