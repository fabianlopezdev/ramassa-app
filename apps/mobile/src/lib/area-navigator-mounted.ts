/**
 * Whether the stack of the signed-in area, `(app)/_layout.tsx`, is mounted
 * (RAPP-1023). While it waits for her account type or her gates it renders a
 * spinner instead, and Expo Router builds the state of a stack that is not
 * mounted from the destination alone. A notification opened in that moment
 * became the only screen of the area, with no start screen under it to go back
 * to. The notification handler waits for this before it opens anything.
 */
import { useSyncExternalStore } from 'react';

let mounted = false;
const listeners = new Set<() => void>();

export function setAreaNavigatorMounted(isMounted: boolean): void {
  if (mounted === isMounted) return;
  mounted = isMounted;
  for (const listener of listeners) listener();
}

function isAreaNavigatorMounted(): boolean {
  return mounted;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True while the area's stack is on screen with its own screens. */
export function useAreaNavigatorMounted(): boolean {
  return useSyncExternalStore(subscribe, isAreaNavigatorMounted, isAreaNavigatorMounted);
}
