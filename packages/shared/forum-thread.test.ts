import { describe, expect, test } from 'bun:test';
import type { ForumReplyRow } from './forum';
import { buildReplyThread } from './forum-thread';

function reply(id: string, createdAt: string, parentReplyId: string | null = null): ForumReplyRow {
  return {
    id,
    org_id: '5eed0000-0000-4000-8000-000000000000',
    post_id: '5eed0000-0000-4000-8010-000000000001',
    parent_reply_id: parentReplyId,
    author_id: '5eed0000-0000-4000-8000-000000000002',
    author_first_name: 'Marc',
    content: `Answer ${id}`,
    content_language: 'ca',
    translations: {},
    visibility: 'visible',
    created_at: createdAt,
    updated_at: createdAt,
  };
}

describe('buildReplyThread shared by the app and the dashboard (RAPP-1008)', () => {
  test('groups answers in two levels and drops an answer whose parent is missing', () => {
    const thread = buildReplyThread([
      reply('b', '2026-12-09T09:30:00Z', 'a'),
      reply('a', '2026-12-09T09:00:00Z'),
      reply('orphan', '2026-12-09T09:40:00Z', 'missing'),
      reply('c', '2026-12-09T10:00:00Z'),
    ]);
    expect(thread.map((entry) => [entry.reply.id, entry.children.map((row) => row.id)])).toEqual([
      ['a', ['b']],
      ['c', []],
    ]);
  });
});
