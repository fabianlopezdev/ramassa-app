import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'bun:test';

// One badge marks someone from l'equip tècnic, in the forum and in her chat
// (RAPP-1008, RAPP-1047).
const read = (path: string) => readFileSync(join(import.meta.dir, '..', path), 'utf8');

test('the forum and the chat draw the staff mark through the one shared badge', () => {
  for (const path of [
    'components/forum/forum-post-card.tsx',
    'app/(app)/forum/[id].tsx',
    'components/messaging/message-thread.tsx',
  ]) {
    const source = read(path);
    expect(source).toContain("from '@/components/people/staff-badge'");
    expect(source).toContain('<StaffBadge');
    expect(source).not.toMatch(/<Badge\s+label=\{(staffLabel|t\('forum:staffBadge'\))\}/);
  }
});

test('only her own chat marks the other senders; the staff side stays as it was', () => {
  const thread = read('components/messaging/message-thread.tsx');
  expect(thread).toContain('const isStaffSender = marksTeamSenders && !isOwn;');
  const staffStart = thread.indexOf('export function StaffMessageThread');
  const playerThread = thread.slice(
    thread.indexOf('export function PlayerMessageThread'),
    staffStart,
  );
  expect(playerThread).toContain('marksTeamSenders');
  expect(thread.slice(staffStart)).not.toContain('marksTeamSenders');
});
