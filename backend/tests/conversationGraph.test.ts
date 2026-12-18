import test from 'node:test';
import assert from 'node:assert/strict';
import { MemorySaver } from '@langchain/langgraph-checkpoint';
import { buildConversationGraph, resumeApproval } from '../src/agent/conversationGraph';
import { createConversationalOnboardingState } from '../../src/services/onboarding/conversationalOnboardingTransitions';

const context = {
  userId: 'user-graph',
  profile: { id: 'user-graph', email: '', fullName: '', preferredName: '', country: 'IN', currency: 'INR', locale: 'en-IN', financialPeriodStartDay: 1, employmentType: '', financialLiteracyLevel: 'beginner', primaryChallenges: [], monthlySavingsTarget: 0, existingDebtTotal: 0, monthlyDebtPayment: 0, themePreference: 'light', reducedMotionOverride: false, notifications: { budgetWarnings: true, billReminders: true, goalMilestones: true, weeklyCalmSummary: true }, consent: { financialDataProcessing: true, aiContextRetrieval: true, statementParsing: true, consentedAt: null, consentVersion: '1' }, createdAt: '', updatedAt: '' },
  accounts: [], incomeSources: [], transactions: [], budgets: [], savingsGoals: [],
} as any;

test('compiled conversation graph interrupts after persistence and resumes with explicit approval', async () => {
  const saved: any[] = [];
  let confirmed = 0;
  const deps: any = {
    context: async () => context,
    persistence: {
      saveMessage: async (message: any) => saved.push(message),
      loadProposal: async (_messageId: string, proposalId: string) => saved.find((m) => m.proposal?.id === proposalId)?.proposal ?? null,
      confirmProposal: async () => { confirmed += 1; return { outcome: 'confirmed' as const }; },
    },
  };
  const graph = buildConversationGraph(deps, new MemorySaver());
  const config = { configurable: { thread_id: 'user-graph:thread-1' } };
  const first = await graph.invoke({ userId: 'user-graph', request: { threadId: 'user-graph:thread-1', message: 'Add ₹450 expense for coffee', mode: 'companion' } }, config);
  assert.equal(first.response?.interruptedForApproval, true);
  assert.equal(confirmed, 0);
  assert.equal((first as any).__interrupt__?.[0]?.value.kind, 'proposal_approval');

  const resumed = await graph.invoke(resumeApproval('approve') as any, config);
  assert.equal(confirmed, 1);
  assert.equal(resumed.response?.executionOutcome, 'confirmed');
  assert.equal(resumed.response?.interruptedForApproval, false);
});

test('compiled conversation graph can reject without executing a proposal', async () => {
  let confirmed = 0;
  const deps: any = {
    context: async () => context,
    persistence: { saveMessage: async () => {}, loadProposal: async () => null, confirmProposal: async () => { confirmed += 1; return { outcome: 'confirmed' as const }; }, rejectProposal: async () => {} },
  };
  const graph = buildConversationGraph(deps, new MemorySaver());
  const config = { configurable: { thread_id: 'user-graph:thread-2' } };
  await graph.invoke({ userId: 'user-graph', request: { threadId: 'user-graph:thread-2', message: 'Add ₹300 expense for tea', mode: 'companion' } }, config);
  const resumed = await graph.invoke(resumeApproval('reject') as any, config);
  assert.equal(confirmed, 0);
  assert.equal(resumed.response?.executionOutcome, 'cancelled');
});

test('onboarding entry point completes an empty profile without entering approval', async () => {
  const saved: any[] = [];
  const graph = buildConversationGraph({
    context: async () => context,
    persistence: { saveMessage: async (m: any) => saved.push(m), loadProposal: async () => null, confirmProposal: async () => ({ outcome: 'confirmed' as const }) },
    onboarding: { decide: async ({ sourceMessageId }: any) => ({ decisionId: 'd-empty', sourceMessageId, kind: 'finish' as const, extraction: { candidates: [], ambiguities: [] } }) },
  } as any, new MemorySaver());
  const result = await graph.invoke({ userId: 'user-graph', request: { entryPoint: 'onboarding', threadId: 'user-graph:onboarding', message: 'I am ready to finish.', mode: 'onboarding', action: 'complete_onboarding' } }, { configurable: { thread_id: 'user-graph:onboarding' } });
  assert.equal(result.response?.onboardingCompleted, true);
  assert.equal(result.response?.interruptedForApproval, false);
  assert.equal(saved.length, 2);
});

test('onboarding applies corrections and confirmation without proposal execution', async () => {
  let confirmed = 0;
  const graph = buildConversationGraph({
    context: async () => context,
    persistence: { saveMessage: async () => {}, loadProposal: async () => null, confirmProposal: async () => { confirmed += 1; return { outcome: 'confirmed' as const }; } },
    onboarding: { decide: async ({ sourceMessageId }: any) => ({ decisionId: 'd-fields', sourceMessageId, kind: 'continue' as const, extraction: { candidates: [{ field: 'monthlyIncomeEstimate', value: 80000, sourceMessageId }], ambiguities: [] }, nextQuestion: { id: 'q-goal', stage: 'goals' as const, field: 'primaryGoalTitle' as const, prompt: 'What would you like to save for?', reason: 'Useful next topic.' } }) },
  } as any, new MemorySaver());
  const result = await graph.invoke({ userId: 'user-graph', request: { entryPoint: 'onboarding', threadId: 'user-graph:onboarding-fields', message: 'I earn 80000 monthly.', mode: 'onboarding' } }, { configurable: { thread_id: 'user-graph:onboarding-fields' } });
  assert.equal(result.response?.onboardingDecision?.nextQuestion?.id, 'q-goal');
  assert.equal(result.response?.onboardingStatus, 'in_progress');
  assert.equal(confirmed, 0);
});

test('onboarding structured field corrections update only the selected field', async () => {
  let persisted: any = null;
  const graph = buildConversationGraph({
    context: async () => context,
    persistence: { saveMessage: async () => {}, loadProposal: async () => null, confirmProposal: async () => ({ outcome: 'confirmed' as const }) },
    onboarding: {
      decide: async ({ sourceMessageId }: any) => ({ decisionId: 'd-correction', sourceMessageId, kind: 'continue' as const, extraction: { candidates: [{ field: 'monthlyIncomeEstimate', value: 80000, sourceMessageId }], ambiguities: [] } }),
      loadState: async () => persisted,
      saveState: async (state: any) => { persisted = state; },
    },
  } as any, new MemorySaver());

  await graph.invoke({ userId: 'user-graph', request: { entryPoint: 'onboarding', threadId: 'user-graph:onboarding-correction', clientMessageId: 'original-1', message: 'I earn 80000 monthly.', mode: 'onboarding' } }, { configurable: { thread_id: 'user-graph:onboarding-correction' } });
  const corrected = await graph.invoke({ userId: 'user-graph', request: { entryPoint: 'onboarding', threadId: 'user-graph:onboarding-correction', clientMessageId: 'correction-1', message: 'Correction', mode: 'onboarding', fieldCorrections: [{ field: 'monthlyIncomeEstimate', value: 90000, sourceMessageId: 'correction-1' }] } }, { configurable: { thread_id: 'user-graph:onboarding-correction' } });

  assert.equal(corrected.response?.onboardingStatus, 'review');
  assert.equal(persisted.profile.monthlyIncomeEstimate.value, 90000);
  assert.equal(persisted.profile.monthlyIncomeEstimate.provenance, 'user_provided');
  assert.equal(persisted.profile.primaryGoalTitle.status, 'not_provided');
});

test('onboarding profile-version conflicts return a recoverable response without persisting stale state', async () => {
  let persisted: any = null;
  const graph = buildConversationGraph({
    context: async () => context,
    persistence: { saveMessage: async () => {}, loadProposal: async () => null, confirmProposal: async () => ({ outcome: 'confirmed' as const }) },
    onboarding: {
      decide: async ({ sourceMessageId }: any) => ({ decisionId: 'd-conflict', sourceMessageId, kind: 'continue' as const, extraction: { candidates: [], ambiguities: [] } }),
      loadState: async () => ({ ...createConversationalOnboardingState({ authenticatedUserId: 'user-graph', threadId: 'user-graph:onboarding-conflict' }), profileVersion: 4 }),
      saveState: async (state: any) => { persisted = state; },
    },
  } as any, new MemorySaver());

  const result = await graph.invoke({ userId: 'user-graph', request: { entryPoint: 'onboarding', threadId: 'user-graph:onboarding-conflict', clientMessageId: 'conflict-1', message: 'Continue', mode: 'onboarding', expectedProfileVersion: 3 } }, { configurable: { thread_id: 'user-graph:onboarding-conflict' } });

  assert.deepEqual(result.response?.onboardingConflict, { kind: 'profile', expectedVersion: 3, actualVersion: 4 });
  assert.equal(persisted, null);
});
