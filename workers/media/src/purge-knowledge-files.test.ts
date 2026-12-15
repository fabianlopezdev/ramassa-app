import { describe, expect, test } from 'bun:test';
import { AppError } from '@ramassa/shared/errors';
import {
  handlePurgeKnowledgeFiles,
  type PurgeKnowledgeFilesDependencies,
} from './purge-knowledge-files';
import type { CallerIdentity } from './supabase-identity';

const orgId = '11111111-2222-3333-4444-555555555555';
const otherOrgId = '99999999-2222-3333-4444-555555555555';
const userId = '7b1d9c2e-3f4a-4b5c-8d6e-9f0a1b2c3d4e';
const caKey = `${orgId}/knowledge-base/${userId}/2026/12/${'a'.repeat(32)}.pdf`;
const esKey = `${orgId}/knowledge-base/${userId}/2026/12/${'b'.repeat(32)}.pdf`;

const identity: CallerIdentity = {
  userId,
  orgId,
  role: 'staff',
  permissions: new Set(['knowledge.edit']),
  secondFactorVerifiedAt: null,
};

function request(method = 'POST') {
  return new Request('https://media.example/knowledge-base/purge', {
    method,
    headers: { Authorization: 'Bearer token' },
  });
}

function dependencies(
  overrides: Partial<PurgeKnowledgeFilesDependencies> = {},
): PurgeKnowledgeFilesDependencies {
  return {
    resolveIdentity: async () => identity,
    listPending: async () => [caKey, esKey],
    deleteObjects: async () => undefined,
    completeDeletion: async (keys) => keys.length,
    ...overrides,
  };
}

async function errorCode(response: Response) {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code;
}

describe('removed help files leave storage (RAPP-1076)', () => {
  test('deletes the queued objects, then clears them from the queue', async () => {
    const calls: unknown[] = [];
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        listPending: async () => {
          calls.push(['list']);
          return [caKey, esKey];
        },
        deleteObjects: async (keys) => {
          calls.push(['r2', keys]);
        },
        completeDeletion: async (keys) => {
          calls.push(['queue', keys]);
          return keys.length;
        },
      }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()) as unknown).toEqual({ deleted: 2 });
    expect(calls).toEqual([['list'], ['r2', [caKey, esKey]], ['queue', [caKey, esKey]]]);
  });

  test('never deletes a key outside her organisation knowledge-base folder', async () => {
    let deleted: readonly string[] = [];
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        listPending: async () => [
          caKey,
          `${otherOrgId}/knowledge-base/${userId}/2026/12/${'c'.repeat(32)}.pdf`,
          `${orgId}/documents/${userId}/2026/12/${'d'.repeat(32)}.pdf`,
          `${orgId}/knowledge-base/../documents/x.pdf`,
        ],
        deleteObjects: async (keys) => {
          deleted = keys;
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(deleted).toEqual([caKey]);
  });

  test('with nothing queued it touches no storage', async () => {
    let touched = false;
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        listPending: async () => [],
        deleteObjects: async () => {
          touched = true;
        },
      }),
    );

    expect(response.status).toBe(200);
    expect((await response.json()) as unknown).toEqual({ deleted: 0 });
    expect(touched).toBe(false);
  });

  test('a caller the database refuses deletes nothing', async () => {
    let touched = false;
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        listPending: async () => {
          throw new AppError('AUTH-3');
        },
        deleteObjects: async () => {
          touched = true;
        },
      }),
    );

    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe('AUTH-3');
    expect(touched).toBe(false);
  });

  test('a failed storage delete keeps the keys queued for the next purge', async () => {
    let cleared = false;
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        deleteObjects: async () => {
          throw new Error('R2 down');
        },
        completeDeletion: async () => {
          cleared = true;
          return 0;
        },
      }),
    );

    expect(await errorCode(response)).toBe('UPLOAD-7');
    expect(cleared).toBe(false);
  });

  test('only POST is accepted', async () => {
    const response = await handlePurgeKnowledgeFiles(request('GET'), dependencies());
    expect(response.status).toBe(405);
  });

  test('an unknown caller is refused', async () => {
    const response = await handlePurgeKnowledgeFiles(
      request(),
      dependencies({
        resolveIdentity: async () => {
          throw new AppError('AUTH-2');
        },
      }),
    );
    expect(await errorCode(response)).toBe('AUTH-2');
  });
});
