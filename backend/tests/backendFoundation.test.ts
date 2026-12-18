import test from 'node:test';
import assert from 'node:assert/strict';
import { Annotation, Command, interrupt, StateGraph } from '@langchain/langgraph';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { Pool } from 'pg';
import { createBackendApp } from '../src/app';
import { ConfigValidationError, parseBackendEnv } from '../src/config/env';
import {
  assertThreadBelongsToUser,
  buildUserScopedThreadId,
  createLangGraphCheckpointer,
  resolveUserScopedThreadId,
} from '../src/db/checkpointer';
import { checkDatabaseHealth, createPgPool } from '../src/db/pool';
import { createSupabaseJwtVerifier } from '../src/middleware/auth';
import { redactLogMeta } from '../src/middleware/logger';

const BASE_ENV = {
  PORT: '4000',
  NODE_ENV: 'test',
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key-placeholder-123456',
  DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/postgres',
  INTERNAL_CRON_SECRET: 'super-secret-internal-cron-key-1234',
  ALLOWED_ORIGINS: 'http://localhost:8081',
};

test('parseBackendEnv validates required variables and rejects missing config explicitly', () => {
  const valid = parseBackendEnv(BASE_ENV);
  assert.equal(valid.port, 4000);
  assert.equal(valid.supabaseJwtIssuer, 'https://example.supabase.co/auth/v1');
  assert.deepEqual(valid.allowedOrigins, ['http://localhost:8081']);
  assert.equal(valid.onboardingProvider, 'gemini');
  assert.equal(valid.groqModel, 'openai/gpt-oss-120b');
  assert.equal(valid.groqTimeoutMs, 12000);

  assert.throws(
    () =>
      parseBackendEnv({
        ...BASE_ENV,
        DATABASE_URL: 'invalid-url',
        INTERNAL_CRON_SECRET: 'short',
      }),
    (err: unknown) => {
      assert.ok(err instanceof ConfigValidationError);
      assert.ok(err.missingOrInvalidKeys.includes('DATABASE_URL'));
      assert.ok(err.missingOrInvalidKeys.includes('INTERNAL_CRON_SECRET'));
      return true;
    },
  );

  assert.throws(
    () => parseBackendEnv({ ...BASE_ENV, NEMO_ONBOARDING_PROVIDER: 'unsupported' }),
    (err: unknown) => err instanceof ConfigValidationError && err.missingOrInvalidKeys.includes('NEMO_ONBOARDING_PROVIDER'),
  );
});

test('redactLogMeta strips sensitive credentials and financial fields', () => {
  const sanitized = redactLogMeta({
    correlationId: 'cid-1',
    authorization: 'Bearer secret-jwt',
    amount: 4500,
    balance: 25000,
    prompt: 'Add ₹450 coffee',
    nested: { token: 'abc', safeField: 'ok' },
  });

  assert.equal(sanitized.correlationId, 'cid-1');
  assert.equal(sanitized.authorization, '[REDACTED]');
  assert.equal(sanitized.amount, '[REDACTED]');
  assert.equal(sanitized.balance, '[REDACTED]');
  assert.equal(sanitized.prompt, '[REDACTED]');
  assert.deepEqual(sanitized.nested, { token: '[REDACTED]', safeField: 'ok' });
});

test('JWT verification, user isolation, internal cron auth, health, and body limits', async () => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = 'test-key-1';
  publicJwk.alg = 'ES256';
  const jwks = createLocalJWKSet({ keys: [publicJwk] });

  const verifier = createSupabaseJwtVerifier({
    supabaseUrl: BASE_ENV.SUPABASE_URL,
    issuer: 'https://example.supabase.co/auth/v1',
    keyResolver: jwks,
  });

  const app = createBackendApp({
    allowedOrigins: ['http://localhost:8081'],
    requestBodyLimitBytes: 1024,
    jwtVerifier: verifier,
    internalCronSecret: BASE_ENV.INTERNAL_CRON_SECRET,
    checkDbHealth: async () => ({ ok: true, latencyMs: 2 }),
    agentTurn: async (request, auth) => ({
      threadId: `${auth.userId}:default`, graphVersion: '2026-12-17.v1', replyText: `received: ${request.message}`,
      nemoState: 'idle', followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false,
    }),
  });

  // Health endpoint
  const healthRes = await app.request('/health', {
    headers: { Origin: 'http://localhost:8081' },
  });
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as {
    status: string;
    sharedDomainCheck: { inrMinorSample: number };
  };
  assert.equal(healthJson.status, 'ok');
  assert.equal(healthJson.sharedDomainCheck.inrMinorSample, 100);
  assert.equal(healthRes.headers.get('access-control-allow-origin'), 'http://localhost:8081');

  // Disallowed origin does not receive ACAO header
  const badOriginRes = await app.request('/health', {
    headers: { Origin: 'https://evil.example.com' },
  });
  assert.equal(badOriginRes.headers.get('access-control-allow-origin'), null);

  // Missing token -> 401
  const missingAuthRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    body: JSON.stringify({ message: 'hello' }),
  });
  assert.equal(missingAuthRes.status, 401);

  // Forged / malformed token -> 401
  const forgedRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    headers: { Authorization: 'Bearer forged.jwt.token' },
    body: JSON.stringify({ message: 'hello' }),
  });
  assert.equal(forgedRes.status, 401);

  // Expired JWT -> 401
  const expiredJwt = await new SignJWT({ email: 'userA@example.com' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
    .setSubject('user-a-uuid')
    .setIssuer('https://example.supabase.co/auth/v1')
    .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
    .sign(privateKey);

  const expiredRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    headers: { Authorization: `Bearer ${expiredJwt}` },
    body: JSON.stringify({ message: 'hello' }),
  });
  assert.equal(expiredRes.status, 401);

  // Wrong issuer -> 401
  const wrongIssuerJwt = await new SignJWT({ email: 'userA@example.com' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
    .setSubject('user-a-uuid')
    .setIssuer('https://other.supabase.co/auth/v1')
    .setExpirationTime('10m')
    .sign(privateKey);

  const wrongIssRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    headers: { Authorization: `Bearer ${wrongIssuerJwt}` },
    body: JSON.stringify({ message: 'hello' }),
  });
  assert.equal(wrongIssRes.status, 401);

  // Valid JWT: derives userId from JWT sub, ignores spoofed body userId
  const validJwt = await new SignJWT({ email: 'userA@example.com' })
    .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
    .setSubject('user-a-uuid')
    .setIssuer('https://example.supabase.co/auth/v1')
    .setExpirationTime('10m')
    .sign(privateKey);

  const validRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${validJwt}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ userId: 'user-b-spoofed', message: 'hello', mode: 'companion' }),
  });
  assert.equal(validRes.status, 200);
  const validJson = (await validRes.json()) as { threadId: string };
  assert.equal(validJson.threadId, 'user-a-uuid:default');

  // Ordinary authenticated user cannot invoke privileged internal notifications route
  const userOnCronRes = await app.request('/v1/notifications/run', {
    method: 'POST',
    headers: { Authorization: `Bearer ${validJwt}` },
  });
  assert.equal(userOnCronRes.status, 403);

  // Valid internal cron secret reaches internal route stub (501)
  const internalRes = await app.request('/v1/notifications/run', {
    method: 'POST',
    headers: { 'x-internal-cron-secret': BASE_ENV.INTERNAL_CRON_SECRET },
  });
  assert.equal(internalRes.status, 501);

  // Request body size limit -> 413
  const bigBodyRes = await app.request('/v1/agent/turn', {
    method: 'POST',
    headers: { Authorization: `Bearer ${validJwt}`, 'Content-Type': 'application/json', 'Content-Length': '2048' },
    body: 'x'.repeat(2048),
  });
  assert.equal(bigBodyRes.status, 413);

  // Thread ID user-isolation helpers
  const threadA = buildUserScopedThreadId('user-a-uuid', 'main');
  assert.equal(assertThreadBelongsToUser(threadA, 'user-a-uuid'), true);
  assert.equal(assertThreadBelongsToUser(threadA, 'user-b-uuid'), false);
  assert.equal(resolveUserScopedThreadId('user-a-uuid', threadA), threadA);
  assert.throws(() => resolveUserScopedThreadId('user-b-uuid', threadA), /does not belong/);
});

test('proposal outcome endpoint is authenticated, read-only, and scoped to the verified JWT user', async () => {
  const app = createBackendApp({
    allowedOrigins: [],
    requestBodyLimitBytes: 1024,
    jwtVerifier: async (token) => ({ userId: token === 'user-a-token' ? 'user-a' : 'user-b' }),
    internalCronSecret: 'secret',
    proposalOutcome: async (input, auth) => ({
      status: auth.userId === 'user-a' && input.proposalId === 'proposal-1' ? 'confirmed' : 'not_found',
      proposalId: input.proposalId,
      proposalVersion: input.expectedVersion,
      authoritativeStatus: auth.userId === 'user-a' ? 'confirmed' : undefined,
      messageId: input.messageId,
      resultEntityId: auth.userId === 'user-a' ? 'entity-1' : undefined,
    }),
  });
  const response = await app.request('/v1/proposals/message-1/outcome?proposalId=proposal-1&version=2', { headers: { Authorization: 'Bearer user-a-token' } });
  assert.equal(response.status, 200);
  const body = await response.json() as { status: string; resultEntityId?: string };
  assert.equal(body.status, 'confirmed');
  assert.equal(body.resultEntityId, 'entity-1');
  const otherUser = await app.request('/v1/proposals/message-1/outcome?proposalId=proposal-1&version=2', { headers: { Authorization: 'Bearer user-b-token' } });
  assert.equal(otherUser.status, 200);
  assert.equal((await otherUser.json() as { status: string }).status, 'not_found');
  const invalid = await app.request('/v1/proposals/message-1/outcome?proposalId=proposal-1&version=0', { headers: { Authorization: 'Bearer user-a-token' } });
  assert.equal(invalid.status, 400);
});

const PG_TEST_URL = process.env.NEMO_BACKEND_PG_URL;

test(
  'LangGraph PostgresSaver persists, isolates, and resumes interrupted workflows across separate pool instances',
  {
    skip: !PG_TEST_URL
      ? 'Set NEMO_BACKEND_PG_URL to a disposable PostgreSQL URL to run live checkpointer verification'
      : false,
  },
  async () => {
    const pool1 = createPgPool({
      databaseUrl: PG_TEST_URL!,
      pgPoolMax: 5,
      pgIdleTimeoutMs: 10000,
      pgConnectTimeoutMs: 5000,
    });
    const pool2 = createPgPool({
      databaseUrl: PG_TEST_URL!,
      pgPoolMax: 5,
      pgIdleTimeoutMs: 10000,
      pgConnectTimeoutMs: 5000,
    });
    try {
      const health = await checkDatabaseHealth(pool1);
      assert.equal(health.ok, true);

      const saver1 = await createLangGraphCheckpointer(pool1);

      // Verify LangGraph internal checkpoint tables were created by .setup()
      const tablesRes = await pool1.query<{ table_name: string }>(
        `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name LIKE 'checkpoint%'`,
      );
      const tableNames = tablesRes.rows.map((r) => r.table_name);
      assert.ok(tableNames.includes('checkpoints'));
      assert.ok(tableNames.includes('checkpoint_blobs'));
      assert.ok(tableNames.includes('checkpoint_writes'));

      // Minimal 2-node interrupt/resume verification graph (not nemoCoreGraph)
      const TestState = Annotation.Root({
        proposalSummary: Annotation<string>(),
        approved: Annotation<boolean | null>(),
      });

      const buildGraph = (checkpointer: Awaited<ReturnType<typeof createLangGraphCheckpointer>>) =>
        new StateGraph(TestState)
          .addNode('prepare', (s) => ({ proposalSummary: s.proposalSummary }))
          .addNode('await_approval', (s) => {
            const decision = interrupt({ summary: s.proposalSummary });
            return { approved: Boolean(decision) };
          })
          .addEdge('__start__', 'prepare')
          .addEdge('prepare', 'await_approval')
          .addEdge('await_approval', '__end__')
          .compile({ checkpointer });

      const userA = '00000000-0000-4000-8000-000000000001';
      const userB = '00000000-0000-4000-8000-000000000002';
      const threadA = buildUserScopedThreadId(userA, '26b1-interrupt');
      const threadB = buildUserScopedThreadId(userB, '26b1-interrupt');

      assert.equal(assertThreadBelongsToUser(threadA, userA), true);
      assert.equal(assertThreadBelongsToUser(threadA, userB), false);

      // Process 1 starts graph and hits interrupt()
      const graph1 = buildGraph(saver1);
      await graph1.invoke(
        { proposalSummary: 'Add ₹350 coffee', approved: null },
        { configurable: { thread_id: threadA } },
      );

      // Separate pool & PostgresSaver instance simulates process restart
      const saver2 = await createLangGraphCheckpointer(pool2);
      const graph2 = buildGraph(saver2);

      // Thread B has no checkpoint from Thread A
      const crossUserTuple = await saver2.getTuple({
        configurable: { thread_id: threadB, checkpoint_ns: '' },
      });
      assert.equal(crossUserTuple, undefined);

      // Process 2 resumes Thread A with explicit approval
      const resumed = await graph2.invoke(new Command({ resume: true }), {
        configurable: { thread_id: threadA },
      });
      assert.equal(resumed.proposalSummary, 'Add ₹350 coffee');
      assert.equal(resumed.approved, true);

      await saver2.deleteThread(threadA);
    } finally {
      await pool1.end();
      await pool2.end();
    }
  },
);
