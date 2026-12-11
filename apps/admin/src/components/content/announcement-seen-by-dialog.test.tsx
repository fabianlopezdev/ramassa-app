import { AnnouncementSeenByDialog } from '@/components/content/announcement-seen-by-dialog';
import { createAdminI18n } from '@/lib/i18n';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { expect, mock, test } from 'bun:test';
import { I18nextProvider } from 'react-i18next';
import type { AnnouncementSeenBy } from '@ramassa/shared/announcements';

const PLAYER = '10480000-0000-4000-8000-000000000013';
const seenBy: AnnouncementSeenBy = {
  since: '2026-11-18T12:00:00+00:00',
  audienceCount: 20,
  seenCount: 14,
  notSeen: [{ participantId: PLAYER, fullName: 'Carla Nova' }],
};

function withI18n(node: React.ReactNode) {
  return render(<I18nextProvider i18n={createAdminI18n('en')}>{node}</I18nextProvider>);
}

test('the avís says how many opened it and lists who has not, with a chat for each (RAPP-1048)', async () => {
  const onOpenChat = mock(async () => null);
  const view = withI18n(
    <AnnouncementSeenByDialog
      seenBy={seenBy}
      publishedAt="2026-12-01T09:00:00+00:00"
      onOpenChat={onOpenChat}
    />,
  );
  expect(view.getByTestId('announcement-seen-by').textContent).toBe('Seen by 14 of 20');

  fireEvent.click(view.getByTestId('announcement-seen-by'));
  const dialog = await view.findByTestId('announcement-seen-by-dialog');
  expect(dialog.textContent).toContain('Seen means she opened it in the app.');
  expect(dialog.textContent).not.toContain('Counted since');
  expect(view.getByTestId(`announcement-not-seen-${PLAYER}`).textContent).toContain('Carla Nova');

  fireEvent.click(view.getByTestId(`announcement-not-seen-chat-${PLAYER}`));
  await waitFor(() => expect(onOpenChat).toHaveBeenCalledTimes(1));
});

test('an older avís says when counting started, and no chat shows without the inbox (RAPP-1048)', async () => {
  const view = withI18n(
    <AnnouncementSeenByDialog
      seenBy={seenBy}
      publishedAt="2026-11-01T09:00:00+00:00"
      onOpenChat={null}
    />,
  );
  fireEvent.click(view.getByTestId('announcement-seen-by'));
  const dialog = await view.findByTestId('announcement-seen-by-dialog');
  expect(dialog.textContent).toContain('Counted since');
  expect(view.queryByTestId(`announcement-not-seen-chat-${PLAYER}`)).toBeNull();
});
