import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { useEffect } from 'react';

type AppStateListener = (state: string) => void;
let appState = 'active';
const appStateListeners = new Set<AppStateListener>();
let isFocused = true;

mock.module('react-native', () => ({
  AppState: {
    get currentState() {
      return appState;
    },
    addEventListener: (_event: 'change', listener: AppStateListener) => {
      appStateListeners.add(listener);
      return { remove: () => appStateListeners.delete(listener) };
    },
  },
}));
// The real hook runs its effect while the screen is focused and cleans it up on blur.
mock.module('expo-router', () => ({
  useFocusEffect: (effect: () => undefined | (() => void)) => {
    useEffect(() => (isFocused ? effect() : undefined), [effect]);
  },
}));
const { isOwnChatOpen, useOwnChatOpenWhileFocused } = await import('./open-chat');

const moveAppTo = (state: string) => {
  appState = state;
  for (const listener of appStateListeners) listener(state);
};

afterEach(cleanup);
beforeEach(() => {
  appState = 'active';
  isFocused = true;
});

test('her chat counts as open while focused in the foreground, and closes on unmount', () => {
  expect(isOwnChatOpen()).toBe(false);
  const { unmount } = renderHook(() => useOwnChatOpenWhileFocused());
  expect(isOwnChatOpen()).toBe(true);
  unmount();
  expect(isOwnChatOpen()).toBe(false);
});

test('leaving the app closes it and coming back opens it again', () => {
  const { unmount } = renderHook(() => useOwnChatOpenWhileFocused());
  moveAppTo('background');
  expect(isOwnChatOpen()).toBe(false);
  moveAppTo('active');
  expect(isOwnChatOpen()).toBe(true);
  unmount();
  expect(isOwnChatOpen()).toBe(false);
});

test('a chat screen that is not focused does not count as open', () => {
  isFocused = false;
  const { unmount } = renderHook(() => useOwnChatOpenWhileFocused());
  expect(isOwnChatOpen()).toBe(false);
  unmount();
});

test('a chat that mounts while the app is in the background opens when the app returns', () => {
  appState = 'background';
  const { unmount } = renderHook(() => useOwnChatOpenWhileFocused());
  expect(isOwnChatOpen()).toBe(false);
  moveAppTo('active');
  expect(isOwnChatOpen()).toBe(true);
  unmount();
  expect(isOwnChatOpen()).toBe(false);
});
