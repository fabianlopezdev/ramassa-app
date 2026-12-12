import * as Sentry from '@sentry/cloudflare';
import type { Logger } from '@ramassa/shared/logger';
import type { TranslationProvider } from '@ramassa/shared/translation';
import { parseTranslationWorkerEnv, type TranslationWorkerConfig } from './env';
import {
  createSupabaseRpc,
  FORUM_TRANSLATION_PATH,
  handleForumTranslationRequest,
} from './forum-translations';
import { buildCorsHeaders, errorResponse } from './http';
import { createWorkerObservability } from './observability';
import {
  createClaudeTranslationProvider,
  createDeepLTranslationProvider,
  createHybridTranslationProvider,
  createMockTranslationProvider,
} from './providers';
import { resolveCallerIdentity } from './supabase-identity';
import { handleTranslationRequest } from './translate';

const TRANSLATION_PATH = '/translations';

interface TranslationEnv extends Env {
  readonly SENTRY_DSN?: string;
  readonly DEEPL_API_KEY?: string;
  readonly ANTHROPIC_API_KEY?: string;
  readonly ANTHROPIC_MODEL?: string;
  readonly ANTHROPIC_INPUT_COST_PER_MILLION_TOKENS_USD?: string;
  readonly ANTHROPIC_OUTPUT_COST_PER_MILLION_TOKENS_USD?: string;
}

function createProvider(
  config: TranslationWorkerConfig,
  logger: Pick<Logger, 'warn'>,
): TranslationProvider {
  if (config.providerMode === 'mock') {
    return createMockTranslationProvider();
  }
  const deepL = createDeepLTranslationProvider({
    apiKey: config.deepLApiKey,
    costPerMillionCharactersUsd: config.deepLCostPerMillionCharactersUsd,
    logger,
  });
  if (config.providerMode === 'deepl') {
    return deepL;
  }
  const claude = createClaudeTranslationProvider({
    apiKey: config.anthropicApiKey,
    model: config.anthropicModel,
    inputCostPerMillionTokensUsd: config.anthropicInputCostPerMillionTokensUsd,
    outputCostPerMillionTokensUsd: config.anthropicOutputCostPerMillionTokensUsd,
  });
  if (config.providerMode === 'claude') {
    return claude;
  }
  return createHybridTranslationProvider({ deepL, claude, claudeLanguages: ['fa'] });
}

const handler: ExportedHandler<TranslationEnv> = {
  async fetch(request, env, ctx) {
    let config: TranslationWorkerConfig;
    try {
      config = parseTranslationWorkerEnv(env as unknown as Record<string, unknown>);
    } catch (thrown) {
      createWorkerObservability({ sentryDsn: env.SENTRY_DSN, isLocal: false }).reportError(thrown, {
        stage: 'env',
      });
      return errorResponse('TRANSLATION-5');
    }

    const observability = createWorkerObservability({
      sentryDsn: config.sentryDsn,
      isLocal: config.providerMode === 'mock',
    });
    const corsHeaders = buildCorsHeaders(request, config.allowedOrigins);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    if (url.pathname === '/health') {
      return new Response('ok', { status: 200, headers: corsHeaders });
    }
    // What players write in the forum, called by the database (RAPP-1038).
    // Server to server, so no CORS headers.
    if (url.pathname === FORUM_TRANSLATION_PATH) {
      return handleForumTranslationRequest(request, {
        rpc: createSupabaseRpc({
          supabaseUrl: config.supabaseUrl,
          supabasePublishableKey: config.supabasePublishableKey,
        }),
        provider: createProvider(config, observability.logger),
        createWorkerId: () => crypto.randomUUID(),
        rateLimiter: env.TRANSLATION_RATE_LIMITER,
        waitUntil: (work) => ctx.waitUntil(work),
        onError: (thrown, context) => observability.reportError(thrown, context),
        onUsage: (usage, context) =>
          observability.logger.info('Forum translation completed', {
            ...context,
            provider: usage.provider,
            inputUnits: usage.inputUnits,
            outputUnits: usage.outputUnits,
            estimatedCostUsd: usage.estimatedCostUsd,
          }),
        onComplete: (metrics) =>
          observability.logger.info('Forum translation batch', { ...metrics }),
      });
    }
    if (url.pathname !== TRANSLATION_PATH) {
      return new Response(null, { status: 404, headers: corsHeaders });
    }

    const provider = createProvider(config, observability.logger);
    return handleTranslationRequest(request, {
      resolveIdentity: (incoming) =>
        resolveCallerIdentity({
          request: incoming,
          supabaseUrl: config.supabaseUrl,
          supabasePublishableKey: config.supabasePublishableKey,
        }),
      rateLimiter: env.TRANSLATION_RATE_LIMITER,
      provider,
      corsHeaders,
      onError: (thrown, context) => observability.reportError(thrown, context),
      onUsage: (usage, context) =>
        observability.logger.info('Translation request completed', {
          ...context,
          provider: usage.provider,
          inputUnits: usage.inputUnits,
          outputUnits: usage.outputUnits,
          estimatedCostUsd: usage.estimatedCostUsd,
        }),
    });
  },
};

export default Sentry.withSentry(
  (env: TranslationEnv) => ({
    dsn: (env.SENTRY_DSN?.length ?? 0) > 0 ? env.SENTRY_DSN : undefined,
    release:
      (env.SENTRY_RELEASE?.length ?? 0) > 0 ? env.SENTRY_RELEASE : env.CF_VERSION_METADATA.id,
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
  }),
  handler,
);
