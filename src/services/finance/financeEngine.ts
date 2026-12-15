import {
  AvailableToSpendBreakdown,
  BankAccount,
  Budget,
  BudgetStatusItem,
  FinancialInsight,
  IncomeSource,
  SavingsGoal,
  StatementJob,
  Transaction,
  UserProfile,
} from '../../types/domain';
import {
  formatMoney,
  getCurrentFinancialPeriod,
  normalizeIncomeToMonthly,
} from '../globalisation/locale';

export interface FinanceSnapshotInput {
  profile: UserProfile;
  accounts: BankAccount[];
  incomeSources: IncomeSource[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  statementJobs?: StatementJob[];
  referenceDate?: Date;
}

export function isDateInPeriod(isoDate: string, startIso: string, endIso: string): boolean {
  return isoDate >= startIso && isoDate <= endIso;
}

export function computeMonthlyIncomeMetrics(
  incomeSources: IncomeSource[],
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
): { expectedMonthlyIncome: number; recordedMonthlyIncome: number } {
  const expectedMonthlyIncome = incomeSources
    .filter((src) => src.isActive)
    .reduce((sum, src) => sum + normalizeIncomeToMonthly(src.amount, src.frequency), 0);

  const recordedMonthlyIncome = transactions
    .filter(
      (tx) =>
        tx.kind === 'income' &&
        isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
    )
    .reduce((sum, tx) => sum + tx.amount, 0);

  return {
    expectedMonthlyIncome: Math.round(expectedMonthlyIncome * 100) / 100,
    recordedMonthlyIncome: Math.round(recordedMonthlyIncome * 100) / 100,
  };
}

export function computeBudgetStatuses(
  budgets: Budget[],
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
): BudgetStatusItem[] {
  const periodExpenses = transactions.filter(
    (tx) =>
      tx.kind === 'expense' &&
      isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
  );

  const totalPeriodExpenses = periodExpenses.reduce((sum, tx) => sum + tx.amount, 0);

  return budgets.map((budget) => {
    const spent =
      budget.category.toLowerCase() === 'overall'
        ? totalPeriodExpenses
        : periodExpenses
            .filter((tx) => tx.category.toLowerCase() === budget.category.toLowerCase())
            .reduce((sum, tx) => sum + tx.amount, 0);

    const remaining = budget.monthlyLimit - spent;
    const utilizationPct =
      budget.monthlyLimit > 0 ? Math.round((spent / budget.monthlyLimit) * 1000) / 10 : 0;

    let status: BudgetStatusItem['status'] = 'healthy';
    if (utilizationPct >= 100) {
      status = 'over_budget';
    } else if (utilizationPct >= budget.alertThresholdPct) {
      status = 'attention';
    }

    return {
      budget,
      spent: Math.round(spent * 100) / 100,
      remaining: Math.round(remaining * 100) / 100,
      utilizationPct,
      status,
    };
  });
}

export function computeActualVerifiedBalance(accounts: BankAccount[]): number | null {
  const verifiedOrBankAccounts = accounts.filter(
    (acc) => acc.accountType !== 'credit_card',
  );
  if (verifiedOrBankAccounts.length === 0) return null;
  const sum = verifiedOrBankAccounts.reduce((acc, item) => acc + item.actualBalance, 0);
  return Math.round(sum * 100) / 100;
}

/**
 * Documented Available-to-Spend Formula:
 *
 *   EffectiveMonthlyIncome = max(ExpectedMonthlyIncome, RecordedMonthlyIncome)
 *   RemainingReservedBudgets = sum over category budgets of max(0, budget.monthlyLimit - spentInCategory)
 *   AvailableToSpend =
 *     EffectiveMonthlyIncome
 *     - RecordedMonthlyExpenses
 *     - RemainingReservedBudgets
 *     - MonthlySavingsTarget
 *     - MonthlyDebtPayment
 *
 * Note:
 * - Recorded expenses inside a budgeted category already reduce RemainingReservedBudgets,
 *   so spent + remaining equals max(budgetLimit, spent) with zero double-counting.
 * - Actual bank balances are tracked separately and never mixed silently into cashflow estimates.
 */
export function computeAvailableToSpend(
  input: FinanceSnapshotInput,
): AvailableToSpendBreakdown {
  const refDate = input.referenceDate ?? new Date();
  const period = getCurrentFinancialPeriod(
    input.profile.financialPeriodStartDay,
    refDate,
    input.profile.locale,
  );

  const { expectedMonthlyIncome, recordedMonthlyIncome } = computeMonthlyIncomeMetrics(
    input.incomeSources,
    input.transactions,
    period.startIso,
    period.endIso,
  );

  const recordedMonthlyExpenses = input.transactions
    .filter(
      (tx) =>
        tx.kind === 'expense' &&
        isDateInPeriod(tx.occurredAt, period.startIso, period.endIso),
    )
    .reduce((sum, tx) => sum + tx.amount, 0);

  const budgetStatuses = computeBudgetStatuses(
    input.budgets,
    input.transactions,
    period.startIso,
    period.endIso,
  );

  const plannedCategoryBudgetsRemaining = budgetStatuses
    .filter((b) => b.budget.category.toLowerCase() !== 'overall')
    .reduce((sum, b) => sum + Math.max(0, b.remaining), 0);

  const actualVerifiedBalance = computeActualVerifiedBalance(input.accounts);
  const effectiveMonthlyIncome = Math.max(expectedMonthlyIncome, recordedMonthlyIncome);
  const monthlySavingsCommitment = Math.max(0, input.profile.monthlySavingsTarget || 0);
  const monthlyDebtObligation = Math.max(0, input.profile.monthlyDebtPayment || 0);

  const missingInputs: string[] = [];
  if (effectiveMonthlyIncome <= 0) {
    missingInputs.push('Active monthly income source');
  }
  if (recordedMonthlyExpenses <= 0 && input.budgets.length === 0) {
    missingInputs.push('Recent expenses or category budgets');
  }

  let sufficiencyStatus: AvailableToSpendBreakdown['sufficiencyStatus'] = 'sufficient';
  if (effectiveMonthlyIncome <= 0 && actualVerifiedBalance === null) {
    sufficiencyStatus = 'insufficient';
  } else if (missingInputs.length > 0) {
    sufficiencyStatus = 'partial';
  }

  const rawAvailable =
    sufficiencyStatus === 'insufficient'
      ? 0
      : effectiveMonthlyIncome -
        recordedMonthlyExpenses -
        plannedCategoryBudgetsRemaining -
        monthlySavingsCommitment -
        monthlyDebtObligation;

  const availableToSpend = Math.round(rawAvailable * 100) / 100;

  return {
    availableToSpend,
    actualVerifiedBalance,
    expectedMonthlyIncome,
    recordedMonthlyIncome,
    recordedMonthlyExpenses: Math.round(recordedMonthlyExpenses * 100) / 100,
    plannedCategoryBudgetsRemaining: Math.round(plannedCategoryBudgetsRemaining * 100) / 100,
    monthlySavingsCommitment,
    monthlyDebtObligation,
    formulaDescription:
      'Effective Monthly Income − Recorded Expenses − Remaining Reserved Category Budgets − Savings Target − Monthly Debt Obligations',
    sufficiencyStatus,
    provenance: sufficiencyStatus === 'sufficient' ? 'calculated' : 'estimated',
    missingInputs,
  };
}

export function computeSavingsGoalProgress(
  goal: SavingsGoal,
  referenceDate: Date = new Date(),
): {
  progressPct: number;
  remainingAmount: number;
  monthsRemaining: number;
  requiredMonthlyContribution: number;
  isAchieved: boolean;
} {
  const remainingAmount = Math.max(0, goal.targetAmount - goal.currentAmount);
  const progressPct =
    goal.targetAmount > 0
      ? Math.min(100, Math.round((goal.currentAmount / goal.targetAmount) * 1000) / 10)
      : 0;

  const target = new Date(`${goal.targetDate}T00:00:00Z`);
  const diffDays = Math.max(
    1,
    Math.ceil((target.getTime() - referenceDate.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const monthsRemaining = Math.max(1, Math.ceil(diffDays / 30));
  const requiredMonthlyContribution =
    remainingAmount > 0 ? Math.round((remainingAmount / monthsRemaining) * 100) / 100 : 0;

  return {
    progressPct,
    remainingAmount: Math.round(remainingAmount * 100) / 100,
    monthsRemaining,
    requiredMonthlyContribution,
    isAchieved: goal.targetAmount > 0 && goal.currentAmount >= goal.targetAmount,
  };
}

export function generatePersonalizedInsights(
  input: FinanceSnapshotInput,
): FinancialInsight[] {
  const refDate = input.referenceDate ?? new Date();
  const period = getCurrentFinancialPeriod(
    input.profile.financialPeriodStartDay,
    refDate,
    input.profile.locale,
  );
  const available = computeAvailableToSpend(input);
  const budgets = computeBudgetStatuses(
    input.budgets,
    input.transactions,
    period.startIso,
    period.endIso,
  );
  const currency = input.profile.currency;
  const locale = input.profile.locale;
  const insights: FinancialInsight[] = [];

  if (available.sufficiencyStatus === 'insufficient') {
    insights.push({
      id: 'insight-missing-data',
      title: 'Add income to unlock Available-to-Spend',
      body: 'Nemo needs at least one income source or bank balance before calculating a safe spending estimate.',
      tone: 'attention',
      provenance: 'estimated',
      actionLabel: 'Add Income',
      actionTarget: 'Plan',
    });
  } else if (available.availableToSpend < 0) {
    insights.push({
      id: 'insight-negative-available',
      title: 'Cashflow commitments exceed income',
      body: `Your planned budgets, expenses, savings, and debt payments exceed monthly income by ${formatMoney(Math.abs(available.availableToSpend), currency, locale)}. Consider adjusting discretionary budgets.`,
      tone: 'negative',
      provenance: available.provenance,
      actionLabel: 'Review Plan',
      actionTarget: 'Plan',
    });
  } else if (available.sufficiencyStatus === 'sufficient') {
    insights.push({
      id: 'insight-healthy-headroom',
      title: 'Calm spending headroom',
      body: `After accounting for expenses, reserved budgets, savings, and debt obligations, you have ${formatMoney(available.availableToSpend, currency, locale)} unallocated for ${period.label}.`,
      tone: 'positive',
      provenance: 'calculated',
    });
  }

  for (const item of budgets) {
    if (item.status === 'over_budget') {
      insights.push({
        id: `insight-over-${item.budget.id}`,
        title: `${item.budget.category} budget exceeded`,
        body: `Spent ${formatMoney(item.spent, currency, locale)} against a ${formatMoney(item.budget.monthlyLimit, currency, locale)} limit (${item.utilizationPct}%).`,
        tone: 'negative',
        provenance: 'calculated',
        actionLabel: 'Adjust Budget',
        actionTarget: 'Plan',
      });
    } else if (item.status === 'attention') {
      insights.push({
        id: `insight-warn-${item.budget.id}`,
        title: `${item.budget.category} is at ${item.utilizationPct}%`,
        body: `${formatMoney(item.remaining, currency, locale)} left for the rest of ${period.label}.`,
        tone: 'attention',
        provenance: 'calculated',
      });
    }
  }

  const pendingReviews = (input.statementJobs ?? []).filter(
    (job) => job.stage === 'awaiting_review',
  );
  if (pendingReviews.length > 0) {
    const count = pendingReviews.reduce(
      (sum, job) =>
        sum +
        job.candidates.filter(
          (c) => c.reviewStatus === 'needs_review' || c.reviewStatus === 'ready',
        ).length,
      0,
    );
    if (count > 0) {
      insights.push({
        id: 'insight-statement-review',
        title: `${count} imported transactions waiting for review`,
        body: 'Confirm or edit extracted PDF transactions before Nemo counts them as verified.',
        tone: 'attention',
        provenance: 'imported',
        actionLabel: 'Review',
        actionTarget: 'Activity',
      });
    }
  }

  const topGoal = input.savingsGoals[0];
  if (topGoal) {
    const goalProgress = computeSavingsGoalProgress(topGoal, refDate);
    insights.push({
      id: `insight-goal-${topGoal.id}`,
      title: `${topGoal.title}: ${goalProgress.progressPct}% funded`,
      body: goalProgress.isAchieved
        ? 'Target reached! Nemo is ready to celebrate this milestone with you.'
        : `About ${formatMoney(goalProgress.requiredMonthlyContribution, currency, locale)}/month keeps this goal on track.`,
      tone: goalProgress.isAchieved ? 'positive' : 'neutral',
      provenance: 'calculated',
    });
  }

  return insights.slice(0, 4);
}
