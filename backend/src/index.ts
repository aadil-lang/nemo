import { serve } from '@hono/node-server';
import { createBackendApp } from './app';
import { parseBackendEnv } from './config/env';
import { createLangGraphCheckpointer, resolveUserScopedThreadId } from './db/checkpointer';
import { checkDatabaseHealth, createPgPool } from './db/pool';
import { createSupabaseJwtVerifier } from './middleware/auth';
import { logStructured } from './middleware/logger';
import { createSupabaseAgentDependencies } from './agent/supabaseAdapter';
import { buildConversationGraph, resumeApproval } from './agent/conversationGraph';
import { createGeminiOnboardingAdapter } from './agent/geminiOnboarding';
import { createGroqOnboardingAdapter } from './agent/groqOnboarding';
import { createGeminiScenarioAdapter, createGroqScenarioAdapter } from './agent/scenarioLlm';
import { Command } from '@langchain/langgraph';

async function main() {
  const env = parseBackendEnv(process.env);
  const pool = createPgPool(env);

  // Start initializing LangGraph checkpointer asynchronously so the HTTP port
  // binds immediately for Render's port scanner.
  const checkpointerPromise = checkDatabaseHealth(pool).then(() =>
    createLangGraphCheckpointer(pool),
  );

  const jwtVerifier = createSupabaseJwtVerifier({
    supabaseUrl: env.supabaseUrl,
    issuer: env.supabaseJwtIssuer,
  });

  const app = createBackendApp({
    allowedOrigins: env.allowedOrigins,
    requestBodyLimitBytes: env.requestBodyLimitBytes,
    jwtVerifier,
    internalCronSecret: env.internalCronSecret,
    checkDbHealth: () => checkDatabaseHealth(pool),
    agentTurn: async (request, auth, accessToken) => {
      const deps = createSupabaseAgentDependencies({ supabaseUrl: env.supabaseUrl, anonKey: env.supabaseAnonKey, accessToken });
      const onboardingProvider = env.onboardingProvider === 'groq'
        ? createGroqOnboardingAdapter({ apiKey: env.groqApiKey, model: env.groqModel, timeoutMs: env.groqTimeoutMs })
        : createGeminiOnboardingAdapter({ apiKey: env.geminiApiKey, model: env.geminiModel, timeoutMs: env.geminiTimeoutMs });
      const scenarioLlm =
        env.onboardingProvider === 'groq' && env.groqApiKey
          ? createGroqScenarioAdapter({ apiKey: env.groqApiKey, model: env.groqModel, timeoutMs: env.groqTimeoutMs })
          : env.geminiApiKey
            ? createGeminiScenarioAdapter({ apiKey: env.geminiApiKey, model: env.geminiModel, timeoutMs: env.geminiTimeoutMs })
            : undefined;
      const threadId = resolveUserScopedThreadId(auth.userId, request.threadId);
      const scopedRequest = { ...request, threadId };
      const checkpointer = await checkpointerPromise;
      const graph = buildConversationGraph({ ...deps, onboarding: onboardingProvider, scenarioLlm }, checkpointer);
      const config = { configurable: { thread_id: threadId } };
      let result;
      if (request.action === 'approve_proposal' || request.action === 'reject_proposal') {
        try {
          result = await graph.invoke(resumeApproval(request.action === 'approve_proposal' ? 'approve' : 'reject') as any, config);
        } catch (err) {
          // A completed checkpoint cannot be resumed again. For approval retries,
          // recover through the same exact-identity atomic RPC; it returns the
          // durable already_confirmed result without executing twice.
          if (request.action !== 'approve_proposal' || !request.approval) throw err;
          const persisted = await deps.persistence.loadProposal(request.approval.messageId, request.approval.proposalId);
          if (!persisted) throw err;
          const confirmed = await deps.persistence.confirmProposal(request.approval);
          return {
            threadId,
            graphVersion: '2026-12-17.v1',
            replyText: confirmed.outcome === 'already_confirmed' ? 'That proposal was already confirmed.' : 'Confirmed and saved. Your financial records are updated.',
            nemoState: 'happy' as const,
            followUpSuggestions: [],
            groundedFacts: [],
            interruptedForApproval: false,
            executionOutcome: confirmed.outcome,
          };
        }
      } else if (request.action === 'revise_proposal') {
        result = await graph.invoke(new Command({ goto: 'understand_and_respond', update: { userId: auth.userId, request: scopedRequest } }) as any, config);
      } else {
        result = await graph.invoke({ userId: auth.userId, request: scopedRequest }, config);
      }
      const response = (result as { response?: import('../../src/services/ai/agentContracts').AgentTurnResponse }).response;
      if (!response) throw new Error('Conversation graph did not produce a response.');
      return { ...response, threadId };
    },
    proposalOutcome: async (input, auth, accessToken) => {
      const deps = createSupabaseAgentDependencies({ supabaseUrl: env.supabaseUrl, anonKey: env.supabaseAnonKey, accessToken });
      if (!deps.persistence.getProposalOutcome) throw new Error('Proposal outcome recovery unavailable');
      return deps.persistence.getProposalOutcome({ ...input, userId: auth.userId });
    },
  });

  const server = serve({
    fetch: app.fetch,
    port: env.port,
    hostname: '0.0.0.0',
  });

  logStructured('info', 'backend_started', {
    port: env.port,
    nodeEnv: env.nodeEnv,
  });

  const shutdown = async (signal: string) => {
    logStructured('info', 'backend_stopping', { signal });
    server.close();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  logStructured('error', 'backend_startup_failed', {
    errorName: err instanceof Error ? err.name : 'UnknownError',
    reason: err instanceof Error ? err.message : 'Startup error',
  });
  process.exit(1);
});
