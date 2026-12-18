import test from 'node:test';
import assert from 'node:assert/strict';
import { Pool } from 'pg';
import { buildConversationGraph, resumeApproval } from '../src/agent/conversationGraph';
import { buildUserScopedThreadId, createLangGraphCheckpointer } from '../src/db/checkpointer';
import { createPgPool } from '../src/db/pool';

const PG_URL = process.env.NEMO_BACKEND_PG_URL;
const USER_A = '00000000-0000-4000-8000-000000000011';
const USER_B = '00000000-0000-4000-8000-000000000022';

const context = {
  userId: USER_A,
  profile: { id: USER_A, email: '', fullName: '', preferredName: '', country: 'IN', currency: 'INR', locale: 'en-IN', financialPeriodStartDay: 1, employmentType: '', financialLiteracyLevel: 'beginner', primaryChallenges: [], monthlySavingsTarget: 0, existingDebtTotal: 0, monthlyDebtPayment: 0, themePreference: 'light', reducedMotionOverride: false, notifications: { budgetWarnings: true, billReminders: true, goalMilestones: true, weeklyCalmSummary: true }, consent: { financialDataProcessing: true, aiContextRetrieval: true, statementParsing: true, consentedAt: null, consentVersion: '1' }, createdAt: '', updatedAt: '' },
  accounts: [], incomeSources: [], transactions: [], budgets: [], savingsGoals: [],
} as any;

test('PostgresSaver recovers the compiled conversation interrupt across independent instances', { skip: !PG_URL ? 'Set NEMO_BACKEND_PG_URL to a disposable PostgreSQL 16 database' : false }, async () => {
  const poolA = createPgPool({ databaseUrl: PG_URL!, pgPoolMax: 3, pgIdleTimeoutMs: 5000, pgConnectTimeoutMs: 5000 });
  const poolB = createPgPool({ databaseUrl: PG_URL!, pgPoolMax: 3, pgIdleTimeoutMs: 5000, pgConnectTimeoutMs: 5000 });
  const persistedMessages = new Map<string, any>();
  let executions = 0;
  const persistence = {
    saveMessage: async (message: any) => { persistedMessages.set(message.id, message); },
    loadProposal: async (messageId: string, proposalId: string) => {
      const proposal = persistedMessages.get(messageId)?.proposal;
      return proposal?.id === proposalId ? proposal : null;
    },
    confirmProposal: async () => { executions += 1; return { outcome: 'confirmed' as const }; },
  };
  try {
    const saverA = await createLangGraphCheckpointer(poolA);
    const threadId = buildUserScopedThreadId(USER_A, `pg-recovery-${Date.now()}`);
    const graphA = buildConversationGraph({ context: async () => context, persistence }, saverA);
    const first = await graphA.invoke({ userId: USER_A, request: { threadId, message: 'Add ₹450 expense for coffee', mode: 'companion' } }, { configurable: { thread_id: threadId } });
    assert.equal(first.response?.interruptedForApproval, true);
    assert.equal(executions, 0);
    const checkpointA = await saverA.getTuple({ configurable: { thread_id: threadId, checkpoint_ns: '' } });
    assert.ok(checkpointA);
    assert.ok(checkpointA?.checkpoint);
    assert.equal(assertThreadIdOwner(threadId, USER_A), true);
    assert.equal(assertThreadIdOwner(threadId, USER_B), false);
    const proposal = first.response?.pendingProposal;
    if (!proposal) throw new Error('Expected persisted pending proposal.');
    const assistantMessageId = first.response?.assistantMessageId;
    if (!assistantMessageId) throw new Error('Expected persisted assistant message.');

    const saverB = await createLangGraphCheckpointer(poolB);
    const graphB = buildConversationGraph({ context: async () => context, persistence }, saverB);
    const recovered = await graphB.getState({ configurable: { thread_id: threadId } });
    assert.equal(recovered.values.response.pendingProposal.id, proposal?.id);
    assert.equal(recovered.values.response.pendingProposal.version, proposal?.version);
    const resumed = await graphB.invoke(resumeApproval('approve') as any, { configurable: { thread_id: threadId } });
    assert.equal(resumed.response?.executionOutcome, 'confirmed');
    assert.equal(resumed.response?.interruptedForApproval, false);
    assert.equal(resumed.response?.threadId, threadId);
    assert.equal(executions, 1);
    assert.equal(persistedMessages.get(assistantMessageId)?.proposal.id, proposal.id);
    assert.equal(persistedMessages.get(assistantMessageId)?.proposal.version, proposal.version);
  } finally {
    await poolA.end();
    await poolB.end();
  }
});

test('PostgresSaver recovers onboarding state across independent graph instances without duplicate extraction', { skip: !PG_URL ? 'Set NEMO_BACKEND_PG_URL to a disposable PostgreSQL 16 database' : false }, async () => {
  const poolA = createPgPool({ databaseUrl: PG_URL!, pgPoolMax: 3, pgIdleTimeoutMs: 5000, pgConnectTimeoutMs: 5000 });
  const poolB = createPgPool({ databaseUrl: PG_URL!, pgPoolMax: 3, pgIdleTimeoutMs: 5000, pgConnectTimeoutMs: 5000 });
  const threadId = buildUserScopedThreadId(USER_A, `onboarding-pg-${Date.now()}`);
  let decisions = 0;
  let userMessages = 0;
  const deps: any = {
    context: async () => context,
    persistence: { saveMessage: async (message: any) => { if (message.role === 'user') userMessages += 1; }, loadProposal: async () => null, confirmProposal: async () => ({ outcome: 'confirmed' as const }) },
    onboarding: { decide: async ({ sourceMessageId }: any) => { decisions += 1; return { decisionId: `pg-decision-${decisions}`, sourceMessageId, kind: 'continue' as const, extraction: { candidates: [{ field: 'primaryGoalTitle' as const, value: 'Emergency fund', sourceMessageId }], ambiguities: [] } }; } },
  };
  try {
    const saverA = await createLangGraphCheckpointer(poolA);
    const graphA = buildConversationGraph(deps, saverA);
    const first = await graphA.invoke({ userId: USER_A, request: { entryPoint: 'onboarding', threadId, message: 'I want to build an emergency fund.', mode: 'onboarding' } }, { configurable: { thread_id: threadId } });
    assert.equal(first.response?.onboardingStatus, 'in_progress');
    assert.equal(decisions, 1);
    const saverB = await createLangGraphCheckpointer(poolB);
    const graphB = buildConversationGraph(deps, saverB);
    const recovered = await graphB.getState({ configurable: { thread_id: threadId } });
    assert.equal(recovered.values.onboardingState.profile.primaryGoalTitle.value, 'Emergency fund');
    assert.equal(recovered.values.onboardingState.profile.primaryGoalTitle.sourceMessageId, first.response?.onboardingDecision?.sourceMessageId);
    const completed = await graphB.invoke({ userId: USER_A, request: { entryPoint: 'onboarding', action: 'complete_onboarding', threadId, message: 'I am ready to finish.', mode: 'onboarding' } }, { configurable: { thread_id: threadId } });
    assert.equal(completed.response?.onboardingCompleted, true);
    assert.equal(decisions, 1);
    assert.equal(userMessages, 2);
    assert.equal(assertThreadIdOwner(threadId, USER_A), true);
    assert.equal(assertThreadIdOwner(threadId, USER_B), false);
  } finally { await poolA.end(); await poolB.end(); }
});

function assertThreadIdOwner(threadId: string, userId: string): boolean {
  return threadId.startsWith(`${userId}:`);
}
