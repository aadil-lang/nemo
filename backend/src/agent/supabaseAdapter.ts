import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AgentContext, AgentTurnPersistence } from './core';
import type { ProposalOutcomeResponse, VersionedProposalRecord } from '../../../src/services/ai/agentContracts';
import { CurrencyCode, UserProfile } from '../../../src/types/domain';
import { rowToUserProfile, userProfileToRow } from '../../../src/services/supabase/mappers';
import { createConversationalOnboardingState, mapConfirmedFieldsToExistingStructures, seedExistingProfile } from '../../../src/services/onboarding/conversationalOnboardingTransitions';
import type { ConversationalOnboardingState } from '../../../src/services/onboarding/conversationalOnboardingContracts';

function rows<T>(value: unknown): T[] { return Array.isArray(value) ? value as T[] : []; }

export function createSupabaseAgentDependencies(options: { supabaseUrl: string; anonKey: string; accessToken: string }) {
  const client = createClient(options.supabaseUrl, options.anonKey, { global: { headers: { Authorization: `Bearer ${options.accessToken}` } } });
  const context = async (userId: string): Promise<AgentContext> => {
    const [profile, accounts, incomes, transactions, budgets, goals] = await Promise.all([
      client.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
      client.from('bank_accounts').select('*').eq('user_id', userId),
      client.from('income_sources').select('*').eq('user_id', userId),
      client.from('transactions').select('*').eq('user_id', userId).order('occurred_at', { ascending: false }).limit(500),
      client.from('budgets').select('*').eq('user_id', userId),
      client.from('savings_goals').select('*').eq('user_id', userId),
    ]);
    const failure = [profile, accounts, incomes, transactions, budgets, goals].find((r) => r.error);
    if (failure?.error) throw new Error(`Financial context retrieval failed: ${failure.error.message}`);
    const p = profile.data as Record<string, unknown> | null;
    const userProfile: UserProfile = {
      id: userId, email: String(p?.email ?? ''), fullName: String(p?.full_name ?? ''), preferredName: String(p?.preferred_name ?? ''),
      country: (p?.country ?? 'IN') as UserProfile['country'], currency: (p?.currency ?? 'INR') as CurrencyCode, locale: String(p?.locale ?? 'en-IN'),
      financialPeriodStartDay: Number(p?.financial_period_start_day ?? 1), employmentType: String(p?.employment_type ?? ''),
      financialLiteracyLevel: (p?.financial_literacy_level ?? 'beginner') as UserProfile['financialLiteracyLevel'], primaryChallenges: Array.isArray(p?.primary_challenges) ? p.primary_challenges as string[] : [],
      monthlySavingsTarget: Number(p?.monthly_savings_target ?? 0), existingDebtTotal: Number(p?.existing_debt_total ?? 0), monthlyDebtPayment: Number(p?.monthly_debt_payment ?? 0),
      themePreference: (p?.theme_preference ?? 'light') as UserProfile['themePreference'], reducedMotionOverride: Boolean(p?.reduced_motion_override),
      notifications: (p?.notifications ?? { budgetWarnings: true, billReminders: true, goalMilestones: true, weeklyCalmSummary: true }) as UserProfile['notifications'],
      consent: { financialDataProcessing: Boolean(p?.consent_financial_processing), aiContextRetrieval: Boolean(p?.consent_ai_context), statementParsing: Boolean(p?.consent_statement_parsing), consentedAt: (p?.consented_at as string | null) ?? null, consentVersion: String(p?.consent_version ?? '1.0') },
      createdAt: String(p?.created_at ?? new Date().toISOString()), updatedAt: String(p?.updated_at ?? new Date().toISOString()),
    };
    if (!userProfile.consent.aiContextRetrieval) throw new Error('AI financial context consent is required.');
    return { userId, profile: userProfile, accounts: rows(accounts.data), incomeSources: rows(incomes.data), transactions: rows(transactions.data), budgets: rows(budgets.data), savingsGoals: rows(goals.data) } as AgentContext;
  };
  const persistence: AgentTurnPersistence = {
    async saveMessage(input) {
      const { error } = await client.from('ai_messages').upsert({ id: input.id, user_id: input.userId, role: input.role, content: input.content, nemo_state: input.nemoState ?? null, follow_up_suggestions: input.followUpSuggestions, grounded_facts: input.groundedFacts, proposal: input.proposal ?? null }, { onConflict: 'id' });
      if (error) throw new Error(`Conversation persistence failed: ${error.message}`);
    },
    async loadProposal(messageId, proposalId) {
      const { data, error } = await client.from('ai_messages').select('proposal').eq('id', messageId).maybeSingle();
      if (error) throw new Error(`Proposal lookup failed: ${error.message}`);
      const proposal = data?.proposal as VersionedProposalRecord | null;
      return proposal?.id === proposalId ? proposal : null;
    },
    async rejectProposal(input) {
      const current = await persistence.loadProposal(input.messageId, input.proposalId);
      if (!current || (current.version ?? 1) !== input.expectedVersion || current.status !== 'pending_confirmation') throw new Error('Proposal is stale, inaccessible, or no longer pending.');
      const { error } = await client.from('ai_messages').update({ proposal: { ...current, status: 'cancelled' } }).eq('id', input.messageId);
      if (error) throw new Error(`Proposal rejection failed: ${error.message}`);
    },
    async confirmProposal(input) {
      const { data, error } = await client.rpc('nemo_confirm_proposal_atomic', { p_message_id: input.messageId, p_proposal_id: input.proposalId, p_expected_version: input.expectedVersion });
      if (error) throw new Error(error.message);
      const result = data as { outcome?: 'confirmed' | 'already_confirmed'; resultEntityId?: string };
      if (result.outcome !== 'confirmed' && result.outcome !== 'already_confirmed') throw new Error('Confirmation returned an invalid outcome.');
      return { outcome: result.outcome, resultEntityId: result.resultEntityId };
    },
    async getProposalOutcome(input): Promise<ProposalOutcomeResponse> {
      const { data: message, error: messageError } = await client
        .from('ai_messages')
        .select('id, user_id, proposal')
        .eq('id', input.messageId)
        .eq('user_id', input.userId)
        .maybeSingle();
      if (messageError) throw new Error(`Proposal outcome lookup failed: ${messageError.message}`);
      const notFound = { status: 'not_found' as const, proposalId: input.proposalId, proposalVersion: input.expectedVersion };
      const proposal = message?.proposal as VersionedProposalRecord | null;
      if (!message || !proposal || proposal.id !== input.proposalId) return notFound;
      const currentVersion = proposal.version ?? 1;
      if (currentVersion !== input.expectedVersion) {
        return { status: 'invalidated', proposalId: input.proposalId, proposalVersion: input.expectedVersion, authoritativeStatus: proposal.status === 'cancelled' ? 'cancelled' : undefined, messageId: input.messageId, reason: 'The proposal version is no longer current.' };
      }
      const { data: execution, error: executionError } = await client
        .from('ai_proposal_executions')
        .select('proposal_id, proposal_version, message_id, result_entity_id, action_type, audit_id, executed_at')
        .eq('user_id', input.userId)
        .eq('proposal_id', input.proposalId)
        .eq('proposal_version', input.expectedVersion)
        .maybeSingle();
      if (executionError) throw new Error(`Proposal execution lookup failed: ${executionError.message}`);
      if (execution) {
        const resultEntityType = String(execution.action_type ?? '').includes('budget')
          ? 'budget' as const
          : String(execution.action_type ?? '').includes('savings_goal')
            ? 'savings_goal' as const
            : 'transaction' as const;
        return { status: 'confirmed', proposalId: input.proposalId, proposalVersion: input.expectedVersion, authoritativeStatus: 'confirmed', messageId: String(execution.message_id), resultEntityId: String(execution.result_entity_id), resultEntityType, auditId: String(execution.audit_id), confirmedAt: String(execution.executed_at) };
      }
      if (proposal.status === 'pending_confirmation') return { status: 'pending', proposalId: input.proposalId, proposalVersion: currentVersion, authoritativeStatus: 'pending_confirmation', messageId: input.messageId };
      if (proposal.status === 'cancelled') return { status: 'rejected', proposalId: input.proposalId, proposalVersion: currentVersion, authoritativeStatus: 'cancelled', messageId: input.messageId, reason: 'The proposal was rejected before execution.' };
      if (proposal.status === 'confirmed') return { status: 'unknown', proposalId: input.proposalId, proposalVersion: currentVersion, authoritativeStatus: 'confirmed', messageId: input.messageId, reason: 'The proposal is marked confirmed but its execution record is unavailable.' };
      return { status: 'invalidated', proposalId: input.proposalId, proposalVersion: currentVersion, messageId: input.messageId, reason: 'The proposal is no longer valid.' };
    },
  };
  const onboarding = {
    async loadState(input: { userId: string; threadId: string }): Promise<ConversationalOnboardingState | null> {
      const { data, error } = await client.from('user_profiles').select('*').eq('id', input.userId).maybeSingle();
      if (error) throw new Error(`Onboarding profile lookup failed: ${error.message}`);
      if (!data) return null;
      const mapped = rowToUserProfile(data as any);
      const stored = (data as any).onboarding_state;
      if (stored && typeof stored === 'object' && typeof stored.stateVersion === 'string' && stored.authenticatedUserId === input.userId) return { ...(stored as ConversationalOnboardingState), threadId: input.threadId };
      return seedExistingProfile(createConversationalOnboardingState({ authenticatedUserId: input.userId, threadId: input.threadId, consentVersion: mapped.profile.consent.consentVersion }), mapped.profile, mapped.onboarding);
    },
    async saveState(state: ConversationalOnboardingState): Promise<void> {
      const { error } = await client.from('user_profiles').update({ onboarding_state: state }).eq('id', state.authenticatedUserId);
      if (error) throw new Error(`Onboarding state persistence failed: ${error.message}`);
    },
    async commitState(state: ConversationalOnboardingState): Promise<void> {
      const { data, error: lookupError } = await client.from('user_profiles').select('*').eq('id', state.authenticatedUserId).maybeSingle();
      if (lookupError || !data) throw new Error(`Onboarding commit lookup failed: ${lookupError?.message ?? 'profile not found'}`);
      const mapped = rowToUserProfile(data as any);
      const committed = mapConfirmedFieldsToExistingStructures(state, mapped.profile, mapped.onboarding);
      const row = userProfileToRow({ ...committed.profile, updatedAt: new Date().toISOString() }, committed.onboarding);
      const { error } = await client.from('user_profiles').update({ ...row, onboarding_state: committed.onboarding }).eq('id', state.authenticatedUserId);
      if (error) throw new Error(`Onboarding profile commit failed: ${error.message}`);
    },
  };
  return { context, persistence, onboarding };
}
