import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'bun:test';

const adminRoot = fileURLToPath(new URL('../', import.meta.url));
const readAdminSource = (path: string) => readFile(`${adminRoot}${path}`, 'utf8');

test('the staff forum route loads the moderation queue and categories in parallel', async () => {
  const source = await readAdminSource('routes/_staff.forum.tsx');
  expect(source).toContain('ssr: false');
  expect(source).toContain('Promise.all');
  expect(source).toContain('fetchForumModerationQueue');
  expect(source).toContain('fetchForumCategories');
});

test('the queue exposes every required staff moderation action', async () => {
  const source = await readAdminSource('components/forum/forum-moderation.tsx');
  for (const action of ['dismiss', 'hide', 'delete'] as const) {
    expect(source).toContain(`'${action}'`);
  }
  expect(source).toContain('contactForumAuthor');
  expect(source).toContain('setForumPostPinned');
  expect(source).toContain('setForumPostCategory');
  expect(source).toContain('ForumCategoryManager');
});

test('a forum category picks its colour from the shared section palette (RAPP-893)', async () => {
  const source = await readAdminSource('components/forum/forum-moderation.tsx');
  expect(source).toContain('<CategoryColorSelect');
  expect(source).toContain('choices={SECTION_COLOR_CHOICES}');
  expect(source).toContain("const FORUM_CATEGORY_NO_COLOR = 'neutral'");
  expect(source).toContain('noneValue={FORUM_CATEGORY_NO_COLOR}');
  expect(source).toContain('color: FORUM_CATEGORY_NO_COLOR,');
  expect(source).not.toContain("label={t('categoryColor')}");
});

test('the participant page exposes the forum posting toggle in the Estat section (RAPP-995)', async () => {
  const source = await readAdminSource('components/participants/participant-detail.tsx');
  expect(source).toContain('setForumPostingDisabled');
  const section = await readAdminSource('components/participants/participant-status-section.tsx');
  expect(section).toContain('forumPostingDisableAction');
  expect(section).toContain('forumPostingEnableAction');
});

test('the staff forum route keeps the view and the open thread in the address (RAPP-1008)', async () => {
  const source = await readAdminSource('routes/_staff.forum.tsx');
  expect(source).toContain('validateSearch');
  expect(source).toContain('fetchForumPosts');
  expect(source).toContain('loaderDeps: ({ search }) => ({ post: search.post })');
});

test('the forum page switches between the posts and the reports (RAPP-1008)', async () => {
  const source = await readAdminSource('components/forum/forum-moderation.tsx');
  expect(source).toContain('TabsList');
  expect(source).toContain('ForumPostList');
});
