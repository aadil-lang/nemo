import {
  MonthlyCashFlowSimulationResult,
  parseCurrencyInput,
  simulateMonthlyCashFlow,
} from './financeEngine';
import type { ScenarioContextPayload, ScenarioProposalPayload } from '../ai/agentContracts';
import type { CurrencyCode, PrimaryTab } from '../../types/domain';

export interface ActiveScenarioAssumptions {
  openingCash: number | null;
  monthlyIncome: number | null;
  monthlyExpenses: number | null;
  monthlySavings: number;
  months: number;
  currency: CurrencyCode;
  incomeOverride: { amount: number; durationMonths: number } | null;
  oneTimeExpense: { month: number; amount: number } | null;
}

export interface ActiveScenarioState {
  scenarioId: string;
  scenarioType: 'cash_flow';
  title: string;
  originatingTab: PrimaryTab;
  userId: string;
  version: number;
  updatedAt: string;
  isOpen: boolean;
  assumptions: ActiveScenarioAssumptions;
}

export interface ScenarioAssumptionPatch {
  openingCash?: number | null;
  monthlyIncome?: number | null;
  monthlyExpenses?: number | null;
  monthlySavings?: number;
  months?: number;
  incomeOverride?: { amount: number; durationMonths: number } | null;
  oneTimeExpense?: { month: number; amount: number } | null;
}

export interface ConversationalAssumptionProposal {
  label: string;
  patch: ScenarioAssumptionPatch;
  baseVersion: number;
}

export function createCareerBreakScenario(input: {
  scenarioId: string;
  userId: string;
  originatingTab: PrimaryTab;
  currency: CurrencyCode;
  openingCash: number | null;
  monthlyIncome: number | null;
  monthlyExpenses: number | null;
  monthlySavings?: number;
  breakMonths?: number;
  projectionMonths?: number;
  nowIso?: string;
}): ActiveScenarioState {
  const months = Math.min(24, Math.max(1, input.projectionMonths ?? 12));
  const breakMonths = Math.min(months, Math.max(1, input.breakMonths ?? 3));
  return {
    scenarioId: input.scenarioId,
    scenarioType: 'cash_flow',
    title: 'Career Break / Income Interruption',
    originatingTab: input.originatingTab,
    userId: input.userId,
    version: 1,
    updatedAt: input.nowIso ?? new Date().toISOString(),
    isOpen: true,
    assumptions: {
      openingCash: input.openingCash,
      monthlyIncome: input.monthlyIncome,
      monthlyExpenses: input.monthlyExpenses,
      monthlySavings: input.monthlySavings ?? 0,
      months,
      currency: input.currency,
      incomeOverride: { amount: 0, durationMonths: breakMonths },
      oneTimeExpense: null,
    },
  };
}

export function deriveActiveScenarioResult(
  scenario: ActiveScenarioState,
): MonthlyCashFlowSimulationResult {
  return simulateMonthlyCashFlow({
    openingCash: scenario.assumptions.openingCash,
    monthlyIncome: scenario.assumptions.monthlyIncome,
    monthlyExpenses: scenario.assumptions.monthlyExpenses,
    monthlySavings: scenario.assumptions.monthlySavings,
    months: scenario.assumptions.months,
    currency: scenario.assumptions.currency,
    incomeOverride: scenario.assumptions.incomeOverride,
    oneTimeExpense: scenario.assumptions.oneTimeExpense,
  });
}

export function updateActiveScenarioAssumptions(
  current: ActiveScenarioState | null,
  expectedVersion: number,
  patch: ScenarioAssumptionPatch,
  nowIso: string = new Date().toISOString(),
): { ok: true; next: ActiveScenarioState } | { ok: false; reason: 'missing' | 'stale_version' | 'invalid_assumption' } {
  if (!current) return { ok: false, reason: 'missing' };
  if (current.version !== expectedVersion) {
    return { ok: false, reason: 'stale_version' };
  }

  const nextAssumptions: ActiveScenarioAssumptions = {
    ...current.assumptions,
    ...patch,
  };

  if (
    !Number.isInteger(nextAssumptions.months) ||
    nextAssumptions.months < 1 ||
    nextAssumptions.months > 24 ||
    (nextAssumptions.openingCash !== null &&
      (!Number.isFinite(nextAssumptions.openingCash))) ||
    (nextAssumptions.monthlyIncome !== null &&
      (!Number.isFinite(nextAssumptions.monthlyIncome) || nextAssumptions.monthlyIncome < 0)) ||
    (nextAssumptions.monthlyExpenses !== null &&
      (!Number.isFinite(nextAssumptions.monthlyExpenses) || nextAssumptions.monthlyExpenses < 0)) ||
    !Number.isFinite(nextAssumptions.monthlySavings) ||
    nextAssumptions.monthlySavings < 0
  ) {
    return { ok: false, reason: 'invalid_assumption' };
  }

  if (
    nextAssumptions.incomeOverride &&
    (!Number.isInteger(nextAssumptions.incomeOverride.durationMonths) ||
      nextAssumptions.incomeOverride.durationMonths < 1 ||
      nextAssumptions.incomeOverride.durationMonths > nextAssumptions.months ||
      !Number.isFinite(nextAssumptions.incomeOverride.amount) ||
      nextAssumptions.incomeOverride.amount < 0)
  ) {
    return { ok: false, reason: 'invalid_assumption' };
  }

  return {
    ok: true,
    next: {
      ...current,
      version: current.version + 1,
      updatedAt: nowIso,
      assumptions: nextAssumptions,
    },
  };
}

/**
 * Parses explicit conversational requests into a reviewable assumption proposal.
 * Never mutates ActiveScenarioState directly; user confirmation is required.
 */
export function parseConversationalScenarioProposal(
  rawText: string,
  current: ActiveScenarioState,
): ConversationalAssumptionProposal | null {
  const text = rawText.trim().toLowerCase();
  if (!text) return null;

  const breakMatch = text.match(/(\d+)\s*[- ]?\s*month[s]?\s*(?:career\s*)?break|break\s*(?:for|of)\s*(\d+)\s*month/);
  if (breakMatch) {
    const dur = Number(breakMatch[1] ?? breakMatch[2]);
    if (Number.isInteger(dur) && dur >= 1 && dur <= current.assumptions.months) {
      return {
        label: `Set career break duration to ${dur} ${dur === 1 ? 'month' : 'months'} (₹0 income)`,
        patch: { incomeOverride: { amount: 0, durationMonths: dur } },
        baseVersion: current.version,
      };
    }
  }

  const projectMatch = text.match(/project\s*(?:for|over)?\s*(\d+)\s*month/);
  if (projectMatch) {
    const m = Number(projectMatch[1]);
    if (Number.isInteger(m) && m >= 1 && m <= 24) {
      const prevOverride = current.assumptions.incomeOverride;
      return {
        label: `Set projection horizon to ${m} months`,
        patch: {
          months: m,
          incomeOverride: prevOverride
            ? { ...prevOverride, durationMonths: Math.min(prevOverride.durationMonths, m) }
            : null,
        },
        baseVersion: current.version,
      };
    }
  }

  const expenseMatch = text.match(/expense[s]?\s*(?:to|of|=)?\s*([\d,]+(?:\.\d+)?)/);
  if (expenseMatch) {
    const val = parseCurrencyInput(expenseMatch[1]);
    if (val !== null) {
      return {
        label: `Set monthly expenses to ${val.toLocaleString('en-IN')}`,
        patch: { monthlyExpenses: val },
        baseVersion: current.version,
      };
    }
  }

  const savingsMatch = text.match(/saving[s]?\s*(?:to|of|=)?\s*([\d,]+(?:\.\d+)?)/);
  if (savingsMatch) {
    const val = parseCurrencyInput(savingsMatch[1]);
    if (val !== null) {
      return {
        label: `Set monthly savings to ${val.toLocaleString('en-IN')}`,
        patch: { monthlySavings: val },
        baseVersion: current.version,
      };
    }
  }

  return null;
}

export function buildScenarioConversationContext(
  scenario: ActiveScenarioState,
  result: MonthlyCashFlowSimulationResult,
): string {
  const { assumptions } = scenario;
  const breakText = assumptions.incomeOverride
    ? `${assumptions.incomeOverride.durationMonths} mo at ${assumptions.incomeOverride.amount}`
    : 'none';
  const outcomeText =
    result.status !== 'projected'
      ? `status=${result.status}`
      : `ending=${result.months[result.months.length - 1].closingCash}, shortfall=${
          result.hasProjectedShortfall ? `month ${result.firstShortfallMonth}` : 'none'
        }`;
  return `Scenario "${scenario.title}" (id=${scenario.scenarioId}, v${scenario.version}, ${assumptions.months}mo): opening=${assumptions.openingCash ?? 'missing'}, income=${assumptions.monthlyIncome ?? 'missing'}, expenses=${assumptions.monthlyExpenses ?? 'missing'}, savings=${assumptions.monthlySavings}, break=${breakText}. Result: ${outcomeText}. (${result.disclosure})`;
}

export function describeScenarioMeaningfully(
  scenario: ActiveScenarioState,
  result: MonthlyCashFlowSimulationResult,
): string {
  if (result.status === 'insufficient_baseline') {
    return 'Whenever you are ready, add opening cash, income, and expenses so we can explore this break together.';
  }
  if (result.status !== 'projected') {
    return 'Check that the amounts are non-negative and the duration is between 1 and 24 months.';
  }
  const breakMonths = scenario.assumptions.incomeOverride?.durationMonths;
  if (result.hasProjectedShortfall) {
    return `With these assumptions, cash dips below zero in Month ${result.firstShortfallMonth}. We can explore adjusting the break length or monthly expenses together.`;
  }
  return breakMonths
    ? `Under these assumptions, your liquid cash stays positive through a ${breakMonths}-month break and the full ${scenario.assumptions.months}-month view.`
    : `Under these assumptions, your liquid cash stays positive over ${scenario.assumptions.months} months.`;
}

const ALLOWED_PATCH_KEYS = new Set([
  'openingCash',
  'monthlyIncome',
  'monthlyExpenses',
  'monthlySavings',
  'months',
  'incomeOverride',
  'oneTimeExpense',
]);

export function buildScenarioContextPayload(
  scenario: ActiveScenarioState,
  result: MonthlyCashFlowSimulationResult,
): ScenarioContextPayload {
  return {
    scenarioId: scenario.scenarioId,
    scenarioType: scenario.scenarioType,
    version: scenario.version,
    assumptions: { ...scenario.assumptions },
    resultSummary: {
      status: result.status,
      endingCash:
        result.status === 'projected' && result.months.length > 0
          ? result.months[result.months.length - 1].closingCash
          : null,
      hasProjectedShortfall: result.hasProjectedShortfall,
      firstShortfallMonth: result.firstShortfallMonth,
      disclosure: result.disclosure,
    },
  };
}

export function validateScenarioProposal(
  proposal: ScenarioProposalPayload | undefined,
  active: ActiveScenarioState,
): { ok: true; patch: ScenarioAssumptionPatch; label: string; explanation: string; baseVersion: number } | { ok: false; reason: string } {
  if (!proposal) return { ok: false, reason: 'missing' };
  if (proposal.scenarioId !== active.scenarioId) {
    return { ok: false, reason: 'scenario_mismatch' };
  }
  if (proposal.baseVersion !== active.version) {
    return { ok: false, reason: 'stale_version' };
  }
  if (!proposal.patch || typeof proposal.patch !== 'object') {
    return { ok: false, reason: 'invalid_patch' };
  }
  for (const key of Object.keys(proposal.patch)) {
    if (!ALLOWED_PATCH_KEYS.has(key)) {
      return { ok: false, reason: 'unsupported_field' };
    }
  }
  const check = updateActiveScenarioAssumptions(active, proposal.baseVersion, proposal.patch);
  if (!check.ok) {
    return { ok: false, reason: check.reason };
  }
  return {
    ok: true,
    patch: proposal.patch,
    label: proposal.label.slice(0, 160),
    explanation: proposal.explanation.slice(0, 320),
    baseVersion: proposal.baseVersion,
  };
}
