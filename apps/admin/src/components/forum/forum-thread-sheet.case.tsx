/**
 * The thread sheet on the dashboard (RAPP-1008): two levels of answers as
 * players read them, and "Respon" only for a holder of forum.moderate.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor, within } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { ForumPostRow, ForumReplyRow } from '@ramassa/shared/forum';
import type { SeenBy } from '@ramassa/shared/seen-by';

const realAuth = await import('@ramassa/shared/auth');
const realForum = await import('@ramassa/shared/forum');
const createForumReply = mock<(client: unknown, input: unknown) => Promise<string>>(
  async () => '00000000-0000-4000-8000-0000000000bb',
);
let permissions = new Set<string>(['forum.moderate']);

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
  adminClientEnv: {},
}));
mock.module('@/lib/person-cards', () => ({ usePersonCards: () => new Map() }));
mock.module('@ramassa/shared/auth', () => ({
  ...realAuth,
  useAuth: () => ({ session: { access_token: 'token' }, permissions }),
}));
mock.module('@ramassa/shared/forum', () => ({ ...realForum, createForumReply }));
mock.module('@tanstack/react-router', () => ({
  Link: ({ children }: { readonly children?: ReactNode }) => <a>{children}</a>,
  useNavigate: () => mock(async () => undefined),
  useRouter: () => ({ invalidate: mock(async () => undefined) }),
}));

const { ForumThreadSheet } = await import('./forum-thread-sheet');

const ORG = '00000000-0000-4000-8000-000000000000';
const POST = '00000000-0000-4000-8010-000000000001';
const post: ForumPostRow = {
  id: POST,
  org_id: ORG,
  category_id: '00000000-0000-4000-8000-000000000001',
  author_id: '00000000-0000-4000-8000-000000000011',
  author_first_name: 'Fatima',
  content: 'Hola a totes.',
  content_language: 'ca',
  translations: {},
  image_url: null,
  image_focus_x: null,
  image_focus_y: null,
  visibility: 'visible',
  is_pinned: false,
  reply_count: 3,
  created_at: '2026-12-09T08:00:00Z',
  updated_at: '2026-12-09T08:00:00Z',
};
function reply(
  id: string,
  minute: number,
  parent: string | null,
  visibility: ForumReplyRow['visibility'] = 'visible',
): ForumReplyRow {
  const at = `2026-12-09T09:${String(minute).padStart(2, '0')}:00Z`;
  return {
    id,
    org_id: ORG,
    post_id: POST,
    parent_reply_id: parent,
    author_id: '00000000-0000-4000-8000-000000000012',
    author_first_name: `Autora ${minute}`,
    content: `Resposta ${minute}`,
    content_language: 'ca',
    translations: {},
    visibility,
    created_at: at,
    updated_at: at,
  };
}
const FIRST = '00000000-0000-4000-8020-000000000001';
const SECOND = '00000000-0000-4000-8020-000000000002';
const HIDDEN = '00000000-0000-4000-8020-000000000003';
const replies = [reply(FIRST, 1, null), reply(SECOND, 2, FIRST), reply(HIDDEN, 3, null, 'hidden')];

function show(
  thread: {
    readonly post: ForumPostRow;
    readonly replies: readonly ForumReplyRow[];
    readonly seenBy: SeenBy | null;
  } = { post, replies, seenBy: null },
) {
  return render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <ForumThreadSheet thread={thread} categories={[]} />
    </I18nextProvider>,
  );
}

test('an answer to a second-level answer joins its first-level parent', async () => {
  const view = show();
  const second = within(view.getByTestId(`forum-thread-reply-${SECOND}`));
  fireEvent.click(second.getByRole('button', { name: 'Respon' }));
  fireEvent.change(view.getByLabelText('Responent a Autora 2'), {
    target: { value: 'Gràcies!' },
  });
  const submit = view
    .getAllByRole('button', { name: 'Respon' })
    .find((button) => button.getAttribute('type') === 'submit');
  fireEvent.click(submit!);
  await waitFor(() => expect(createForumReply).toHaveBeenCalledTimes(1));
  expect(createForumReply.mock.calls[0]?.[1]).toEqual({
    postId: POST,
    content: 'Gràcies!',
    parentReplyId: FIRST,
    contentLanguage: 'ca',
  });
  view.unmount();
});

test('a hidden answer is not shown', () => {
  const view = show();
  expect(view.queryByTestId(`forum-thread-reply-${HIDDEN}`)).toBeNull();
  expect(view.queryByText('Resposta 3')).toBeNull();
  view.unmount();
});

test('without forum.moderate nobody sees "Respon"', () => {
  permissions = new Set(['gallery.moderate']);
  const view = show();
  expect(view.queryAllByRole('button', { name: 'Respon' })).toHaveLength(0);
  view.unmount();
});

test('a post without answers says so, and a pinned post shows Destacada', () => {
  const view = show({ post: { ...post, is_pinned: true }, replies: [], seenBy: null });
  expect(view.getByTestId('forum-thread-no-replies').textContent).toBe(
    'Encara no hi ha cap resposta.',
  );
  expect(view.getByText('Destacada')).not.toBeNull();
  view.unmount();
});

test('a post with answers shows no empty text and no Destacada when not pinned', () => {
  const view = show();
  expect(view.queryByTestId('forum-thread-no-replies')).toBeNull();
  expect(view.queryByText('Destacada')).toBeNull();
  view.unmount();
});

test('a moderator sees how many opened the post, and nothing shows without the answer (RAPP-1059)', () => {
  const seenBy: SeenBy = {
    since: '2026-11-20T12:00:00+00:00',
    audienceCount: 12,
    seenCount: 7,
    notSeen: [],
  };
  const view = show({ post, replies, seenBy });
  expect(view.getByTestId('seen-by').textContent).toBe('Vist per 7 de 12');
  view.unmount();
  const without = show();
  expect(without.queryByTestId('seen-by')).toBeNull();
  without.unmount();
});
