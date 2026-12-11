import { describe, expect, test } from 'bun:test';
import { AppError } from '@ramassa/shared/errors';
import type { TranslationProvider, TranslationRequest } from '@ramassa/shared/translation';
import {
  createSupabaseRpc,
  FORUM_TRANSLATION_SECRET_HEADER,
  handleForumTranslationRequest,
  processForumTranslationJobs,
  type ClaimedForumTranslationJob,
  type ForumTranslationRequestDependencies,
} from './forum-translations';

const SECRET = 'forum-translation-test-secret-000000000000';
const WORKER_ID = '0d7c1a52-0b8e-4f3a-9c55-1f2e3d4c5b6a';
const POST_ID = '5eed0000-0000-4000-8010-000000000001';
const REPLY_ID = '5eed0000-0000-4000-8011-000000000002';

const postJob: ClaimedForumTranslationJob = {
  target_type: 'post',
  target_id: POST_ID,
  source_language: 'fa',
  content: 'سلام به همه',
  content_fingerprint: 'fingerprint-post',
  target_languages: ['ca', 'es', 'en', 'fr', 'ar'],
};

const replyJob: ClaimedForumTranslationJob = {
  target_type: 'reply',
  target_id: REPLY_ID,
  source_language: 'ca',
  content: 'Ens veiem a l’entrenament',
  content_fingerprint: 'fingerprint-reply',
  target_languages: ['fa'],
};

interface RpcCall {
  readonly name: string;
  readonly args: Record<string, unknown>;
}

function recordingRpc(claimed: unknown) {
  const calls: RpcCall[] = [];
  const rpc = async (name: string, args: Record<string, unknown>) => {
    calls.push({ name, args });
    return name === 'claim_forum_translation_jobs' ? claimed : 1;
  };
  return { calls, rpc };
}

function taggingProvider(requests: TranslationRequest[] = []): TranslationProvider {
  return {
    name: 'mock',
    translate: async (request) => {
      requests.push(request);
      return {
        translations: Object.fromEntries(
          request.to.map((language) => [language, `[${language}] ${request.text}`]),
        ),
        usage: { provider: 'mock', inputUnits: 1, outputUnits: 0, estimatedCostUsd: 0 },
      };
    },
  };
}

function buildRequest(headers: Record<string, string> = {}, method = 'POST'): Request {
  return new Request('https://translation.example/forum-translations', {
    method,
    headers,
    body: method === 'POST' ? '{}' : undefined,
  });
}

function requestDependencies(
  overrides: Partial<ForumTranslationRequestDependencies> = {},
): ForumTranslationRequestDependencies & { readonly pending: Promise<unknown>[] } {
  const pending: Promise<unknown>[] = [];
  return {
    rpc: recordingRpc([]).rpc,
    provider: taggingProvider(),
    createWorkerId: () => WORKER_ID,
    rateLimiter: { limit: async () => ({ success: true }) },
    waitUntil: (work) => pending.push(work),
    pending,
    ...overrides,
  };
}

describe('the forum translation call from the database', () => {
  test('a call without the secret header is refused before anything is claimed', async () => {
    const { calls, rpc } = recordingRpc([postJob]);
    const dependencies = requestDependencies({ rpc });
    const response = await handleForumTranslationRequest(buildRequest(), dependencies);
    expect(response.status).toBe(401);
    expect(dependencies.pending).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  test('a secret too short to be the real one is refused', async () => {
    const response = await handleForumTranslationRequest(
      buildRequest({ [FORUM_TRANSLATION_SECRET_HEADER]: 'short' }),
      requestDependencies(),
    );
    expect(response.status).toBe(401);
  });

  test('only POST is accepted', async () => {
    const response = await handleForumTranslationRequest(
      buildRequest({ [FORUM_TRANSLATION_SECRET_HEADER]: SECRET }, 'GET'),
      requestDependencies(),
    );
    expect(response.status).toBe(405);
  });

  test('the rate limit refuses a burst of calls', async () => {
    const response = await handleForumTranslationRequest(
      buildRequest({ [FORUM_TRANSLATION_SECRET_HEADER]: SECRET }),
      requestDependencies({ rateLimiter: { limit: async () => ({ success: false }) } }),
    );
    expect(response.status).toBe(429);
  });

  test('an accepted call answers at once and translates after the response', async () => {
    const { calls, rpc } = recordingRpc([postJob]);
    const completed: unknown[] = [];
    const dependencies = requestDependencies({
      rpc,
      onComplete: (metrics) => completed.push(metrics),
    });
    const response = await handleForumTranslationRequest(
      buildRequest({ [FORUM_TRANSLATION_SECRET_HEADER]: SECRET }),
      dependencies,
    );
    expect(response.status).toBe(202);
    expect(dependencies.pending).toHaveLength(1);
    await Promise.all(dependencies.pending);
    expect(calls.map((call) => call.name)).toEqual([
      'claim_forum_translation_jobs',
      'record_forum_translation_results',
    ]);
    expect(completed).toEqual([{ claimed: 1, translated: 1, incomplete: 0 }]);
  });

  test('a refused secret is reported, never thrown out of the background work', async () => {
    const errors: unknown[] = [];
    const dependencies = requestDependencies({
      rpc: async () => {
        throw new AppError('AUTH-2');
      },
      onError: (error) => errors.push(error),
    });
    await handleForumTranslationRequest(
      buildRequest({ [FORUM_TRANSLATION_SECRET_HEADER]: SECRET }),
      dependencies,
    );
    await Promise.all(dependencies.pending);
    expect(errors).toHaveLength(1);
  });
});

describe('translating the claimed forum texts', () => {
  test('the secret travels back to the database with the claim and the result', async () => {
    const { calls, rpc } = recordingRpc([postJob]);
    await processForumTranslationJobs(SECRET, {
      rpc,
      provider: taggingProvider(),
      createWorkerId: () => WORKER_ID,
    });
    expect(calls[0]).toEqual({
      name: 'claim_forum_translation_jobs',
      args: { dispatch_secret: SECRET, claiming_worker_id: WORKER_ID, claim_limit: 5 },
    });
    expect(calls[1]?.args.dispatch_secret).toBe(SECRET);
    expect(calls[1]?.args.recording_worker_id).toBe(WORKER_ID);
  });

  test('each text is translated once, from its own language into every language it needs', async () => {
    const requests: TranslationRequest[] = [];
    const { calls, rpc } = recordingRpc([postJob, replyJob]);
    const metrics = await processForumTranslationJobs(SECRET, {
      rpc,
      provider: taggingProvider(requests),
      createWorkerId: () => WORKER_ID,
    });
    expect(requests).toEqual([
      { text: postJob.content, from: 'fa', to: ['ca', 'es', 'en', 'fr', 'ar'] },
      { text: replyJob.content, from: 'ca', to: ['fa'] },
    ]);
    expect(calls[1]?.args.results).toEqual([
      {
        target_type: 'post',
        target_id: POST_ID,
        content_fingerprint: 'fingerprint-post',
        translations: {
          ca: `[ca] ${postJob.content}`,
          es: `[es] ${postJob.content}`,
          en: `[en] ${postJob.content}`,
          fr: `[fr] ${postJob.content}`,
          ar: `[ar] ${postJob.content}`,
        },
        error_code: null,
      },
      {
        target_type: 'reply',
        target_id: REPLY_ID,
        content_fingerprint: 'fingerprint-reply',
        translations: { fa: `[fa] ${replyJob.content}` },
        error_code: null,
      },
    ]);
    expect(metrics).toEqual({ claimed: 2, translated: 2, incomplete: 0 });
  });

  test('the source language is never asked for, even if the database lists it', async () => {
    const requests: TranslationRequest[] = [];
    await processForumTranslationJobs(SECRET, {
      rpc: recordingRpc([{ ...replyJob, target_languages: ['ca', 'fa'] }]).rpc,
      provider: taggingProvider(requests),
      createWorkerId: () => WORKER_ID,
    });
    expect(requests[0]?.to).toEqual(['fa']);
  });

  test('when one language fails, the others are still stored and the job is marked for a retry', async () => {
    const requests: TranslationRequest[] = [];
    const provider: TranslationProvider = {
      name: 'deepl',
      translate: async (request) => {
        requests.push(request);
        if (request.to.includes('ar')) throw new AppError('TRANSLATION-1');
        return taggingProvider().translate(request);
      },
    };
    const { calls, rpc } = recordingRpc([postJob]);
    const metrics = await processForumTranslationJobs(SECRET, {
      rpc,
      provider,
      createWorkerId: () => WORKER_ID,
    });
    // One request for all five, then one per language.
    expect(requests).toHaveLength(6);
    const [result] = calls[1]?.args.results as {
      translations: Record<string, string>;
      error_code: string | null;
    }[];
    expect(Object.keys(result?.translations ?? {}).sort()).toEqual(['ca', 'en', 'es', 'fr']);
    expect(result?.error_code).toBe('TRANSLATION-1');
    expect(metrics).toEqual({ claimed: 1, translated: 0, incomplete: 1 });
  });

  test('an empty or oversized translation is not stored', async () => {
    const provider: TranslationProvider = {
      name: 'mock',
      translate: async () => ({
        translations: { fa: '   ' },
        usage: { provider: 'mock', inputUnits: 1, outputUnits: 0, estimatedCostUsd: 0 },
      }),
    };
    const { calls, rpc } = recordingRpc([replyJob]);
    await processForumTranslationJobs(SECRET, { rpc, provider, createWorkerId: () => WORKER_ID });
    const [result] = calls[1]?.args.results as {
      translations: Record<string, string>;
      error_code: string | null;
    }[];
    expect(result?.translations).toEqual({});
    expect(result?.error_code).toBe('TRANSLATION-2');
  });

  test('with nothing waiting, nothing is translated and nothing recorded', async () => {
    const { calls, rpc } = recordingRpc([]);
    const metrics = await processForumTranslationJobs(SECRET, {
      rpc,
      provider: taggingProvider(),
      createWorkerId: () => WORKER_ID,
    });
    expect(calls).toHaveLength(1);
    expect(metrics).toEqual({ claimed: 0, translated: 0, incomplete: 0 });
  });

  test('a claim in an unexpected shape stops the batch', async () => {
    await expect(
      processForumTranslationJobs(SECRET, {
        rpc: recordingRpc([{ target_type: 'media' }]).rpc,
        provider: taggingProvider(),
        createWorkerId: () => WORKER_ID,
      }),
    ).rejects.toMatchObject({ code: 'TRANSLATION-2' });
  });
});

describe('the database call', () => {
  test('calls the named function with the publishable key only', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const rpc = createSupabaseRpc({
      supabaseUrl: 'https://project.example',
      supabasePublishableKey: 'sb_publishable_example',
      fetchImplementation: (async (url: string, init: RequestInit) => {
        seen.push({ url, init });
        return new Response('[]', { status: 200 });
      }) as unknown as typeof fetch,
    });
    expect(await rpc('claim_forum_translation_jobs', { claim_limit: 5 })).toEqual([]);
    expect(seen[0]?.url).toBe('https://project.example/rest/v1/rpc/claim_forum_translation_jobs');
    const headers = seen[0]?.init.headers as Record<string, string>;
    expect(headers.apikey).toBe('sb_publishable_example');
    expect(headers.authorization).toBeUndefined();
  });

  test('a refused secret reads as an authentication failure', async () => {
    const rpc = createSupabaseRpc({
      supabaseUrl: 'https://project.example',
      supabasePublishableKey: 'sb_publishable_example',
      fetchImplementation: (async () =>
        new Response('{"code":"28000"}', { status: 401 })) as unknown as typeof fetch,
    });
    await expect(rpc('claim_forum_translation_jobs', {})).rejects.toMatchObject({
      code: 'AUTH-2',
    });
  });
});
