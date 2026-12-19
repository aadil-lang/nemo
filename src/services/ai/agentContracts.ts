import {
  ChatMessage,
  DataProvenance,
  NemoState,
  OnboardingState,
  PendingMutationProposal,
} from '../../types/domain';
import type {
  ConversationDecision,
  ConversationalOnboardingFieldKey,
  OnboardingAction,
  OnboardingCorrectionRequest,
  OnboardingExtractedField,
} from '../onboarding/conversationalOnboardingContracts';

export type AgentOperatingMode = 'onboarding' | 'companion';
export type WorkflowEntryPoint = 'conversation' | 'onboarding' | 'notification';

export interface ScenarioContextPayload {
  scenarioId: string;
  scenarioType: 'cash_flow';
  version: number;
  assumptions: {
    openingCash: number | null;
    monthlyIncome: number | null;
    monthlyExpenses: number | null;
    monthlySavings: number;
    months: number;
    currency: string;
    incomeOverride: { amount: number; durationMonths: number } | null;
    oneTimeExpense: { month: number; amount: number } | null;
  };
  resultSummary: {
    status: 'projected' | 'insufficient_baseline' | 'invalid_input' | 'overflow';
    endingCash: number | null;
    hasProjectedShortfall: boolean;
    firstShortfallMonth: number | null;
    disclosure: string;
  };
}

export interface ScenarioProposalPayload {
  proposalId: string;
  scenarioId: string;
  baseVersion: number;
  label: string;
  patch: {
    openingCash?: number | null;
    monthlyIncome?: number | null;
    monthlyExpenses?: number | null;
    monthlySavings?: number;
    months?: number;
    incomeOverride?: { amount: number; durationMonths: number } | null;
    oneTimeExpense?: { month: number; amount: number } | null;
  };
  explanation: string;
}

export type ProposalOutcomeStatus = 'confirmed' | 'rejected' | 'pending' | 'invalidated' | 'not_found' | 'unknown';

export interface ProposalOutcomeResponse {
  status: ProposalOutcomeStatus;
  proposalId: string;
  proposalVersion: number;
  authoritativeStatus?: 'confirmed' | 'pending_confirmation' | 'cancelled' | 'invalidated';
  messageId?: string;
  resultEntityId?: string | null;
  resultEntityType?: 'transaction' | 'budget' | 'savings_goal' | null;
  auditId?: string | null;
  confirmedAt?: string | null;
  reason?: string;
}

export interface AgentTurnRequest {
  threadId?: string;
  entryPoint?: WorkflowEntryPoint;
  action?: 'turn' | 'approve_proposal' | 'reject_proposal' | 'revise_proposal' | 'start_onboarding' | 'review_onboarding' | 'complete_onboarding';
  clientMessageId?: string;
  message: string;
  mode: AgentOperatingMode;
  languageHint?: 'auto' | 'en' | 'hi';
  onboardingDraft?: OnboardingState['draft'];
  onboardingAction?: OnboardingAction;
  onboardingStateVersion?: string;
  expectedProfileVersion?: number;
  fieldCorrections?: OnboardingCorrectionRequest[];
  onboardingConfirmFields?: ConversationalOnboardingFieldKey[];
  onboardingSkipFields?: ConversationalOnboardingFieldKey[];
  consentAction?: 'grant' | 'decline' | 'withdraw';
  approval?: {
    messageId: string;
    proposalId: string;
    expectedVersion: number;
  };
  revision?: {
    summary?: string;
    payload?: Record<string, unknown>;
  };
  scenarioContext?: ScenarioContextPayload;
}

export interface AgentTurnResponse {
  threadId: string;
  graphVersion: string;
  userMessageId?: string;
  assistantMessageId?: string;
  replyText: string;
  nemoState: NemoState;
  followUpSuggestions: string[];
  groundedFacts: Array<{
    label: string;
    value: string;
    provenance: DataProvenance;
  }>;
  pendingProposal?: VersionedProposalRecord;
  scenarioProposal?: ScenarioProposalPayload;
  extractedOnboardingPatch?: Partial<OnboardingState['draft']>;
  interruptedForApproval: boolean;
  executionOutcome?: 'confirmed' | 'already_confirmed' | 'cancelled';
  onboardingStage?: string;
  onboardingStatus?: string;
  onboardingDecision?: ConversationDecision;
  onboardingReview?: {
    fields: Array<{ field: string; value: unknown; status: string; sourceMessageId: string | null }>;
    missingInformation: string[];
    pendingClarifications: Array<{ id: string; field: string; reason: string; message: string; candidateValues: string[]; sourceMessageId: string }>;
    consentDecision: string;
  };
  onboardingCompleted?: boolean;
  onboardingConflict?: { kind: 'profile' | 'onboarding_state'; expectedVersion: number; actualVersion: number };
  extractedOnboardingFields?: OnboardingExtractedField[];
  missingInformation?: string[];
  pendingClarifications?: string[];
  skippedFields?: string[];
  requiresExplicitConsentAction?: boolean;
  profileVersion?: number;
}

export interface NotificationRunRequest {
  trigger: 'scheduled_daily' | 'scheduled_weekly' | 'event';
  targetUserId?: string;
  eventType?: string;
  idempotencyKey: string;
}

export interface NotificationRunResponse {
  runId: string;
  evaluatedUsers: number;
  notificationsQueued: number;
  suppressedDuplicates: number;
}

export interface VersionedProposalRecord extends PendingMutationProposal {
  userId: string;
  messageId: string;
  version: number;
  approvedAt?: string | null;
  executedAt?: string | null;
}

export function createVersionedProposal(
  proposal: PendingMutationProposal,
  userId: string,
  messageId: string,
  version = 1,
): VersionedProposalRecord {
  return {
    ...proposal,
    userId,
    messageId,
    version,
    approvedAt: null,
    executedAt: null,
  };
}

/**
 * Editing a proposal invalidates any prior approval by bumping its version
 * and resetting status back to `pending_confirmation`.
 */
export function reviseProposalVersion(
  existing: VersionedProposalRecord,
  patch: { summary?: string; payload?: Record<string, unknown> },
): VersionedProposalRecord {
  return {
    ...existing,
    summary: patch.summary ?? existing.summary,
    payload: patch.payload ? { ...existing.payload, ...patch.payload } : existing.payload,
    status: 'pending_confirmation',
    version: existing.version + 1,
    approvedAt: null,
    executedAt: null,
  };
}

/**
 * Validates that an approval applies to the exact proposal owner, exact version,
 * and has not already been executed or cancelled.
 * A LangGraph interrupt is never authorization on its own.
 */
export function validateProposalApproval(input: {
  proposal: VersionedProposalRecord;
  authenticatedUserId: string;
  expectedVersion: number;
}): { ok: true } | { ok: false; reason: string } {
  const { proposal, authenticatedUserId, expectedVersion } = input;
  if (!authenticatedUserId || proposal.userId !== authenticatedUserId) {
    return { ok: false, reason: 'Proposal does not belong to the authenticated user.' };
  }
  if (proposal.version !== expectedVersion) {
    return {
      ok: false,
      reason: 'Proposal was edited after presentation and requires fresh confirmation.',
    };
  }
  if (proposal.status === 'confirmed' || proposal.executedAt) {
    return { ok: false, reason: 'Proposal has already been executed.' };
  }
  if (proposal.status !== 'pending_confirmation') {
    return { ok: false, reason: 'Proposal is no longer awaiting confirmation.' };
  }
  return { ok: true };
}

export function chatMessageHasPendingProposal(msg: ChatMessage): boolean {
  return Boolean(msg.proposal && msg.proposal.status === 'pending_confirmation');
}
