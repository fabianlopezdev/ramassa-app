import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'bun:test';
import type { ActivityTarget } from './participant-activity-targets';

const mobileRoot = fileURLToPath(new URL('../', import.meta.url));
const readMobileSource = (path: string) => readFile(`${mobileRoot}${path}`, 'utf8');

/**
 * Every screen a row of her activity opens, and the team screen flag that lets
 * the reader open it. A row whose screen sat in the player's area alone sent a
 * team member back to her start screen (RAPP-1067).
 */
const TARGET_SCREENS: Readonly<
  Record<ActivityTarget, { readonly screen: string; readonly flag: string }>
> = {
  'attendance-sheet': { screen: 'attendance/[id]', flag: 'team.attendance' },
  conversation: { screen: 'messages/[conversationId]', flag: 'team.messages' },
  event: { screen: 'content-event/[id]', flag: 'team.events' },
  'feedback-inbox': { screen: 'team-feedback', flag: 'team.feedback' },
  'forum-post': { screen: 'forum/[id]', flag: 'team.forumModeration' },
  'mentoring-queue': { screen: 'team-mentoring', flag: 'team.mentoring' },
  'incident-queue': { screen: 'team-incidents', flag: 'team.incidents' },
};

/** The guard of the `Stack.Protected` that directly holds the screen. */
function guardOf(layout: string, screen: string): string {
  const at = layout.indexOf(`<Stack.Screen name="${screen}"`);
  expect(at).toBeGreaterThan(-1);
  const guards = [...layout.slice(0, at).matchAll(/<Stack\.Protected\s+guard=\{([^}]*)\}>/g)];
  const guard = guards.at(-1)?.[1];
  expect(guard).toBeDefined();
  return guard ?? '';
}

describe('a row of her activity opens a screen the team area holds', () => {
  test.each(Object.entries(TARGET_SCREENS))('%s', async (_target, { screen, flag }) => {
    const layout = await readMobileSource('app/(app)/_layout.tsx');
    const guard = guardOf(layout, screen);
    expect(guard).toContain(`isTeam && ${flag}`);
  });
});

describe('a team member reads a forum post without writing in it (RAPP-1067)', () => {
  test('the post screen is open to her app and to a forum moderator', async () => {
    const layout = await readMobileSource('app/(app)/_layout.tsx');
    expect(guardOf(layout, 'forum/[id]')).toBe(
      'isPlayerAppOpen || (isTeam && team.forumModeration)',
    );
    expect(guardOf(layout, 'forum/create')).toBe('isPlayerAppOpen');
  });

  test('the post screen offers her no reply, report, edit or seen mark', async () => {
    const source = await readMobileSource('app/(app)/forum/[id].tsx');
    expect(source).toContain("const isTeamReader = area === 'team';");
    expect(source).toContain('useOwnForumPostingStatus(!isTeamReader)');
    expect(source).toContain('useMarkForumPostSeen(isTeamReader ? undefined : post?.id)');
    expect(source).toMatch(/const isOwnPost =\s*!isTeamReader &&/);
    expect(source).toMatch(/const canReplyHere =\s*!isTeamReader &&/);
    expect(source).toContain('isTeamReader || reply.author_id === user?.id');
    expect(source).toContain('isTeamReader || isOwnPost ||');
    // "Vist per N de M", the shared piece of an avís and a story.
    expect(source).toContain('<SeenBy');
    expect(source).toContain('kind="forumPost"');
    // After the whole thread, as on an avís and a story: the thread line runs unbroken.
    expect(source).toMatch(/ListFooterComponent=\{\s*canSeeWhoOpened \?[\s\S]*?<SeenBy/);
    expect(source.match(/<SeenBy/g)).toHaveLength(1);
  });
});
