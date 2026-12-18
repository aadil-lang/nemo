import crypto from 'node:crypto';
import { Annotation, Command, END, START, StateGraph, interrupt } from '@langchain/langgraph';
import { AgentTurnRequest, AgentTurnResponse } from '../../../src/services/ai/agentContracts';
import { NEMO_GRAPH_STATE_VERSION } from '../db/checkpointer';
import { AgentCoreDependencies, runAgentTurn } from './core';
import type { GeminiOnboardingAdapter } from './geminiOnboarding';
import { applyConversationDecision, applyOnboardingCorrections, checkOnboardingVersion, confirmOnboardingFields, createConversationalOnboardingState, prepareProfileReview, skipOptionalOnboardingFields } from '../../../src/services/onboarding/conversationalOnboardingTransitions';
import type { ConversationalOnboardingState, ConversationDecision } from '../../../src/services/onboarding/conversationalOnboardingContracts';

export interface ConversationGraphDependencies extends AgentCoreDependencies {
  rejectProposal?: (input: { messageId: string; proposalId: string; expectedVersion: number }) => Promise<void>;
  onboarding?: { decide: GeminiOnboardingAdapter['decide']; loadState?: (input: { userId: string; threadId: string }) => Promise<ConversationalOnboardingState | null>; saveState?: (state: ConversationalOnboardingState) => Promise<void>; commitState?: (state: ConversationalOnboardingState) => Promise<void> };
}

const ConversationState = Annotation.Root({
  userId: Annotation<string>, request: Annotation<AgentTurnRequest>,
  response: Annotation<AgentTurnResponse | null>({ reducer: (_left, right) => right, default: () => null }),
  executionOutcome: Annotation<'confirmed' | 'already_confirmed' | 'cancelled' | null>({ reducer: (_left, right) => right, default: () => null }),
  onboardingState: Annotation<ConversationalOnboardingState | null>({ reducer: (_left, right) => right, default: () => null }),
  onboardingConflict: Annotation<{ kind: 'profile' | 'onboarding_state'; expectedVersion: number; actualVersion: number } | null>({ reducer: (_left, right) => right, default: () => null }),
});
export type ConversationState = typeof ConversationState.State;

function requireApproval(request: AgentTurnRequest) { if (!request.approval) throw new Error('Approval details are required.'); return request.approval; }

function actionDecision(request: AgentTurnRequest, sourceMessageId: string): ConversationDecision | null {
  if (request.action === 'complete_onboarding') return { decisionId: `complete:${sourceMessageId}`, sourceMessageId, kind: 'finish', extraction: { candidates: [], ambiguities: [] } };
  if (request.action === 'review_onboarding') return { decisionId: `review:${sourceMessageId}`, sourceMessageId, kind: 'summarize', extraction: { candidates: [], ambiguities: [] } };
  if (request.fieldCorrections?.length) return { decisionId: `correction:${sourceMessageId}`, sourceMessageId, kind: 'continue', extraction: { candidates: [], ambiguities: [] } };
  return null;
}

export function buildConversationGraph(deps: ConversationGraphDependencies, checkpointer: NonNullable<Parameters<StateGraph<any>['compile']>[0]>['checkpointer']) {
  const graph = new StateGraph(ConversationState)
    .addNode('understand_and_respond', async (state) => ({ response: await runAgentTurn(state.request, state.userId, deps) }))
    .addNode('approval_gate', async (state) => {
      const response = state.response;
      if (!response?.pendingProposal || !response.userMessageId || !response.assistantMessageId) return {};
      const decision = interrupt({ kind: 'proposal_approval', messageId: response.assistantMessageId, proposalId: response.pendingProposal.id, version: response.pendingProposal.version ?? 1 }) as { decision?: 'approve' | 'reject' } | undefined;
      if (decision?.decision === 'reject') {
        if (!deps.rejectProposal && !deps.persistence.rejectProposal) throw new Error('Proposal rejection is unavailable.');
        await (deps.rejectProposal ?? deps.persistence.rejectProposal!)({ messageId: response.assistantMessageId, proposalId: response.pendingProposal.id, expectedVersion: response.pendingProposal.version ?? 1 });
        return { executionOutcome: 'cancelled' as const, response: { ...response, pendingProposal: undefined, interruptedForApproval: false, executionOutcome: 'cancelled' as const, replyText: 'Cancelled. Nothing was saved.' } };
      }
      if (decision?.decision !== 'approve') throw new Error('An explicit approval or rejection is required.');
      const confirmed = await deps.persistence.confirmProposal({ messageId: response.assistantMessageId, proposalId: response.pendingProposal.id, expectedVersion: response.pendingProposal.version ?? 1 });
      return { executionOutcome: confirmed.outcome, response: { ...response, pendingProposal: undefined, interruptedForApproval: false, executionOutcome: confirmed.outcome, replyText: confirmed.outcome === 'already_confirmed' ? 'That proposal was already confirmed.' : 'Confirmed and saved. Your financial records are updated.', nemoState: 'happy' as const } };
    })
    .addNode('resume_approval', async (state) => {
      const approval = requireApproval(state.request); const proposal = await deps.persistence.loadProposal(approval.messageId, approval.proposalId);
      if (!proposal) throw new Error('Pending proposal not found or inaccessible.');
      const confirmed = await deps.persistence.confirmProposal(approval);
      return { response: { threadId: state.request.threadId || `${state.userId}:default`, graphVersion: NEMO_GRAPH_STATE_VERSION, replyText: confirmed.outcome === 'already_confirmed' ? 'That proposal was already confirmed.' : 'Confirmed and saved. Your financial records are updated.', nemoState: 'happy' as const, followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false, executionOutcome: confirmed.outcome } as AgentTurnResponse, executionOutcome: confirmed.outcome };
    })
    .addNode('onboarding_load_state', async (state) => {
      if (!deps.onboarding) throw new Error('Onboarding workflow is not configured.');
      const threadId = state.request.threadId ?? `${state.userId}:onboarding`; const loaded = await deps.onboarding.loadState?.({ userId: state.userId, threadId });
      return { onboardingState: loaded ?? createConversationalOnboardingState({ authenticatedUserId: state.userId, threadId }) };
    })
    .addNode('onboarding_understand_input', async (state) => {
      if (!deps.onboarding || !state.onboardingState) throw new Error('Onboarding state is unavailable.');
      const sourceMessageId = state.request.clientMessageId ?? crypto.randomUUID();
      await deps.persistence.saveMessage({ id: sourceMessageId, userId: state.userId, role: 'user', content: state.request.message, followUpSuggestions: [], groundedFacts: [] });
      const decision = actionDecision(state.request, sourceMessageId) ?? await deps.onboarding.decide({ state: state.onboardingState, message: state.request.message, sourceMessageId });
      return { response: { onboardingDecision: decision } as AgentTurnResponse };
    })
    .addNode('onboarding_validate_and_apply', async (state) => {
      if (!state.onboardingState || !state.response?.onboardingDecision) throw new Error('Onboarding decision is unavailable.');
      if (state.request.expectedProfileVersion !== undefined) {
        const version = checkOnboardingVersion(state.onboardingState, state.request.expectedProfileVersion);
        if (!version.ok) return { onboardingConflict: { kind: 'profile' as const, expectedVersion: version.expectedVersion, actualVersion: version.actualVersion } };
      }
      const request = state.request; let applied = applyConversationDecision(state.onboardingState, state.response.onboardingDecision);
      if (applied.issues.length) throw new Error(applied.issues.join(' '));
      if (request.fieldCorrections?.length) applied = applyOnboardingCorrections(applied.state, request.fieldCorrections);
      if (request.onboardingSkipFields?.length) applied = skipOptionalOnboardingFields(applied.state, request.onboardingSkipFields);
      if (request.onboardingConfirmFields?.length) applied = confirmOnboardingFields(applied.state, request.onboardingConfirmFields);
      if (applied.issues.length) throw new Error(applied.issues.join(' '));
      return { onboardingState: applied.state };
    })
    .addNode('onboarding_conflict_response', async (state) => ({ response: { threadId: state.onboardingState?.threadId ?? state.request.threadId ?? `${state.userId}:onboarding`, graphVersion: NEMO_GRAPH_STATE_VERSION, replyText: 'Your profile changed elsewhere. I refreshed the latest version; please review it before continuing.', nemoState: 'concerned' as const, followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false, onboardingStage: state.onboardingState?.stage, onboardingStatus: state.onboardingState?.status, onboardingConflict: state.onboardingConflict ?? undefined, profileVersion: state.onboardingState?.profileVersion } as AgentTurnResponse }))
    .addNode('onboarding_persist_state', async (state) => {
      if (!state.onboardingState) throw new Error('Onboarding state is unavailable.');
      await deps.onboarding?.saveState?.(state.onboardingState); if (state.onboardingState.status === 'completed') await deps.onboarding?.commitState?.(state.onboardingState); return {};
    })
    .addNode('onboarding_prepare_response', async (state) => {
      if (!state.onboardingState || !state.response?.onboardingDecision) throw new Error('Onboarding response state is unavailable.');
      const decision = state.response.onboardingDecision; const question = state.onboardingState.conversation.pendingQuestion;
      const replyText = decision.kind === 'finish' ? 'You are all set. You can refine your information anytime.' : decision.summary ?? question?.prompt ?? 'Thanks for sharing that. What would you like to explore next?';
      const response: AgentTurnResponse = { threadId: state.onboardingState.threadId, graphVersion: NEMO_GRAPH_STATE_VERSION, replyText, nemoState: 'idle', followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false, onboardingDecision: decision, onboardingStage: state.onboardingState.stage, onboardingStatus: state.onboardingState.status, onboardingCompleted: state.onboardingState.status === 'completed', onboardingReview: decision.kind === 'summarize' || decision.kind === 'finish' ? prepareProfileReview(state.onboardingState) : undefined, requiresExplicitConsentAction: state.onboardingState.consent.persistedDecision === 'not_decided', profileVersion: state.onboardingState.profileVersion };
      await deps.persistence.saveMessage({ id: crypto.randomUUID(), userId: state.userId, role: 'nemo', content: replyText, nemoState: 'idle', followUpSuggestions: [], groundedFacts: [] }); return { response };
    })
    .addConditionalEdges(START, (state) => state.request.entryPoint === 'onboarding' ? 'onboarding_load_state' : state.request.action === 'approve_proposal' || state.request.action === 'reject_proposal' ? 'resume_approval' : 'understand_and_respond')
    .addConditionalEdges('understand_and_respond', (state) => state.response?.interruptedForApproval ? 'approval_gate' : END)
    .addEdge('onboarding_load_state', 'onboarding_understand_input').addEdge('onboarding_understand_input', 'onboarding_validate_and_apply').addConditionalEdges('onboarding_validate_and_apply', (state) => state.onboardingConflict ? 'onboarding_conflict_response' : 'onboarding_persist_state').addEdge('onboarding_conflict_response', END).addEdge('onboarding_persist_state', 'onboarding_prepare_response').addEdge('onboarding_prepare_response', END).addEdge('approval_gate', END).addEdge('resume_approval', END).compile({ checkpointer });
  return graph;
}

export function resumeApproval(decision: 'approve' | 'reject') { return new Command({ resume: { decision } }); }
