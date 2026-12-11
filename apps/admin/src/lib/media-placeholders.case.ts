import { beforeEach, describe, expect, mock, test } from 'bun:test';

type RpcAnswer = { data: unknown; error: null };
let answerRpc: (keys: readonly string[]) => Promise<RpcAnswer> = async () => ({
  data: [],
  error: null,
});
const rpc = mock((_name: string, args: { p_object_keys: readonly string[] }) =>
  answerRpc(args.p_object_keys),
);
// Bun keeps a module mock for the whole run, so this suite runs in its own
// process through media-placeholders.test.ts (RAPP-222).
mock.module('@/lib/supabase', () => ({
  supabase: {
    rpc,
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  },
}));

const { forgetMediaPlaceholders, loadMediaPlaceholder, withMediaPlaceholders } =
  await import('./media-placeholders');

const ORG = '11111111-2222-4333-8444-555555555555';
const PERSON = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const keyOf = (name: string) => `${ORG}/gallery/${PERSON}/2026/12/${name}.jpg`;

describe('blurhashes load with the page (RAPP-991)', () => {
  beforeEach(() => {
    forgetMediaPlaceholders();
    rpc.mockClear();
  });

  test('every image key in the data is asked for in one request, before the data returns', async () => {
    answerRpc = async (keys) => ({
      data: keys.map((key) => ({
        object_key: key,
        blurhash: 'LEHV6nWB2yk8pyo0adR*.7kCMdnj',
        width: 4,
        height: 3,
      })),
      error: null,
    });
    const data = {
      items: [{ file_url: keyOf('a') }, { file_url: keyOf('b'), thumbnail_url: keyOf('c') }],
    };
    expect(await withMediaPlaceholders(data)).toBe(data);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect([...rpc.mock.calls[0]![1].p_object_keys].sort()).toEqual([
      keyOf('a'),
      keyOf('b'),
      keyOf('c'),
    ]);
    // Already known: a second look asks nothing.
    expect(await loadMediaPlaceholder(keyOf('b'))).not.toBeNull();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  test('a page never waits more than a moment for a slow answer', async () => {
    answerRpc = () => new Promise(() => undefined);
    const started = performance.now();
    await withMediaPlaceholders({ photo: keyOf('slow') });
    expect(performance.now() - started).toBeLessThan(1_000);
  });

  test('data without images asks nothing', async () => {
    await withMediaPlaceholders({ title: 'Assemblea', count: 3 });
    expect(rpc).not.toHaveBeenCalled();
  });
});
