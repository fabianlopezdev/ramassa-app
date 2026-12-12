import { describe, expect, test } from 'bun:test';
import type { PermissionCode } from '@ramassa/shared/permissions';
import { designRoleLanding, designRoleRedirect } from './design-role-access';

const held = (...codes: PermissionCode[]) => new Set<PermissionCode>(codes);
const DESIGN = held('onboarding.design', 'test_players.manage');
const PLAYER_ID = '5eed0000-0000-4000-8000-000000000096';

describe('the onboarding design role reaches its two areas only (RAPP-615)', () => {
  test('the onboarding settings and the test players stay open', () => {
    for (const path of [
      '/onboarding',
      '/participants',
      '/participants/',
      '/participants/new',
      `/participants/${PLAYER_ID}`,
      '/account',
      // Dades de les jugadores (RAPP-650, its own page since RAPP-654).
      '/profile-layout',
      // Textos legals (RAPP-694), forwarding to the legal forms (RAPP-696).
      '/legal',
      '/forms/authorization',
      '/forms/authorization/document',
      '/forms/terms',
      '/forms/terms/terms-intro',
      // Condicions legals, every legal form (RAPP-771).
      '/forms/legal',
      // The forms the team creates (RAPP-700).
      '/forms/custom',
      '/forms/custom/5eed0000-0000-4000-8100-000000000001',
      '/forms/custom/5eed0000-0000-4000-8100-000000000001/screens/5eed0000-0000-4000-8101-000000000001',
      // Enquestes, the surveys' list (RAPP-929).
      '/surveys',
      // The suggestions form and its screens (RAPP-939).
      '/forms/feedback',
      '/forms/feedback/screens/5eed0000-0000-4000-8101-000000000001',
      // The mentoring form and its screens (RAPP-940).
      '/forms/mentoring',
      '/forms/mentoring/screens/5eed0000-0000-4000-8101-000000000001',
      // The incident form and its screens (RAPP-973).
      '/forms/incidents',
      '/forms/incidents/screens/5eed0000-0000-4000-8101-000000000001',
    ]) {
      expect(designRoleRedirect(path, DESIGN)).toBeNull();
    }
  });

  test('every other admin URL goes back to the onboarding', () => {
    for (const path of [
      '/dashboard',
      // Settings is no longer hers (RAPP-654).
      '/settings',
      '/settings/elsewhere',
      '/profile-layout/elsewhere',
      '/legal/elsewhere',
      '/forms',
      '/forms/authorizations',
      // The entities and the referrals they sent are not hers (RAPP-965).
      '/entities',
      '/entities/referral-forms',
      // Formulari de les entitats, while the entities wait (RAPP-997).
      '/entities/referral-form',
      '/entities/referral-form/screens/5eed0000-0000-4000-8101-000000000001',
      // The suggestions themselves are not hers (RAPP-939).
      '/feedback',
      '/forms/feedbacks',
      // Nor the mentoring requests (RAPP-940).
      '/mentoring',
      '/forms/mentorings',
      // Nor the incidents players report (RAPP-973).
      '/incidents',
      '/team',
      // Nor the internal documents (RAPP-1004).
      '/documents',
      '/data',
      '/content',
      '/messages',
      '/participants/invites',
      '/participants/referrals',
      '/participants/deletion-requests',
      '/participants/season',
      '/participants/walk-ins',
      '/photo-handoff/abc',
      '/somewhere-new',
      // The surveys made before the form engine are not hers (RAPP-929).
      '/surveys/archive',
    ]) {
      expect(designRoleRedirect(path, DESIGN)).toBe('/onboarding');
    }
  });

  test('each half of the pair opens only its own area', () => {
    const testPlayersOnly = held('test_players.manage');
    expect(designRoleRedirect('/onboarding', testPlayersOnly)).toBe('/participants');
    expect(designRoleRedirect('/profile-layout', testPlayersOnly)).toBe('/participants');
    expect(designRoleRedirect('/participants/new', testPlayersOnly)).toBeNull();
    const onboardingOnly = held('onboarding.design');
    expect(designRoleRedirect('/participants', onboardingOnly)).toBe('/onboarding');
    expect(designRoleRedirect('/onboarding', onboardingOnly)).toBeNull();
  });

  test('anyone with another job keeps the admin as it was', () => {
    expect(
      designRoleRedirect('/dashboard', held('onboarding.design', 'participants.view')),
    ).toBeNull();
    expect(designRoleRedirect('/settings', held('settings.organization'))).toBeNull();
    expect(designRoleRedirect('/dashboard', held())).toBeNull();
  });

  test('the landing is the onboarding, or the test players without it', () => {
    expect(designRoleLanding(DESIGN)).toBe('/onboarding');
    expect(designRoleLanding(held('test_players.manage'))).toBe('/participants');
  });
});

describe('an outside mentor reaches her mentoring requests only (RAPP-1045)', () => {
  const MENTOR = held('mentoring.manage_assigned');

  test('the Mentoria list and her account stay open', () => {
    for (const path of ['/mentoring', '/mentoring/', '/account']) {
      expect(designRoleRedirect(path, MENTOR)).toBeNull();
    }
  });

  test('every other admin URL goes to Mentoria, the form players fill in included', () => {
    for (const path of [
      '/',
      '/dashboard',
      '/participants',
      `/participants/${PLAYER_ID}`,
      '/messages',
      '/incidents',
      '/feedback',
      '/forms/mentoring',
      '/forms/mentoring/screens/5eed0000-0000-4000-8101-000000000001',
      '/onboarding',
      '/settings',
      '/team',
      '/mentoring/elsewhere',
    ]) {
      expect(designRoleRedirect(path, MENTOR)).toBe('/mentoring');
    }
    expect(designRoleLanding(MENTOR)).toBe('/mentoring');
  });

  test('a coordinator, or a mentor with another job, keeps the admin as it was', () => {
    expect(designRoleRedirect('/dashboard', held('mentoring.manage'))).toBeNull();
    expect(
      designRoleRedirect('/dashboard', held('mentoring.manage_assigned', 'attendance.mark')),
    ).toBeNull();
  });
});
