/**
 * Translating what players write in the forum (RAPP-1038).
 *
 * The database calls `POST /forum-translations` through pg_net when a player
 * writes or edits a post or an answer, and once a minute while a job is due.
 * The call carries the forum translation secret in a header. The Worker holds
 * no copy of it: it passes the secret back to the database with each call,
 * and the database checks it. So the Worker can only claim and record what
 * the database hands it, and nobody without the secret can make it do either.
 *
 * Each claimed text is translated once into every language it still needs and
 * the result is stored by the database on the row. Reading never comes here.
 * The response goes back at once and the work runs after it (`waitUntil`),
 * so the database's short HTTP timeout never cuts a translation short.
 */
import { z } from 'zod';
import { AppError, isAppError, toAppError, type AppErrorCode } from '@ramassa/shared/errors';
import { languageCodeSchema, type LanguageCode } from '@ramassa/shared/schemas';
import {
  MAX_TRANSLATION_TEXT_LENGTH,
  type TranslationMap,
  type TranslationProvider,
  type TranslationUsage,
} from '@ramassa/shared/translation';
import { errorResponse, jsonResponse } from './http';

export const FORUM_TRANSLATION_PATH = '/forum-translations';
export const FORUM_TRANSLATION_SECRET_HEADER = 'x-forum-translation-secret';

/** Texts claimed per call. The database calls again while any job is due. */
const FORUM_TRANSLATION_CLAIM_LIMIT = 5;

const claimedJobSchema = z.object({
  target_type: z.enum(['post', 'reply']),
  target_id: z.uuid(),
  source_language: languageCodeSchema,
  content: z.string().min(1),
  content_fingerprint: z.string().min(1),
  target_languages: z.array(languageCodeSchema),
});

export type ClaimedForumTranslationJob = z.infer<typeof claimedJobSchema>;

interface ForumTranslationResult {
  readonly target_type: ClaimedForumTranslationJob['target_type'];
  readonly target_id: string;
  readonly content_fingerprint: string;
  readonly translations: TranslationMap;
  readonly error_code: AppErrorCode | null;
}

export interface ForumTranslationRpc {
  (name: string, args: Record<string, unknown>): Promise<unknown>;
}

export interface ForumTranslationDependencies {
  readonly rpc: ForumTranslationRpc;
  readonly provider: TranslationProvider;
  readonly createWorkerId: () => string;
  readonly onError?: (error: unknown, context: Record<string, unknown>) => void;
  readonly onUsage?: (usage: TranslationUsage, context: { readonly targetCount: number }) => void;
}

export interface ForumTranslationMetrics {
  readonly claimed: number;
  readonly translated: number;
  readonly incomplete: number;
}

function isUsableTranslation(text: string | undefined): text is string {
  return (
    typeof text === 'string' && text.trim().length > 0 && text.length <= MAX_TRANSLATION_TEXT_LENGTH
  );
}

/**
 * One text into every language it needs. All the languages go in one request
 * first. If that fails, each language is asked on its own, so one language the
 * provider refuses does not hold back the others; the database retries the
 * missing ones later.
 */
async function translateJob(
  job: ClaimedForumTranslationJob,
  dependencies: ForumTranslationDependencies,
): Promise<ForumTranslationResult> {
  const base = {
    target_type: job.target_type,
    target_id: job.target_id,
    content_fingerprint: job.content_fingerprint,
  };
  const targets = job.target_languages.filter((language) => language !== job.source_language);
  if (targets.length === 0) return { ...base, translations: {}, error_code: null };

  const translateInto = async (languages: readonly LanguageCode[]): Promise<TranslationMap> => {
    const result = await dependencies.provider.translate({
      text: job.content,
      from: job.source_language,
      to: [...languages],
    });
    dependencies.onUsage?.(result.usage, { targetCount: languages.length });
    return Object.fromEntries(
      languages
        .map((language) => [language, result.translations[language]] as const)
        .filter((entry): entry is readonly [LanguageCode, string] => isUsableTranslation(entry[1])),
    );
  };

  try {
    const translations = await translateInto(targets);
    const isComplete = targets.every((language) => translations[language] !== undefined);
    return { ...base, translations, error_code: isComplete ? null : 'TRANSLATION-2' };
  } catch (thrown) {
    dependencies.onError?.(thrown, {
      stage: 'forum-provider',
      provider: dependencies.provider.name,
      targetCount: targets.length,
    });
  }
  if (targets.length === 1) {
    return { ...base, translations: {}, error_code: 'TRANSLATION-1' };
  }

  const settled = await Promise.allSettled(targets.map((language) => translateInto([language])));
  const translations: TranslationMap = Object.assign(
    {},
    ...settled.flatMap((outcome) => (outcome.status === 'fulfilled' ? [outcome.value] : [])),
  );
  const firstFailure = settled.find((outcome) => outcome.status === 'rejected');
  const isComplete = targets.every((language) => translations[language] !== undefined);
  return {
    ...base,
    translations,
    error_code: isComplete
      ? null
      : firstFailure !== undefined && isAppError(firstFailure.reason)
        ? firstFailure.reason.code
        : 'TRANSLATION-1',
  };
}

/** Claims the waiting texts, translates them and records the results. */
export async function processForumTranslationJobs(
  dispatchSecret: string,
  dependencies: ForumTranslationDependencies,
): Promise<ForumTranslationMetrics> {
  const workerId = dependencies.createWorkerId();
  const claimed = claimedJobSchema.array().safeParse(
    await dependencies.rpc('claim_forum_translation_jobs', {
      dispatch_secret: dispatchSecret,
      claiming_worker_id: workerId,
      claim_limit: FORUM_TRANSLATION_CLAIM_LIMIT,
    }),
  );
  if (!claimed.success) {
    throw new AppError('TRANSLATION-2', { message: 'Claimed forum jobs did not match the shape' });
  }
  if (claimed.data.length === 0) return { claimed: 0, translated: 0, incomplete: 0 };

  const results = await Promise.all(claimed.data.map((job) => translateJob(job, dependencies)));
  await dependencies.rpc('record_forum_translation_results', {
    dispatch_secret: dispatchSecret,
    recording_worker_id: workerId,
    results,
  });
  const incomplete = results.filter((result) => result.error_code !== null).length;
  return { claimed: results.length, translated: results.length - incomplete, incomplete };
}

/**
 * A PostgREST call as `anon` with the publishable key, as the push Edge
 * Function makes. The secret in the arguments is the only authority.
 */
export function createSupabaseRpc(options: {
  readonly supabaseUrl: string;
  readonly supabasePublishableKey: string;
  readonly fetchImplementation?: typeof fetch;
}): ForumTranslationRpc {
  const performFetch = options.fetchImplementation ?? fetch;
  return async (name, args) => {
    let response: Response;
    try {
      response = await performFetch(
        `${options.supabaseUrl}/rest/v1/rpc/${encodeURIComponent(name)}`,
        {
          method: 'POST',
          headers: {
            accept: 'application/json',
            apikey: options.supabasePublishableKey,
            'content-type': 'application/json',
          },
          body: JSON.stringify(args),
        },
      );
    } catch (cause) {
      throw new AppError('NETWORK-1', { message: 'Forum translation RPC failed', cause });
    }
    if (!response.ok) {
      // The database refuses a wrong secret with 28000, which PostgREST sends as 401 or 403.
      throw new AppError(response.status === 401 || response.status === 403 ? 'AUTH-2' : 'DB-1', {
        message: 'Forum translation RPC was refused',
        context: { rpc: name, status: response.status },
      });
    }
    return (await response.json()) as unknown;
  };
}

export interface ForumTranslationRequestDependencies extends ForumTranslationDependencies {
  readonly rateLimiter: { limit(options: { key: string }): Promise<{ success: boolean }> };
  readonly waitUntil: (work: Promise<unknown>) => void;
  readonly onComplete?: (metrics: ForumTranslationMetrics) => void;
}

export async function handleForumTranslationRequest(
  request: Request,
  dependencies: ForumTranslationRequestDependencies,
): Promise<Response> {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST' } });
  }
  const dispatchSecret = request.headers.get(FORUM_TRANSLATION_SECRET_HEADER);
  if (dispatchSecret === null || dispatchSecret.length < 32 || dispatchSecret.length > 256) {
    return errorResponse('AUTH-2');
  }
  const rateLimit = await dependencies.rateLimiter.limit({ key: 'forum-translations' });
  if (!rateLimit.success) {
    return errorResponse('TRANSLATION-3');
  }

  dependencies.waitUntil(
    processForumTranslationJobs(dispatchSecret, dependencies).then(
      (metrics) => dependencies.onComplete?.(metrics),
      (thrown: unknown) =>
        dependencies.onError?.(thrown, { stage: 'forum-dispatch', code: toAppError(thrown).code }),
    ),
  );
  return jsonResponse({ accepted: true }, { status: 202 });
}
