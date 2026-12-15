/**
 * Removed help files leave storage (RAPP-1076). The database queues every file
 * a document stops using (a removed or replaced language, a deleted
 * document). Staff call this after they save or delete a help item: it reads
 * the caller's organisation's queue with her own session, so the database
 * decides she may, deletes those objects from R2, then clears them. A failed
 * delete leaves the keys queued for the next call.
 */
import { isAppError, type AppErrorCode } from '@ramassa/shared/errors';
import { errorResponse, jsonResponse } from './http';
import type { CallerIdentity } from './supabase-identity';

export interface PurgeKnowledgeFilesDependencies {
  readonly resolveIdentity: (request: Request) => Promise<CallerIdentity>;
  readonly listPending: () => Promise<readonly string[]>;
  readonly deleteObjects: (keys: readonly string[]) => Promise<void>;
  readonly completeDeletion: (keys: readonly string[]) => Promise<number>;
  readonly corsHeaders?: Record<string, string>;
  readonly onError?: (error: unknown, context: Record<string, unknown>) => void;
}

function isOwnKnowledgeKey(key: string, orgId: string): boolean {
  return key.startsWith(`${orgId}/knowledge-base/`) && !key.includes('..') && !key.includes('://');
}

export async function handlePurgeKnowledgeFiles(
  request: Request,
  dependencies: PurgeKnowledgeFilesDependencies,
): Promise<Response> {
  const headers = dependencies.corsHeaders ?? {};
  const fail = (code: AppErrorCode) => errorResponse(code, headers);
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST', ...headers } });
  }

  let identity: CallerIdentity;
  try {
    identity = await dependencies.resolveIdentity(request);
  } catch (thrown) {
    dependencies.onError?.(thrown, { stage: 'identity' });
    return fail(isAppError(thrown) ? thrown.code : 'AUTH-2');
  }

  let pending: readonly string[];
  try {
    pending = await dependencies.listPending();
  } catch (thrown) {
    dependencies.onError?.(thrown, { stage: 'list' });
    return fail(isAppError(thrown) ? thrown.code : 'DB-1');
  }

  const keys = [...new Set(pending.filter((key) => isOwnKnowledgeKey(key, identity.orgId)))];
  if (keys.length === 0) return jsonResponse({ deleted: 0 }, { status: 200, headers });

  try {
    await dependencies.deleteObjects(keys);
  } catch (thrown) {
    dependencies.onError?.(thrown, { stage: 'objects', count: keys.length });
    return fail('UPLOAD-7');
  }

  try {
    await dependencies.completeDeletion(keys);
  } catch (thrown) {
    dependencies.onError?.(thrown, { stage: 'queue', count: keys.length });
    return fail(isAppError(thrown) ? thrown.code : 'DB-1');
  }

  return jsonResponse({ deleted: keys.length }, { status: 200, headers });
}
