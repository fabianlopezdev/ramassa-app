import { describe, expect, test } from 'bun:test';
import type { PermissionCode } from './catalog';
import {
  canAssignMentoring,
  canHandleMentoring,
  isLimitedToAssignedMentoring,
  readsNoRealPlayer,
} from './mentoring-access';

const held = (...codes: PermissionCode[]) => new Set<PermissionCode>(codes);

describe('who handles mentoring requests (RAPP-1045)', () => {
  test('a coordinator and a mentor both open the queue; nobody else does', () => {
    expect(canHandleMentoring(held('mentoring.manage'))).toBe(true);
    expect(canHandleMentoring(held('mentoring.manage_assigned'))).toBe(true);
    expect(canHandleMentoring(held('participants.view', 'messages.inbox'))).toBe(false);
    expect(canHandleMentoring(held())).toBe(false);
  });

  test('only a coordinator assigns a request', () => {
    expect(canAssignMentoring(held('mentoring.manage'))).toBe(true);
    expect(canAssignMentoring(held('mentoring.manage_assigned'))).toBe(false);
  });

  test('a mentor is limited only while the narrow permission is all she holds', () => {
    expect(isLimitedToAssignedMentoring(held('mentoring.manage_assigned'))).toBe(true);
    expect(isLimitedToAssignedMentoring(held('mentoring.manage_assigned', 'messages.inbox'))).toBe(
      false,
    );
    expect(isLimitedToAssignedMentoring(held('mentoring.manage'))).toBe(false);
    expect(isLimitedToAssignedMentoring(held())).toBe(false);
  });

  test('the narrow profiles read no real player, as the database says', () => {
    expect(readsNoRealPlayer(held('mentoring.manage_assigned'))).toBe(true);
    expect(readsNoRealPlayer(held('onboarding.design', 'test_players.manage'))).toBe(true);
    expect(readsNoRealPlayer(held('mentoring.manage_assigned', 'test_players.manage'))).toBe(true);
    expect(readsNoRealPlayer(held('mentoring.manage_assigned', 'participants.view'))).toBe(false);
    expect(readsNoRealPlayer(held('mentoring.manage'))).toBe(false);
    expect(readsNoRealPlayer(held())).toBe(false);
  });
});
