import { describe, expect, test } from 'bun:test';
import { foregroundNotificationBehavior } from './push-presentation';

const shown = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
} as const;

const silent = {
  shouldShowBanner: false,
  shouldShowList: false,
  shouldPlaySound: false,
  shouldSetBadge: false,
} as const;

const chatPush = { contentType: 'message', contentId: '9f0c2d5e-1a2b-4c3d-8e4f-5a6b7c8d9e0f' };

describe('a push received while the app is open (RAPP-1019)', () => {
  test('stays visible in the Android drop-down and notification list when no chat is open', () => {
    expect(foregroundNotificationBehavior(chatPush, false)).toEqual(shown);
  });

  test('a chat message is silent while her chat is open: no banner, no sound, no list entry', () => {
    expect(foregroundNotificationBehavior(chatPush, true)).toEqual(silent);
  });

  test('every other push still shows while her chat is open', () => {
    for (const contentType of ['announcement', 'event', 'custom_form', 'mentoring_update']) {
      expect(foregroundNotificationBehavior({ contentType, contentId: 'x' }, true)).toEqual(shown);
    }
  });

  test('a push without readable data shows as before', () => {
    expect(foregroundNotificationBehavior(null, true)).toEqual(shown);
    expect(foregroundNotificationBehavior(undefined, true)).toEqual(shown);
    expect(foregroundNotificationBehavior('message', true)).toEqual(shown);
  });
});
