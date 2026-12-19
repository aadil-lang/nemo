import crypto from 'node:crypto';
import { computeAvailableToSpend, FinanceSnapshotInput } from '../../../src/services/finance/financeEngine';
import { formatMoney } from '../../../src/services/globalisation/locale';
import { CurrencyCode, DataProvenance, NemoState, PendingMutationProposal } from '../../../src/types/domain';
import type { ScenarioLlmAdapter } from './scenarioLlm';
import { AgentTurnRequest, AgentTurnResponse, ProposalOutcomeResponse, ScenarioContextPayload, ScenarioProposalPayload, VersionedProposalRecord, createVersionedProposal, reviseProposalVersion } from '../../../src/services/ai/agentContracts';

export interface AgentContext extends FinanceSnapshotInput {
  userId: string;
}

export interface AgentTurnPersistence {
  saveMessage(input: {
    id: string;
    userId: string;
    role: 'user' | 'nemo';
    content: string;
    nemoState?: NemoState;
    followUpSuggestions: string[];
    groundedFacts: AgentTurnResponse['groundedFacts'];
    proposal?: VersionedProposalRecord;
  }): Promise<void>;
  loadProposal(messageId: string, proposalId: string): Promise<VersionedProposalRecord | null>;
  rejectProposal?(input: { messageId: string; proposalId: string; expectedVersion: number }): Promise<void>;
  confirmProposal(input: { messageId: string; proposalId: string; expectedVersion: number }): Promise<{ outcome: 'confirmed' | 'already_confirmed'; resultEntityId?: string }>;
  getProposalOutcome?(input: { userId: string; messageId: string; proposalId: string; expectedVersion: number }): Promise<ProposalOutcomeResponse>;
}

export interface AgentCoreDependencies {
  context: (userId: string) => Promise<AgentContext>;
  persistence: AgentTurnPersistence;
  scenarioLlm?: ScenarioLlmAdapter;
  now?: () => Date;
}

const moneyPattern = /(?:₹|rs\.?|inr\s*)\s*([\d,]+(?:\.\d{1,2})?)|\b([\d,]+(?:\.\d{1,2})?)\s*(?:rupees?|inr)\b/i;

function amountFrom(text: string): number | null {
  const match = text.match(moneyPattern);
  if (!match) return null;
  const value = Number((match[1] ?? match[2]).replace(/,/g, ''));
  return Number.isFinite(value) && value > 0 ? value : null;
}

function categoryFrom(text: string, fallback: string): string {
  const match = text.match(/(?:for|on)\s+([a-z][a-z &'-]{1,40})/i);
  return match?.[1]?.trim().replace(/[.!?]+$/, '') || fallback;
}

function proposalFor(text: string, userId: string, messageId: string, currency: CurrencyCode): VersionedProposalRecord | null {
  const lower = text.toLowerCase();
  const amount = amountFrom(text);
  if (/\b(add|log|record|save)\b/.test(lower) && /\b(expense|spent|spend|purchase)\b/.test(lower)) {
    if (amount === null) return null;
    const category = categoryFrom(text, 'Other');
    return createVersionedProposal({ id: crypto.randomUUID(), type: 'create_expense', summary: `Add ${formatMoney(amount, currency, 'en-IN')} expense for ${category}`, payload: { amount, currency, category, description: category }, status: 'pending_confirmation' }, userId, messageId);
  }
  if (/\b(add|log|record|save)\b/.test(lower) && /\b(income|salary|earned)\b/.test(lower)) {
    if (amount === null) return null;
    const category = categoryFrom(text, 'Income');
    return createVersionedProposal({ id: crypto.randomUUID(), type: 'create_income', summary: `Add ${formatMoney(amount, currency, 'en-IN')} income`, payload: { amount, currency, category, description: category }, status: 'pending_confirmation' }, userId, messageId);
  }
  if (/\b(budget|limit)\b/.test(lower)) {
    if (amount === null) return null;
    const category = categoryFrom(text, 'Other');
    return createVersionedProposal({ id: crypto.randomUUID(), type: 'create_budget', summary: `Set a ${formatMoney(amount, currency, 'en-IN')} monthly budget for ${category}`, payload: { monthlyLimit: amount, currency, category }, status: 'pending_confirmation' }, userId, messageId);
  }
  if (/\b(contribute|put|add)\b/.test(lower) && /\b(goal|savings)\b/.test(lower)) {
    if (amount === null) return null;
    const title = categoryFrom(text, 'savings goal');
    return createVersionedProposal({ id: crypto.randomUUID(), type: 'contribute_savings_goal', summary: `Contribute ${formatMoney(amount, currency, 'en-IN')} to ${title}`, payload: { amount, currency, goalTitle: title }, status: 'pending_confirmation' }, userId, messageId);
  }
  if (/\b(save|savings)\b/.test(lower) && /\b(goal|target)\b/.test(lower)) {
    if (amount === null) return null;
    const title = categoryFrom(text, 'Savings goal');
    return createVersionedProposal({ id: crypto.randomUUID(), type: 'create_savings_goal', summary: `Create a ${formatMoney(amount, currency, 'en-IN')} savings goal for ${title}`, payload: { targetAmount: amount, currency, title, targetDate: new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10) }, status: 'pending_confirmation' }, userId, messageId);
  }
  return null;
}

function groundedAvailable(context: AgentContext): { replyText: string; facts: AgentTurnResponse['groundedFacts'] } {
  const available = computeAvailableToSpend(context);
  const currency = context.profile.currency;
  const replyText = `Your calculated Available-to-Spend is ${formatMoney(available.availableToSpend, currency, context.profile.locale)}. Currently available cash is ${formatMoney(available.currentlyAvailableCash, currency, context.profile.locale)}. ${available.sufficiencyStatus === 'sufficient' ? 'This is based on your stored financial records.' : `I’m missing ${available.missingInputs.join(', ')} for a more complete figure.`}`;
  return { replyText, facts: [{ label: 'Available-to-Spend', value: formatMoney(available.availableToSpend, currency, context.profile.locale), provenance: available.provenance }, { label: 'Currently Available Cash', value: formatMoney(available.currentlyAvailableCash, currency, context.profile.locale), provenance: available.actualVerifiedBalance === null ? 'calculated' : 'verified' }] };
}

export async function runAgentTurn(request: AgentTurnRequest, userId: string, deps: AgentCoreDependencies): Promise<AgentTurnResponse> {
  if (request.entryPoint && request.entryPoint !== 'conversation') throw new Error('Only the conversation workflow is available.');
  const context = await deps.context(userId);
  const messageId = request.clientMessageId || crypto.randomUUID();
  await deps.persistence.saveMessage({ id: messageId, userId, role: 'user', content: request.message, followUpSuggestions: [], groundedFacts: [] });

  if (request.action === 'approve_proposal') {
    if (!request.approval) throw new Error('Approval details are required.');
    const result = await deps.persistence.confirmProposal(request.approval);
    return { threadId: request.threadId || `${userId}:default`, graphVersion: '2026-12-17.v1', replyText: result.outcome === 'already_confirmed' ? 'That proposal was already confirmed.' : 'Confirmed and saved. Your financial records are updated.', nemoState: 'happy', followUpSuggestions: [], groundedFacts: [], interruptedForApproval: false, executionOutcome: result.outcome };
  }

  if (request.action === 'revise_proposal') {
    if (!request.approval || !request.revision) throw new Error('Revision details are required.');
    const existing = await deps.persistence.loadProposal(request.approval.messageId, request.approval.proposalId);
    if (!existing || existing.userId !== userId) throw new Error('Pending proposal not found or inaccessible.');
    if ((existing.version ?? 1) !== request.approval.expectedVersion || existing.status !== 'pending_confirmation') throw new Error('Proposal is stale or no longer pending.');
    const revised = reviseProposalVersion(existing, request.revision);
    await deps.persistence.saveMessage({ id: request.approval.messageId, userId, role: 'nemo', content: `Updated proposal: ${revised.summary}. Please confirm before I save it.`, nemoState: 'thinking', followUpSuggestions: ['Confirm this proposal', 'Cancel this proposal'], groundedFacts: [], proposal: revised });
    return { threadId: request.threadId || `${userId}:default`, graphVersion: '2026-12-17.v1', assistantMessageId: request.approval.messageId, replyText: `Updated proposal: ${revised.summary}. Please confirm before I save it.`, nemoState: 'thinking', followUpSuggestions: ['Confirm this proposal', 'Cancel this proposal'], groundedFacts: [], pendingProposal: revised, interruptedForApproval: true };
  }

  const lower = request.message.toLowerCase();
  let replyText = 'I can help you understand your money, check Available-to-Spend, or prepare a change for your confirmation.';
  let facts: AgentTurnResponse['groundedFacts'] = [];
  let proposal: VersionedProposalRecord | undefined;
  let scenarioProposal: ScenarioProposalPayload | undefined;

  if (request.scenarioContext) {
    const sc = request.scenarioContext;
    if (deps.scenarioLlm) {
      const llmReply = await deps.scenarioLlm.respond({
        message: request.message,
        scenarioContext: sc,
      });
      replyText = llmReply.replyText;
      scenarioProposal = llmReply.scenarioProposal;
      facts = [
        { label: 'Scenario Version', value: `v${sc.version} (${sc.assumptions.months} mo)`, provenance: 'calculated' },
      ];
    } else {
      const scenarioReply = handleScenarioTurn(request.message, sc);
      replyText = scenarioReply.replyText;
      facts = scenarioReply.facts;
      scenarioProposal = scenarioReply.scenarioProposal;
    }
  } else if (/available.?to.?spend|safe to spend|how much can i spend/.test(lower)) ({ replyText, facts } = groundedAvailable(context));
  else if (/\b(add|log|record|save|set|create|contribute|put)\b/.test(lower) && /\b(expense|spent|spend|purchase|income|salary|earned|budget|limit|goal|target|savings)\b/.test(lower)) {
    proposal = proposalFor(request.message, userId, messageId, context.profile.currency) ?? undefined;
    replyText = proposal ? `I’ve prepared this change: ${proposal.summary}. Please confirm before I save it.` : 'What amount should I use? Please include the amount and what it is for.';
  }
  const assistantId = crypto.randomUUID();
  await deps.persistence.saveMessage({ id: assistantId, userId, role: 'nemo', content: replyText, nemoState: proposal ? 'thinking' : 'idle', followUpSuggestions: ['What is my Available-to-Spend?', 'Which budgets need attention?'], groundedFacts: facts, proposal });
  return { threadId: request.threadId || `${userId}:default`, graphVersion: '2026-12-17.v1', userMessageId: messageId, assistantMessageId: assistantId, replyText, nemoState: proposal ? 'thinking' : 'idle', followUpSuggestions: ['What is my Available-to-Spend?', 'Which budgets need attention?'], groundedFacts: facts, pendingProposal: proposal, scenarioProposal, interruptedForApproval: Boolean(proposal) };
}

function handleScenarioTurn(
  rawMessage: string,
  sc: ScenarioContextPayload,
): {
  replyText: string;
  facts: AgentTurnResponse['groundedFacts'];
  scenarioProposal?: ScenarioProposalPayload;
} {
  const lower = rawMessage.trim().toLowerCase();
  const cur = (sc.assumptions.currency === 'USD' || sc.assumptions.currency === 'EUR' || sc.assumptions.currency === 'GBP'
    ? sc.assumptions.currency
    : 'INR') as CurrencyCode;
  const facts: AgentTurnResponse['groundedFacts'] = [
    { label: 'Scenario Version', value: `v${sc.version} (${sc.assumptions.months} mo)`, provenance: 'calculated' },
  ];
  if (sc.resultSummary.endingCash !== null) {
    facts.push({
      label: 'Projected Ending Cash',
      value: formatMoney(sc.resultSummary.endingCash, cur, 'en-IN'),
      provenance: 'estimated',
    });
  }

  const breakMatch = lower.match(/(\d+)\s*[- ]?\s*month[s]?\s*(?:career\s*)?break|break\s*(?:for|of)\s*(\d+)\s*month/);
  if (breakMatch) {
    const dur = Number(breakMatch[1] ?? breakMatch[2]);
    if (Number.isInteger(dur) && dur >= 1 && dur <= sc.assumptions.months) {
      return {
        replyText: `I can test a ${dur}-month career break on this simulation. Please confirm if you’d like me to apply it — nothing changes until you approve.`,
        facts,
        scenarioProposal: {
          proposalId: crypto.randomUUID(),
          scenarioId: sc.scenarioId,
          baseVersion: sc.version,
          label: `Set career break duration to ${dur} ${dur === 1 ? 'month' : 'months'} (0 income)`,
          patch: { incomeOverride: { amount: 0, durationMonths: dur } },
          explanation: 'Updates the hypothetical income-interruption duration only; real financial records are untouched.',
        },
      };
    }
    return {
      replyText: `Please choose a break duration between 1 and ${sc.assumptions.months} months for this projection.`,
      facts,
    };
  }

  const expenseMatch = lower.match(/expense[s]?\s*(?:to|of|=)?\s*([\d,]+(?:\.\d{1,2})?)/);
  if (expenseMatch) {
    const val = Number(expenseMatch[1].replace(/,/g, ''));
    if (Number.isFinite(val) && val >= 0) {
      return {
        replyText: `I’ve prepared a hypothetical change to set monthly expenses to ${formatMoney(val, cur, 'en-IN')}. Confirm to recalculate the projection.`,
        facts,
        scenarioProposal: {
          proposalId: crypto.randomUUID(),
          scenarioId: sc.scenarioId,
          baseVersion: sc.version,
          label: `Set monthly expenses to ${formatMoney(val, cur, 'en-IN')}`,
          patch: { monthlyExpenses: val },
          explanation: 'Hypothetical assumption update only; does not change recorded transactions or budgets.',
        },
      };
    }
  }

  if (sc.resultSummary.status === 'insufficient_baseline') {
    return {
      replyText: 'Your career-break simulation is missing opening cash, monthly income, or monthly expenses. Add those assumptions in the workspace and I’ll walk through the projection with you.',
      facts,
    };
  }
  if (sc.resultSummary.hasProjectedShortfall) {
    return {
      replyText: `Based on your current simulation (v${sc.version}), projected liquid cash hits a shortfall in Month ${sc.resultSummary.firstShortfallMonth}. We can explore a shorter break or lower monthly expenses — remember this is a scenario estimate, not an actual overdraft.`,
      facts,
    };
  }
  const ending = sc.resultSummary.endingCash !== null ? formatMoney(sc.resultSummary.endingCash, cur, 'en-IN') : 'available';
  return {
    replyText: `Based on your current simulation (v${sc.version}), your projected liquid cash stays positive over ${sc.assumptions.months} months and ends around ${ending}. ${sc.resultSummary.disclosure}`,
    facts,
  };
}
