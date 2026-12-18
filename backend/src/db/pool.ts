import { Pool } from 'pg';
import { BackendEnv } from '../config/env';

function isLocalDatabaseUrl(url: string): boolean {
  return (
    url.includes('localhost') ||
    url.includes('127.0.0.1') ||
    url.includes('::1')
  );
}

export function createPgPool(env: Pick<
  BackendEnv,
  'databaseUrl' | 'pgPoolMax' | 'pgIdleTimeoutMs' | 'pgConnectTimeoutMs'
>): Pool {
  return new Pool({
    connectionString: env.databaseUrl,
    max: env.pgPoolMax,
    idleTimeoutMillis: env.pgIdleTimeoutMs,
    connectionTimeoutMillis: env.pgConnectTimeoutMs,
    ssl: isLocalDatabaseUrl(env.databaseUrl)
      ? undefined
      : { rejectUnauthorized: false },
  });
}

export async function checkDatabaseHealth(pool: Pool): Promise<{ ok: boolean; latencyMs: number }> {
  const start = Date.now();
  await pool.query('SELECT 1');
  return {
    ok: true,
    latencyMs: Date.now() - start,
  };
}
