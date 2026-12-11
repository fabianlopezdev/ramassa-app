/**
 * "Nova publicació" on the dashboard (RAPP-1008): the app's composer rules,
 * a required category and text, then one call to create the post.
 */
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';

const realAuth = await import('@ramassa/shared/auth');
const realForum = await import('@ramassa/shared/forum');
const createForumPost = mock<(client: unknown, input: unknown) => Promise<string>>(
  async () => '00000000-0000-4000-8000-0000000000aa',
);
const navigate = mock<(options: unknown) => Promise<undefined>>(async () => undefined);
const invalidate = mock(async () => undefined);

mock.module('@/lib/supabase', () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
  adminClientEnv: {},
}));
mock.module('@/lib/person-cards', () => ({ usePersonCards: () => new Map() }));
mock.module('@/lib/upload-image', () => ({ uploadDashboardImage: mock(async () => null) }));
mock.module('@ramassa/shared/auth', () => ({
  ...realAuth,
  useAuth: () => ({ session: { access_token: 'token' }, permissions: new Set(['forum.moderate']) }),
}));
mock.module('@ramassa/shared/forum', () => ({ ...realForum, createForumPost }));
mock.module('@tanstack/react-router', () => ({
  Link: ({ children }: { readonly children?: ReactNode }) => <a>{children}</a>,
  useNavigate: () => navigate,
  useRouter: () => ({ invalidate }),
}));

const { ForumPostComposer } = await import('./forum-post-composer');

const CATEGORY = '00000000-0000-4000-8000-000000000001';
const name = (text: string) => ({ ca: text, es: text, en: text, fr: text, ar: text, fa: text });

function open() {
  const view = render(
    <I18nextProvider i18n={createAdminI18n('ca')}>
      <ForumPostComposer
        categories={[
          {
            id: CATEGORY,
            name: name('General'),
            slug: 'general',
            icon: 'x',
            color: 'neutral',
            sort_order: 0,
          },
        ]}
      />
    </I18nextProvider>,
  );
  fireEvent.click(view.getByRole('button', { name: 'Nova publicació' }));
  return view;
}

test('publishing without a category asks for one', async () => {
  const view = open();
  fireEvent.click(view.getByRole('button', { name: 'Publica' }));
  expect(
    await view.findByText('Tria una categoria.', { selector: '[data-slot="field-error"]' }),
  ).toBeTruthy();
  expect(createForumPost).not.toHaveBeenCalled();
  view.unmount();
});

test('publishing with a category and no text asks for the text', async () => {
  const view = open();
  fireEvent.change(view.getByLabelText('Categoria'), { target: { value: CATEGORY } });
  fireEvent.click(view.getByRole('button', { name: 'Publica' }));
  expect(await view.findByText('Escriu un missatge abans de publicar.')).toBeTruthy();
  expect(createForumPost).not.toHaveBeenCalled();
  view.unmount();
});

test('a category and a text create the post once and open its thread', async () => {
  const view = open();
  fireEvent.change(view.getByLabelText('Categoria'), { target: { value: CATEGORY } });
  fireEvent.change(view.getByLabelText('Text de la publicació'), {
    target: { value: "Prova de l'equip tècnic. Benvingudes!" },
  });
  fireEvent.click(view.getByRole('button', { name: 'Publica' }));
  await waitFor(() => expect(createForumPost).toHaveBeenCalledTimes(1));
  expect(createForumPost.mock.calls[0]?.[1]).toEqual({
    categoryId: CATEGORY,
    content: "Prova de l'equip tècnic. Benvingudes!",
    imageObjectKey: null,
    imageFocus: null,
    contentLanguage: 'ca',
  });
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({
      to: '/forum',
      search: { view: 'posts', post: '00000000-0000-4000-8000-0000000000aa' },
    }),
  );
  view.unmount();
});

test('"Cancel·la" closes the composer without publishing', async () => {
  const calls = createForumPost.mock.calls.length;
  const view = open();
  fireEvent.click(view.getByRole('button', { name: 'Cancel·la' }));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(createForumPost.mock.calls.length).toBe(calls);
  view.unmount();
});
