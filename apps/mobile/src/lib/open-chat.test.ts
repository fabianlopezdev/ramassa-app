import { expect, test } from 'bun:test';
import { assertIsolatedTestPasses } from '../../../../tests/setup/run-isolated-test';

const read = (path: string) => Bun.file(new URL(path, import.meta.url)).text();

test('her chat counts as open only while focused with the app in front (RAPP-1019)', () => {
  assertIsolatedTestPasses(`${import.meta.dir}/open-chat.case.tsx`);
}, 30_000);

test('her chat screen marks itself open and the push handler reads it (RAPP-1019)', async () => {
  const thread = await read('../components/messaging/message-thread.tsx');
  const handler = await read('./push-notifications.ts');
  const playerThread = thread.slice(thread.indexOf('export function PlayerMessageThread'));
  expect(
    playerThread.slice(0, playerThread.indexOf('export function StaffMessageThread')),
  ).toContain('useOwnChatOpenWhileFocused();');
  expect(handler).toContain(
    'foregroundNotificationBehavior(notification.request.content.data, isOwnChatOpen())',
  );
});
