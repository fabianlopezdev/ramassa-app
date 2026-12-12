import { fireEvent, render } from '@testing-library/react';
import { afterAll, expect, mock, test } from 'bun:test';
import { createElement, type ReactNode } from 'react';

const PLAYER = '10590000-0000-4000-8000-000000000012';
const asked: unknown[] = [];
const openChat = mock(() => undefined);
let permissions = new Set<string>(['messages.inbox']);
let audienceCount = 12;

mock.module('@/lib/seen-by', () => ({
  useSeenBy: (kind: string, itemId: string, hasReachedPlayers: boolean) => {
    asked.push({ kind, itemId, hasReachedPlayers });
    return {
      isPending: false,
      isError: false,
      data: {
        since: '2026-11-20T12:00:00+00:00',
        audienceCount,
        seenCount: 7,
        notSeen: [{ participantId: PLAYER, fullName: 'Berta Real' }],
      },
    };
  },
  useOpenPlayerChat: () => ({ mutate: openChat, isError: false, error: null }),
}));
mock.module('@/lib/use-account-access', () => ({ useAccountAccess: () => ({ permissions }) }));
mock.module('@/lib/use-language-font-class', () => ({ useLanguageFontClass: () => '' }));
mock.module('@/lib/continuous-corners', () => ({ continuousCorners: {} }));
mock.module('expo-router', () => ({ useRouter: () => ({ push: () => undefined }) }));
mock.module('@/components/forms/raised-action-button', () => ({
  RaisedActionButton: ({
    label,
    testID,
    onPress,
  }: {
    readonly label: string;
    readonly testID?: string;
    readonly onPress: () => void;
  }) => createElement('button', { 'data-testid': testID, onClick: onPress }, label),
}));
mock.module('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options === undefined ? key : `${key} ${JSON.stringify(options)}`,
    i18n: { resolvedLanguage: 'ca' },
  }),
}));
mock.module('react-native', () => ({
  Text: ({ children }: { readonly children: ReactNode }) => createElement('span', null, children),
  View: ({ children, testID }: { readonly children: ReactNode; readonly testID?: string }) =>
    createElement('div', { 'data-testid': testID }, children),
}));

const { SeenBy } = await import('./seen-by');

afterAll(() => mock.restore());

test('a story says how many opened it, in the words that agree with a story (RAPP-1059)', () => {
  const view = render(
    <SeenBy
      kind="story"
      itemId="10590000-0000-4000-8005-000000000001"
      publishedAt="2026-12-01T09:00:00+00:00"
      hasReachedPlayers
    />,
  );
  expect(asked.at(-1)).toEqual({
    kind: 'story',
    itemId: '10590000-0000-4000-8005-000000000001',
    hasReachedPlayers: true,
  });
  const card = view.getByTestId('seen-by').textContent ?? '';
  expect(card).toContain('seenByCount {"seen":7,"total":12}');
  expect(card).toContain('seenByMeaningStory');
  expect(card).toContain('notSeenTitleStory');
  expect(card).toContain('Berta Real');
  fireEvent.click(view.getByTestId(`not-seen-chat-${PLAYER}`));
  expect(openChat).toHaveBeenCalledTimes(1);
  view.unmount();
});

test('a forum post uses its own words, and no chat shows without the inbox (RAPP-1059)', () => {
  permissions = new Set();
  const view = render(
    <SeenBy kind="forumPost" itemId="post" publishedAt={null} hasReachedPlayers />,
  );
  const card = view.getByTestId('seen-by').textContent ?? '';
  expect(card).toContain('seenByMeaningPost');
  expect(card).toContain('notSeenTitlePost');
  expect(view.queryByTestId(`not-seen-chat-${PLAYER}`)).toBeNull();
  view.unmount();
});

test('nothing shows when the thing reached no counted player (RAPP-1067)', () => {
  audienceCount = 0;
  const view = render(
    <SeenBy
      kind="forumPost"
      itemId="post"
      publishedAt="2026-11-01T09:00:00+00:00"
      hasReachedPlayers
    />,
  );
  expect(view.queryByTestId('seen-by')).toBeNull();
  view.unmount();
  audienceCount = 12;
});

test('nothing shows before the thing has reached players', () => {
  const view = render(
    <SeenBy kind="announcement" itemId="avis" publishedAt={null} hasReachedPlayers={false} />,
  );
  expect(view.queryByTestId('seen-by')).toBeNull();
  view.unmount();
});
