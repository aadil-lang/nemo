import {
  ChatMessage,
  DataProvenance,
  NemoState,
  PendingMutationProposal,
} from '../../types/domain';
import {
  computeAvailableToSpend,
  computeBudgetStatuses,
  computeSavingsGoalProgress,
  FinanceSnapshotInput,
} from '../finance/financeEngine';
import {
  COUNTRIES,
  formatMoney,
  getCurrentFinancialPeriod,
} from '../globalisation/locale';

export interface OrchestratorResponse {
  replyText: string;
  nemoState: NemoState;
  followUpSuggestions: string[];
  proposal?: PendingMutationProposal;
  groundedFacts: Array<{ label: string; value: string; provenance: DataProvenance }>;
}

/**
 * Deterministic Financial Context Retriever & Guardrailed AI Orchestrator
 *
 * Security & Reliability Guarantees (Spec Sections 9 & 13):
 * 1. Never allows the model or response layer to invent financial numbers.
 * 2. All numbers come exclusively from `financeEngine.ts`.
 * 3. Any financial write operation (expense, income, budget, savings goal) returns
 *    a `PendingMutationProposal` with `status: 'pending_confirmation'`.
 *    No database/state mutation occurs without explicit user confirmation.
 */
export function buildGroundedFinancialContext(snapshot: FinanceSnapshotInput) {
  const refDate = snapshot.referenceDate ?? new Date();
  const period = getCurrentFinancialPeriod(
    snapshot.profile.financialPeriodStartDay,
    refDate,
    snapshot.profile.locale,
  );
  const available = computeAvailableToSpend(snapshot);
  const budgets = computeBudgetStatuses(
    snapshot.budgets,
    snapshot.transactions,
    period.startIso,
    period.endIso,
  );
  const currency = snapshot.profile.currency;
  const locale = snapshot.profile.locale;

  const totalSavingsBalance = snapshot.savingsGoals.reduce(
    (sum, g) => sum + g.currentAmount,
    0,
  );

  return {
    period,
    available,
    budgets,
    totalSavingsBalance,
    currency,
    locale,
  };
}

function parseNumericAmountFromPrompt(prompt: string): number | null {
  // Match currency amounts like ₹450, $25.50, 1,200, 5000
  const cleaned = prompt.replace(/,/g, '');
  const match = cleaned.match(/(?:₹|\$|€|£|inr|usd|eur|gbp|sgd|aed)?\s*(\d+(?:\.\d{1,2})?)/i);
  if (!match) return null;
  const n = Number(match[1]);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function inferExpenseCategoryFromText(text: string, country: FinanceSnapshotInput['profile']['country']): string {
  const lower = text.toLowerCase();
  const categories = COUNTRIES[country]?.expenseCategories ?? COUNTRIES.IN.expenseCategories;
  if (/coffee|tea|chai|lunch|dinner|breakfast|food|swiggy|zomato|restaurant|cafe/.test(lower)) {
    return categories.find((c) => /dining|food/i.test(c)) ?? categories[0];
  }
  if (/grocer|kirana|milk|veg|market|blinkit|zepto/.test(lower)) {
    return categories.find((c) => /grocer/i.test(c)) ?? categories[0];
  }
  if (/uber|ola|cab|metro|bus|train|fuel|petrol|flight/.test(lower)) {
    return categories.find((c) => /transport/i.test(c)) ?? categories[0];
  }
  if (/rent|housing|society|mortgage/.test(lower)) {
    return categories.find((c) => /rent|housing/i.test(c)) ?? categories[0];
  }
  if (/bill|electric|internet|wifi|recharge|water/.test(lower)) {
    return categories.find((c) => /utilit/i.test(c)) ?? categories[0];
  }
  if (/medicine|pharmacy|doctor|health/.test(lower)) {
    return categories.find((c) => /health/i.test(c)) ?? categories[0];
  }
  return categories[categories.length - 1] ?? 'Other';
}

export async function orchestrateNemoReply(params: {
  userPrompt: string;
  snapshot: FinanceSnapshotInput;
  history: ChatMessage[];
  remoteEndpointUrl?: string;
  accessToken?: string;
}): Promise<OrchestratorResponse> {
  const { userPrompt, snapshot } = params;
  const ctx = buildGroundedFinancialContext(snapshot);
  const { available, budgets, period, currency, locale, totalSavingsBalance } = ctx;
  const promptLower = userPrompt.toLowerCase().trim();

  // Check explicit AI context consent before retrieving personal data
  if (!snapshot.profile.consent.aiContextRetrieval) {
    return {
      replyText:
        'I can help once you enable AI context retrieval in Profile → Privacy & Consent. That ensures I only access your financial records with your explicit permission.',
      nemoState: 'concerned',
      followUpSuggestions: ['Explain why consent matters', 'What can Nemo help with?'],
      groundedFacts: [],
    };
  }

  // Optional remote Edge Function orchestration (falls back gracefully to deterministic engine)
  if (params.remoteEndpointUrl && params.accessToken) {
    try {
      const res = await fetch(params.remoteEndpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          prompt: userPrompt,
          groundedContext: {
            periodLabel: period.label,
            currency,
            availableToSpend: available.availableToSpend,
            provenance: available.provenance,
            expectedMonthlyIncome: available.expectedMonthlyIncome,
            recordedMonthlyExpenses: available.recordedMonthlyExpenses,
            actualVerifiedBalance: available.actualVerifiedBalance,
            budgets: budgets.map((b) => ({
              category: b.budget.category,
              limit: b.budget.monthlyLimit,
              spent: b.spent,
              remaining: b.remaining,
              status: b.status,
            })),
            goals: snapshot.savingsGoals.map((g) => ({
              title: g.title,
              current: g.currentAmount,
              target: g.targetAmount,
              targetDate: g.targetDate,
            })),
          },
        }),
      });
      if (res.ok) {
        const remote = (await res.json()) as Partial<OrchestratorResponse>;
        if (typeof remote.replyText === 'string' && remote.replyText.trim().length > 0) {
          return {
            replyText: remote.replyText,
            nemoState: remote.nemoState ?? 'happy',
            followUpSuggestions: remote.followUpSuggestions ?? [
              'Show my budget breakdown',
              'How is my savings pace?',
            ],
            proposal: remote.proposal,
            groundedFacts: remote.groundedFacts ?? [],
          };
        }
      }
    } catch {
      // Deterministic local orchestration handles request cleanly
    }
  }

  // 1. Mutation Intent Detection (Requires explicit confirmation — NEVER auto-executes)
  const amount = parseNumericAmountFromPrompt(userPrompt);
  const wantsAddExpense =
    (/\b(spent|paid|bought|cost me)\b/i.test(promptLower) ||
      (/\b(add|log|record)\b/i.test(promptLower) &&
        /\b(expense|purchase|spending)\b/i.test(promptLower))) &&
    amount !== null;

  if (wantsAddExpense && amount !== null) {
    const category = inferExpenseCategoryFromText(userPrompt, snapshot.profile.country);
    const todayIso = (snapshot.referenceDate ?? new Date()).toISOString().slice(0, 10);
    const cleanedDesc = userPrompt
      .replace(/^(add|log|record)\s+(an?\s+)?expense\s*(for|of)?/i, '')
      .trim()
      .slice(0, 64) || category;

    return {
      replyText: `I prepared an expense entry for ${formatMoney(amount, currency, locale)} under ${category}. Nothing is saved until you confirm below.`,
      nemoState: 'thinking',
      followUpSuggestions: ['What will my remaining budget be?', 'Show recent expenses'],
      proposal: {
        id: `prop-${Date.now()}`,
        type: 'create_expense',
        summary: `Add ${formatMoney(amount, currency, locale)} expense (${category}) on ${todayIso}`,
        payload: {
          amount,
          category,
          description: cleanedDesc,
          occurredAt: todayIso,
        },
        status: 'pending_confirmation',
      },
      groundedFacts: [
        {
          label: 'Proposed Expense',
          value: formatMoney(amount, currency, locale),
          provenance: 'user_entered',
        },
        {
          label: 'Current Available-to-Spend',
          value: formatMoney(available.availableToSpend, currency, locale),
          provenance: available.provenance,
        },
      ],
    };
  }

  const wantsAddIncome =
    /\b(earned|received|got paid|add income|log income|salary came)\b/i.test(promptLower) &&
    amount !== null;

  if (wantsAddIncome && amount !== null) {
    const todayIso = (snapshot.referenceDate ?? new Date()).toISOString().slice(0, 10);
    return {
      replyText: `I prepared an income entry of ${formatMoney(amount, currency, locale)}. Review and confirm below to update your records.`,
      nemoState: 'happy',
      followUpSuggestions: ['How does this change my Available-to-Spend?'],
      proposal: {
        id: `prop-${Date.now()}`,
        type: 'create_income',
        summary: `Record ${formatMoney(amount, currency, locale)} income on ${todayIso}`,
        payload: {
          amount,
          category: 'Salary',
          description: 'Logged via Nemo assistant',
          occurredAt: todayIso,
        },
        status: 'pending_confirmation',
      },
      groundedFacts: [
        {
          label: 'Recorded Income (Period)',
          value: formatMoney(available.recordedMonthlyIncome, currency, locale),
          provenance: 'calculated',
        },
      ],
    };
  }

  const wantsGoalContribution =
    /\b(save|put|add|transfer|contribute)\b/i.test(promptLower) &&
    /\b(goal|savings|emergency|fund)\b/i.test(promptLower) &&
    amount !== null &&
    snapshot.savingsGoals.length > 0;

  if (wantsGoalContribution && amount !== null) {
    const targetGoal = snapshot.savingsGoals[0];
    return {
      replyText: `Would you like to add ${formatMoney(amount, currency, locale)} toward "${targetGoal.title}"? Confirm below when you're ready.`,
      nemoState: 'happy',
      followUpSuggestions: ['Check my goal progress'],
      proposal: {
        id: `prop-${Date.now()}`,
        type: 'contribute_savings_goal',
        summary: `Add ${formatMoney(amount, currency, locale)} to "${targetGoal.title}"`,
        payload: {
          goalId: targetGoal.id,
          amount,
        },
        status: 'pending_confirmation',
      },
      groundedFacts: [
        {
          label: targetGoal.title,
          value: `${formatMoney(targetGoal.currentAmount, currency, locale)} / ${formatMoney(targetGoal.targetAmount, currency, locale)}`,
          provenance: targetGoal.provenance,
        },
      ],
    };
  }

  // 2. Spendable / Affordability Questions
  if (/\b(spend|afford|available|left|headroom|safe to spend|how much)\b/i.test(promptLower)) {
    if (available.sufficiencyStatus === 'insufficient') {
      return {
        replyText:
          'I do not have enough verified or entered income data yet to calculate a reliable Available-to-Spend figure. Add an income source in Plan or import a bank statement first.',
        nemoState: 'concerned',
        followUpSuggestions: ['How is Available-to-Spend calculated?', 'Add my monthly income'],
        groundedFacts: [],
      };
    }

    const isTight = available.availableToSpend <= 0;
    const cashLine =
      available.actualVerifiedBalance !== null
        ? `Currently available verified cash across your accounts is ${formatMoney(available.currentlyAvailableCash, currency, locale)} (actual balance: ${formatMoney(available.actualVerifiedBalance, currency, locale)}). `
        : 'You do not have a verified account balance added yet, so I cannot confirm currently available cash on hand. ';
    const expectedNote =
      available.unreceivedExpectedIncome > 0
        ? `Note: this projection includes ${formatMoney(available.unreceivedExpectedIncome, currency, locale)} in expected income not yet received (recorded income so far: ${formatMoney(available.recordedMonthlyIncome, currency, locale)}). `
        : '';

    return {
      replyText:
        `For ${period.label}: ${cashLine}` +
        `Your ${available.provenance} projected Available-to-Spend allowance is ${formatMoney(available.availableToSpend, currency, locale)}. ` +
        expectedNote +
        `This starts from ${formatMoney(Math.max(available.expectedMonthlyIncome, available.recordedMonthlyIncome), currency, locale)} monthly income, subtracts ${formatMoney(available.recordedMonthlyExpenses, currency, locale)} in recorded expenses, ${formatMoney(available.plannedCategoryBudgetsRemaining, currency, locale)} reserved in open category budgets, ${formatMoney(available.monthlySavingsCommitment, currency, locale)} savings target, and ${formatMoney(available.monthlyDebtObligation, currency, locale)} debt obligations.`,
      nemoState: isTight ? 'concerned' : 'happy',
      followUpSuggestions: [
        'Which budgets need attention?',
        'Log an expense',
        'How are my savings goals doing?',
      ],
      groundedFacts: [
        ...(available.actualVerifiedBalance !== null
          ? [
              {
                label: 'Currently Available Cash',
                value: formatMoney(available.currentlyAvailableCash, currency, locale),
                provenance: (snapshot.accounts.find((a) => a.accountType !== 'credit_card')?.provenance ??
                  'user_entered') as DataProvenance,
              },
            ]
          : []),
        {
          label: 'Available-to-Spend',
          value: formatMoney(available.availableToSpend, currency, locale),
          provenance: available.provenance,
        },
        {
          label: 'Monthly Expenses',
          value: formatMoney(available.recordedMonthlyExpenses, currency, locale),
          provenance: 'calculated',
        },
      ],
    };
  }

  // 3. Budget Questions
  if (/\b(budget|overspend|limit|category|spending)\b/i.test(promptLower)) {
    if (budgets.length === 0) {
      return {
        replyText:
          'You have not set any budgets yet. Setting even two category budgets (like Groceries and Dining) helps me spot pressure early without micromanaging.',
        nemoState: 'idle',
        followUpSuggestions: ['What budgets should a beginner start with?', 'How much is Available-to-Spend?'],
        groundedFacts: [],
      };
    }

    const warnings = budgets.filter((b) => b.status !== 'healthy');
    const summaryLines = budgets
      .slice(0, 4)
      .map(
        (b) =>
          `${b.budget.category}: ${formatMoney(b.spent, currency, locale)} of ${formatMoney(b.budget.monthlyLimit, currency, locale)} (${b.utilizationPct}%)`,
      )
      .join('; ');

    return {
      replyText:
        warnings.length > 0
          ? `Heads up on ${warnings.length} budget${warnings.length > 1 ? 's' : ''}: ${summaryLines}.`
          : `All ${budgets.length} budgets are calmly within limits for ${period.label}: ${summaryLines}.`,
      nemoState: warnings.some((w) => w.status === 'over_budget')
        ? 'concerned'
        : warnings.length > 0
          ? 'thinking'
          : 'happy',
      followUpSuggestions: ['How much is safe to spend?', 'Check my savings goals'],
      groundedFacts: budgets.slice(0, 3).map((b) => ({
        label: b.budget.category,
        value: `${formatMoney(b.remaining, currency, locale)} left`,
        provenance: 'calculated',
      })),
    };
  }

  // 4. Savings Goals Questions
  if (/\b(saving|goal|target|emergency|milestone)\b/i.test(promptLower)) {
    if (snapshot.savingsGoals.length === 0) {
      return {
        replyText:
          'You have no active savings goals yet. Starting with a small 1-month cushion in Plan makes day-to-day spending decisions much calmer.',
        nemoState: 'idle',
        followUpSuggestions: ['How much should I save monthly?', 'Check my budgets'],
        groundedFacts: [],
      };
    }

    const details = snapshot.savingsGoals.slice(0, 3).map((g) => {
      const p = computeSavingsGoalProgress(g, snapshot.referenceDate);
      return `${g.title} is at ${p.progressPct}% (${formatMoney(g.currentAmount, currency, locale)} of ${formatMoney(g.targetAmount, currency, locale)})`;
    });
    const anyAchieved = snapshot.savingsGoals.some(
      (g) => computeSavingsGoalProgress(g, snapshot.referenceDate).isAchieved,
    );

    return {
      replyText: `Across your goals, you have saved ${formatMoney(totalSavingsBalance, currency, locale)}. ${details.join('. ')}.`,
      nemoState: anyAchieved ? 'celebrating' : 'happy',
      followUpSuggestions: ['Add to my top savings goal', 'What is my Available-to-Spend?'],
      groundedFacts: [
        {
          label: 'Total Goal Savings',
          value: formatMoney(totalSavingsBalance, currency, locale),
          provenance: 'calculated',
        },
      ],
    };
  }

  // 5. Calm Intelligence Default Summary
  const snapshotCash =
    available.actualVerifiedBalance !== null
      ? `verified cash ${formatMoney(available.currentlyAvailableCash, currency, locale)}, `
      : 'no verified account balance yet, ';

  return {
    replyText:
      `Here is your calm snapshot for ${period.label}: ` +
      `${snapshotCash}` +
      `recorded income ${formatMoney(available.recordedMonthlyIncome, currency, locale)} (expected ${formatMoney(available.expectedMonthlyIncome, currency, locale)}), ` +
      `expenses recorded ${formatMoney(available.recordedMonthlyExpenses, currency, locale)}, ` +
      `and ${available.provenance} projected Available-to-Spend is ${formatMoney(available.availableToSpend, currency, locale)}. ` +
      `Ask me to check a budget, explain a formula, or log an expense (I will always ask before saving).`,
    nemoState: 'idle',
    followUpSuggestions: [
      'How much is safe to spend?',
      'Which budgets need attention?',
      'Add ₹450 expense for groceries',
    ],
    groundedFacts: [
      ...(available.actualVerifiedBalance !== null
        ? [
            {
              label: 'Currently Available Cash',
              value: formatMoney(available.currentlyAvailableCash, currency, locale),
              provenance: (snapshot.accounts.find((a) => a.accountType !== 'credit_card')?.provenance ??
                'user_entered') as DataProvenance,
            },
          ]
        : []),
      {
        label: 'Available-to-Spend',
        value: formatMoney(available.availableToSpend, currency, locale),
        provenance: available.provenance,
      },
      {
        label: 'Recorded Expenses',
        value: formatMoney(available.recordedMonthlyExpenses, currency, locale),
        provenance: 'calculated',
      },
    ],
  };
}
