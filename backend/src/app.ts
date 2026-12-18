import crypto from 'node:crypto';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { NEMO_GRAPH_STATE_VERSION } from './db/checkpointer';
import {
  JwtVerifierFn,
  requireInternalCronAuth,
  requireSupabaseAuth,
  VerifiedAuthContext,
} from './middleware/auth';
import { logStructured } from './middleware/logger';
import {
  AgentTurnRequest,
  AgentTurnResponse,
  NotificationRunRequest,
  ProposalOutcomeResponse,
} from '../../src/services/ai/agentContracts';
import { toMinorUnits } from '../../src/services/finance/money';

export type AppVariables = {
  correlationId: string;
  auth: VerifiedAuthContext;
};

export interface CreateBackendAppOptions {
  allowedOrigins: string[];
  requestBodyLimitBytes: number;
  jwtVerifier: JwtVerifierFn;
  internalCronSecret: string;
  checkDbHealth?: () => Promise<{ ok: boolean; latencyMs: number }>;
  agentTurn?: (request: AgentTurnRequest, auth: VerifiedAuthContext, accessToken: string) => Promise<AgentTurnResponse>;
  proposalOutcome?: (input: { messageId: string; proposalId: string; expectedVersion: number }, auth: VerifiedAuthContext, accessToken: string) => Promise<ProposalOutcomeResponse>;
}

export function createBackendApp(options: CreateBackendAppOptions) {
  const app = new Hono<{ Variables: AppVariables }>();

  // Request correlation ID + structured access logging
  app.use('*', async (c, next) => {
    const incomingId = c.req.header('x-correlation-id');
    const correlationId =
      incomingId && incomingId.trim().length > 0 && incomingId.length <= 128
        ? incomingId.trim()
        : crypto.randomUUID();
    c.set('correlationId', correlationId);
    c.header('x-correlation-id', correlationId);

    const start = Date.now();
    await next();

    logStructured('info', 'http_request', {
      correlationId,
      method: c.req.method,
      path: c.req.path,
      status: c.res.status,
      durationMs: Date.now() - start,
    });
  });

  // Strict CORS origin whitelist
  app.use(
    '*',
    cors({
      origin: (origin) => {
        if (!origin) return null;
        return options.allowedOrigins.includes(origin) ? origin : null;
      },
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization', 'x-correlation-id'],
      maxAge: 600,
    }),
  );

  // Request body size limit
  app.use(
    '*',
    bodyLimit({
      maxSize: options.requestBodyLimitBytes,
      onError: (c) =>
        c.json(
          {
            error: 'Payload too large',
            correlationId: c.get('correlationId'),
          },
          413,
        ),
    }),
  );

  // Centralized error handler — never expose internal stack traces or secrets
  app.onError((err, c) => {
    logStructured('error', 'unhandled_error', {
      correlationId: c.get('correlationId'),
      path: c.req.path,
      errorName: err.name,
    });
    return c.json(
      {
        error: 'Internal server error',
        correlationId: c.get('correlationId'),
      },
      500,
    );
  });

  app.notFound((c) =>
    c.json(
      {
        error: 'Not found',
        correlationId: c.get('correlationId'),
      },
      404,
    ),
  );

  // Health endpoint
  app.get('/health', async (c) => {
    let dbStatus: { ok: boolean; latencyMs?: number } = { ok: true };
    if (options.checkDbHealth) {
      try {
        dbStatus = await options.checkDbHealth();
      } catch {
        return c.json(
          {
            status: 'degraded',
            database: { ok: false },
            graphStateVersion: NEMO_GRAPH_STATE_VERSION,
            correlationId: c.get('correlationId'),
          },
          503,
        );
      }
    }

    return c.json({
      status: 'ok',
      service: 'nemo-backend',
      database: dbStatus,
      graphStateVersion: NEMO_GRAPH_STATE_VERSION,
      sharedDomainCheck: { inrMinorSample: toMinorUnits(1, 'INR') },
      correlationId: c.get('correlationId'),
    });
  });

  // Contract-gated placeholder for Milestone 2.6C (Core Agent)
  app.post('/v1/agent/turn', requireSupabaseAuth(options.jwtVerifier), async (c) => {
    const auth = c.get('auth');
    if (!options.agentTurn) return c.json({ error: 'Agent service unavailable', correlationId: c.get('correlationId') }, 503);
    let body: AgentTurnRequest;
    try {
      body = await c.req.json<AgentTurnRequest>();
      if (!body || typeof body.message !== 'string' || body.message.length > 4000 || !body.mode) throw new Error('Invalid agent turn request.');
      if (body.action === 'approve_proposal' && !body.approval) throw new Error('Approval details are required.');
    } catch {
      return c.json({ error: 'Invalid request body', correlationId: c.get('correlationId') }, 400);
    }
    try {
      const token = (c.req.header('authorization') ?? '').slice('Bearer '.length).trim();
      return c.json(await options.agentTurn(body, auth, token));
    } catch (err) {
      logStructured('error', 'agent_turn_failed', { correlationId: c.get('correlationId'), errorName: err instanceof Error ? err.name : 'UnknownError' });
      return c.json({ error: err instanceof Error ? err.message : 'Agent turn failed', correlationId: c.get('correlationId') }, 422);
    }
  });

  app.get('/v1/proposals/:messageId/outcome', requireSupabaseAuth(options.jwtVerifier), async (c) => {
    const auth = c.get('auth');
    if (!options.proposalOutcome) return c.json({ error: 'Proposal outcome recovery unavailable', correlationId: c.get('correlationId') }, 503);
    const proposalId = c.req.query('proposalId')?.trim() ?? '';
    const versionText = c.req.query('version')?.trim() ?? '';
    const expectedVersion = Number(versionText);
    if (!c.req.param('messageId') || !proposalId || !Number.isInteger(expectedVersion) || expectedVersion < 1) return c.json({ error: 'Invalid proposal outcome lookup', correlationId: c.get('correlationId') }, 400);
    try {
      const token = (c.req.header('authorization') ?? '').slice('Bearer '.length).trim();
      return c.json(await options.proposalOutcome({ messageId: c.req.param('messageId'), proposalId, expectedVersion }, auth, token));
    } catch (err) {
      logStructured('error', 'proposal_outcome_lookup_failed', { correlationId: c.get('correlationId'), errorName: err instanceof Error ? err.name : 'UnknownError' });
      return c.json({ error: err instanceof Error ? err.message : 'Proposal outcome lookup failed', correlationId: c.get('correlationId') }, 422);
    }
  });

  // Contract-gated placeholder for Milestone 2.6E (Privileged Internal Notification Workflow)
  app.post(
    '/v1/notifications/run',
    requireInternalCronAuth(options.internalCronSecret),
    async (c) => {
      const _contractRef: Partial<NotificationRunRequest> | undefined = undefined;
      void _contractRef;
      return c.json(
        {
          error: 'Not implemented: Notification Intelligence graph is scheduled for Milestone 2.6E',
          correlationId: c.get('correlationId'),
        },
        501,
      );
    },
  );

  return app;
}
