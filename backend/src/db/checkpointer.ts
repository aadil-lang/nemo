import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { Pool } from 'pg';

export const NEMO_GRAPH_STATE_VERSION = '2026-12-17.v1';

/**
 * Scopes every LangGraph checkpoint thread_id to the verified JWT userId
 * so cross-user checkpoint access is structurally prevented.
 */
export function buildUserScopedThreadId(userId: string, threadKey: string): string {
  if (!userId.trim()) {
    throw new Error('Authenticated userId is required to build threadId.');
  }
  const cleanKey = threadKey.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'default';
  return `${userId}:${cleanKey}`;
}

export function assertThreadBelongsToUser(threadId: string, authenticatedUserId: string): boolean {
  return Boolean(authenticatedUserId) && threadId.startsWith(`${authenticatedUserId}:`);
}

export function resolveUserScopedThreadId(authenticatedUserId: string, requestedThreadId?: string): string {
  if (requestedThreadId?.includes(':')) {
    if (!assertThreadBelongsToUser(requestedThreadId, authenticatedUserId)) {
      throw new Error('Thread does not belong to the authenticated user.');
    }
    return requestedThreadId;
  }
  return buildUserScopedThreadId(authenticatedUserId, requestedThreadId ?? 'default');
}

/**
 * Initializes the official LangGraph JS PostgreSQL checkpointer and runs
 * its documented `.setup()` migration without altering internal table schemas.
 */
export async function createLangGraphCheckpointer(
  pool: Pool,
  options: { schema?: string } = {},
): Promise<PostgresSaver> {
  const checkpointer = new PostgresSaver(pool, undefined, options.schema ? { schema: options.schema } : undefined);
  await checkpointer.setup();
  return checkpointer;
}
