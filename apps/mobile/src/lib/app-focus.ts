import { focusManager } from '@tanstack/react-query';
import { AppState, Platform } from 'react-native';

/**
 * React Query learns that the app is in front again, so every stale query of a
 * mounted screen asks again when she comes back (TanStack React Native guide,
 * RAPP-1013). The browser feeds the web build through its own focus events.
 *
 * `react-native` is imported statically on purpose: loading it on demand is the
 * RAPP-904 trap described in `app-foreground.ts`.
 */
export function configureAppFocus(): () => void {
  if (Platform.OS === 'web') return () => undefined;
  const subscription = AppState.addEventListener('change', (status) => {
    focusManager.setFocused(status === 'active');
  });
  return () => subscription.remove();
}
