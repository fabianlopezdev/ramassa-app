import { SeenByDialog } from '@/components/content/seen-by-dialog';
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import type { SeenBy } from '@ramassa/shared/seen-by';

const PLAYER = '10480000-0000-4000-8000-000000000013';
const seenBy: SeenBy = {
  since: '2026-11-18T12:00:00+00:00',
  audienceCount: 20,
  seenCount: 14,
  notSeen: [{ participantId: PLAYER, fullName: 'Carla Nova' }],
};

function withI18n(node: React.ReactNode, language: 'en' | 'ca' | 'es' = 'en') {
  return render(<I18nextProvider i18n={createAdminI18n(language)}>{node}</I18nextProvider>);
}

test('the avís says how many opened it and lists who has not, with a chat for each (RAPP-1048)', async () => {
  const onOpenChat = mock(async () => null);
  const view = withI18n(
    <SeenByDialog
      kind="announcement"
      seenBy={seenBy}
      publishedAt="2026-12-01T09:00:00+00:00"
      onOpenChat={onOpenChat}
    />,
  );
  expect(view.getByTestId('seen-by').textContent).toBe('Seen by 14 of 20');

  fireEvent.click(view.getByTestId('seen-by'));
  const dialog = await view.findByTestId('seen-by-dialog');
  expect(dialog.textContent).toContain('Seen means she opened it in the app.');
  expect(dialog.textContent).not.toContain('Counted since');
  expect(view.getByTestId(`not-seen-${PLAYER}`).textContent).toContain('Carla Nova');

  fireEvent.click(view.getByTestId(`not-seen-chat-${PLAYER}`));
  await waitFor(() => expect(onOpenChat).toHaveBeenCalledTimes(1));
});

test('an older avís says when counting started, and no chat shows without the inbox (RAPP-1048)', async () => {
  const view = withI18n(
    <SeenByDialog
      kind="announcement"
      seenBy={seenBy}
      publishedAt="2026-11-01T09:00:00+00:00"
      onOpenChat={null}
    />,
  );
  fireEvent.click(view.getByTestId('seen-by'));
  const dialog = await view.findByTestId('seen-by-dialog');
  expect(dialog.textContent).toContain('Counted since');
  expect(view.queryByTestId(`not-seen-chat-${PLAYER}`)).toBeNull();
});

test('a story and a forum post use the words that agree with them (RAPP-1059)', async () => {
  const story = withI18n(
    <SeenByDialog kind="story" seenBy={seenBy} publishedAt={null} onOpenChat={null} />,
    'ca',
  );
  fireEvent.click(story.getByTestId('seen-by'));
  const storyDialog = await story.findByTestId('seen-by-dialog');
  expect(storyDialog.textContent).toContain("Vist vol dir que l'ha oberta a l'aplicació.");
  expect(storyDialog.textContent).toContain("No l'han oberta");
  story.unmount();

  const post = withI18n(
    <SeenByDialog kind="forumPost" seenBy={seenBy} publishedAt={null} onOpenChat={null} />,
    'es',
  );
  fireEvent.click(post.getByTestId('seen-by'));
  const postDialog = await post.findByTestId('seen-by-dialog');
  expect(postDialog.textContent).toContain('Visto por 14 de 20');
  expect(postDialog.textContent).toContain('No la han abierto');
  post.unmount();
});

test('a thing that reached no counted player shows no count (RAPP-1067)', () => {
  const view = withI18n(
    <SeenByDialog
      kind="forumPost"
      seenBy={{ ...seenBy, audienceCount: 0, seenCount: 0, notSeen: [] }}
      publishedAt="2026-11-01T09:00:00+00:00"
      onOpenChat={null}
    />,
  );
  expect(view.queryByTestId('seen-by')).toBeNull();
});
