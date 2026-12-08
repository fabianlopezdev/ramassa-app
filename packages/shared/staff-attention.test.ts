import { describe, expect, test } from 'bun:test';
import type { PermissionCode } from './permissions';
import {
  fetchStaffAttentionCounts,
  formatAttentionCount,
  NO_STAFF_ATTENTION,
  STAFF_ATTENTION_KINDS,
  staffAttentionKinds,
} from './staff-attention';

type Call = { readonly source: string; readonly filters: readonly string[] };

/** A client whose every chain resolves to the count given for its table or function. */
function stubClient(counts: Readonly<Record<string, number>>, failOn?: string) {
  const calls: Call[] = [];
  const chain = (source: string) => {
    const filters: string[] = [];
    calls.push({ source, filters });
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push(`${column}=${String(value)}`);
        return builder;
      },
      in: (column: string, values: readonly unknown[]) => {
        filters.push(`${column} in ${values.join(',')}`);
        return builder;
      },
      gt: (column: string, value: unknown) => {
        filters.push(`${column}>${String(value)}`);
        return builder;
      },
      abortSignal: () => builder,
      then: (resolve: (value: unknown) => unknown) =>
        resolve(
          source === failOn
            ? { count: null, error: { message: 'refused' } }
            : { count: counts[source] ?? 0, error: null },
        ),
    };
    return builder;
  };
  const client = {
    from: (table: string) => chain(table),
    rpc: (fn: string, _args: unknown, options: { readonly head?: boolean }) => {
      expect(options.head).toBe(true);
      return chain(fn);
    },
  };
  return { client: client as never, calls };
}

describe('staffAttentionKinds', () => {
  test('returns only the kinds her permissions open, in the fixed order', () => {
    const permissions = new Set<PermissionCode>(['knowledge.publish', 'incidents.manage']);
    expect(staffAttentionKinds(permissions)).toEqual(['incidents', 'stories']);
  });

  test('a member with no queue permission gets nothing', () => {
    expect(staffAttentionKinds(new Set<PermissionCode>(['participants.view']))).toEqual([]);
  });
});

describe('formatAttentionCount', () => {
  test('shows nothing at zero or below', () => {
    expect(formatAttentionCount(0)).toBeNull();
    expect(formatAttentionCount(-1)).toBeNull();
  });

  test('caps at 99+', () => {
    expect(formatAttentionCount(1)).toBe('1');
    expect(formatAttentionCount(99)).toBe('99');
    expect(formatAttentionCount(100)).toBe('99+');
  });
});

describe('fetchStaffAttentionCounts', () => {
  test('sends one request per kind given, with the waiting filter of each queue', async () => {
    const { client, calls } = stubClient({
      list_staff_incident_reports: 2,
      mentoring_requests: 1,
      feedback_submissions: 3,
      list_forum_moderation_queue: 4,
      media_items: 5,
      knowledge_articles: 6,
    });
    const counts = await fetchStaffAttentionCounts(
      client,
      STAFF_ATTENTION_KINDS,
      new AbortController().signal,
    );
    expect(counts).toEqual({
      incidents: 2,
      mentoring: 1,
      feedback: 3,
      forumReports: 4,
      galleryReports: 5,
      stories: 6,
    });
    expect(calls).toEqual([
      { source: 'list_staff_incident_reports', filters: ['status=open'] },
      { source: 'mentoring_requests', filters: ['status=requested'] },
      { source: 'feedback_submissions', filters: ['status=new'] },
      { source: 'list_forum_moderation_queue', filters: ['target_type in post,reply'] },
      { source: 'media_items', filters: ['flag_count>0'] },
      {
        source: 'knowledge_articles',
        filters: ['content_type=participant_story', 'story_status=submitted'],
      },
    ]);
  });

  test('a kind she was not given sends nothing and stays 0', async () => {
    const { client, calls } = stubClient({ feedback_submissions: 7 });
    const counts = await fetchStaffAttentionCounts(
      client,
      ['feedback'],
      new AbortController().signal,
    );
    expect(counts).toEqual({ ...NO_STAFF_ATTENTION, feedback: 7 });
    expect(calls.map((call) => call.source)).toEqual(['feedback_submissions']);
  });

  test('a refused read throws DB-1', async () => {
    const { client } = stubClient({}, 'media_items');
    await expect(
      fetchStaffAttentionCounts(client, ['galleryReports'], new AbortController().signal),
    ).rejects.toMatchObject({ code: 'DB-1' });
  });
});
