import {
  AvailableToSpendBreakdown,
  BankAccount,
  Budget,
  BudgetStatusItem,
  CurrencyCode,
  FinancialInsight,
  IncomeSource,
  SavingsGoal,
  StatementJob,
  Transaction,
  TransactionNature,
  UserProfile,
} from '../../types/domain';
import {
  formatMoney,
  getCurrentFinancialPeriod,
  normalizeIncomeToMonthlyMinor,
} from '../globalisation/locale';
import {
  addMinor,
  convertMinorUnits,
  fromMinorUnits,
  multiplyMinorRatio,
  percentageOfMinor,
  subtractMinor,
  sumMinor,
  toMinorUnits,
} from './money';

export interface FinanceSnapshotInput {
  profile: UserProfile;
  accounts: BankAccount[];
  incomeSources: IncomeSource[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  statementJobs?: StatementJob[];
  referenceDate?: Date;
  fxRates?: Partial<Record<CurrencyCode, number | string>>;
}

function toTargetCurrencyMinor(
  amount: number,
  sourceCurrency: CurrencyCode | undefined,
  targetCurrency: CurrencyCode,
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): number {
  const from = sourceCurrency ?? targetCurrency;
  const sourceMinor = toMinorUnits(amount, from);
  if (from === targetCurrency) return sourceMinor;
  const rate = fxRates?.[from];
  if (rate !== undefined && rate !== null && rate !== '') {
    return convertMinorUnits(sourceMinor, from, targetCurrency, rate);
  }
  return sourceMinor;
}

/**
 * Reporting month/period rule:
 * Always uses `tx.occurredAt` (transaction date). `tx.postedAt` is preserved for
 * reconciliation and never shifts a transaction across reporting months.
 */
export function isDateInPeriod(isoDate: string, startIso: string, endIso: string): boolean {
  return isoDate >= startIso && isoDate <= endIso;
}

export function getTransactionNature(tx: Transaction): TransactionNature {
  return tx.transactionNature ?? 'standard';
}

export function isEligibleIncomeTransaction(tx: Transaction): boolean {
  return tx.kind === 'income' && getTransactionNature(tx) === 'standard';
}

export function isEligibleExpenseTransaction(tx: Transaction): boolean {
  return tx.kind === 'expense' && getTransactionNature(tx) === 'standard';
}

export function isRefundTransaction(tx: Transaction): boolean {
  return getTransactionNature(tx) === 'refund';
}

export function isSavingsContributionTransaction(tx: Transaction): boolean {
  return getTransactionNature(tx) === 'savings_contribution';
}

export function computeMonthlyIncomeMetrics(
  incomeSources: IncomeSource[],
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): { expectedMonthlyIncome: number; recordedMonthlyIncome: number } {
  const expectedMinor = sumMinor(
    incomeSources
      .filter((src) => src.isActive)
      .map((src) => {
        const srcCurrency = src.currency ?? currency;
        const normalized = normalizeIncomeToMonthlyMinor(src.amount, src.frequency, srcCurrency);
        return srcCurrency === currency || !fxRates?.[srcCurrency]
          ? normalized
          : convertMinorUnits(normalized, srcCurrency, currency, fxRates[srcCurrency]);
      }),
  );

  const recordedMinor = sumMinor(
    transactions
      .filter(
        (tx) =>
          isEligibleIncomeTransaction(tx) &&
          isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
      )
      .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );

  return {
    expectedMonthlyIncome: fromMinorUnits(expectedMinor, currency),
    recordedMonthlyIncome: fromMinorUnits(recordedMinor, currency),
  };
}

export function computePeriodExpenseMetricsMinor(
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): {
  grossExpensesMinor: number;
  refundsMinor: number;
  netExpensesMinor: number;
  savingsContributionsMinor: number;
} {
  const inPeriod = transactions.filter((tx) =>
    isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
  );

  const grossExpensesMinor = sumMinor(
    inPeriod
      .filter(isEligibleExpenseTransaction)
      .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );

  const refundsMinor = sumMinor(
    inPeriod
      .filter(isRefundTransaction)
      .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );

  const savingsContributionsMinor = sumMinor(
    inPeriod
      .filter(isSavingsContributionTransaction)
      .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );

  const netExpensesMinor = Math.max(0, grossExpensesMinor - refundsMinor);

  return {
    grossExpensesMinor,
    refundsMinor,
    netExpensesMinor,
    savingsContributionsMinor,
  };
}

export interface CategorySpendingItem {
  category: string;
  spent: number;
  spentMinor: number;
  sharePct: number;
}

export function computeCategorySpendingBreakdown(
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): CategorySpendingItem[] {
  const inPeriod = transactions.filter((tx) =>
    isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
  );
  const grossByCategory = new Map<string, number>();
  const refundByCategory = new Map<string, number>();

  for (const tx of inPeriod) {
    const amountMinor = toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates);
    if (isEligibleExpenseTransaction(tx)) {
      grossByCategory.set(
        tx.category,
        addMinor(grossByCategory.get(tx.category) ?? 0, amountMinor),
      );
    } else if (isRefundTransaction(tx)) {
      refundByCategory.set(
        tx.category,
        addMinor(refundByCategory.get(tx.category) ?? 0, amountMinor),
      );
    }
  }

  const netEntries: Array<{ category: string; spentMinor: number }> = [];
  for (const [category, grossMinor] of grossByCategory.entries()) {
    const refundMinor = refundByCategory.get(category) ?? 0;
    const netMinor = Math.max(0, grossMinor - refundMinor);
    if (netMinor > 0) {
      netEntries.push({ category, spentMinor: netMinor });
    }
  }

  const totalMinor = sumMinor(netEntries.map((item) => item.spentMinor));
  return netEntries
    .sort((a, b) => b.spentMinor - a.spentMinor)
    .map((item) => ({
      category: item.category,
      spent: fromMinorUnits(item.spentMinor, currency),
      spentMinor: item.spentMinor,
      sharePct: percentageOfMinor(item.spentMinor, totalMinor),
    }));
}

export function getOverallBudgetSummary(
  budgetStatuses: BudgetStatusItem[],
): BudgetStatusItem | null {
  return (
    budgetStatuses.find(
      (item) => item.budget.category.trim().toLowerCase() === 'overall',
    ) ?? null
  );
}

export function computeBudgetStatuses(
  budgets: Budget[],
  transactions: Transaction[],
  periodStartIso: string,
  periodEndIso: string,
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): BudgetStatusItem[] {
  const periodTxs = transactions.filter((tx) =>
    isDateInPeriod(tx.occurredAt, periodStartIso, periodEndIso),
  );
  const periodExpenses = periodTxs.filter(isEligibleExpenseTransaction);
  const periodRefunds = periodTxs.filter(isRefundTransaction);

  const totalGrossMinor = sumMinor(
    periodExpenses.map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );
  const totalRefundMinor = sumMinor(
    periodRefunds.map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, fxRates)),
  );
  const totalNetMinor = Math.max(0, totalGrossMinor - totalRefundMinor);

  return budgets.map((budget) => {
    const budgetCurrency = budget.currency ?? currency;
    const catLower = budget.category.toLowerCase();

    let netSpentMinor: number;
    if (catLower === 'overall') {
      netSpentMinor = totalNetMinor;
    } else {
      const catGrossMinor = sumMinor(
        periodExpenses
          .filter((tx) => tx.category.toLowerCase() === catLower)
          .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, budgetCurrency, fxRates)),
      );
      const catRefundMinor = sumMinor(
        periodRefunds
          .filter((tx) => tx.category.toLowerCase() === catLower)
          .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, budgetCurrency, fxRates)),
      );
      netSpentMinor = Math.max(0, catGrossMinor - catRefundMinor);
    }

    const limitMinor = toMinorUnits(budget.monthlyLimit, budgetCurrency);
    const remainingMinor = limitMinor - netSpentMinor;
    const utilizationPct = percentageOfMinor(netSpentMinor, limitMinor);

    let status: BudgetStatusItem['status'] = 'healthy';
    if (utilizationPct >= 100) {
      status = 'over_budget';
    } else if (utilizationPct >= budget.alertThresholdPct) {
      status = 'attention';
    }

    return {
      budget,
      spent: fromMinorUnits(netSpentMinor, budgetCurrency),
      remaining: fromMinorUnits(remainingMinor, budgetCurrency),
      utilizationPct,
      status,
    };
  });
}

export function computeActualVerifiedBalance(
  accounts: BankAccount[],
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): number | null {
  const assetAccounts = accounts.filter((acc) => acc.accountType !== 'credit_card');
  if (assetAccounts.length === 0) return null;
  const totalMinor = sumMinor(
    assetAccounts.map((item) =>
      toTargetCurrencyMinor(item.actualBalance, item.currency, currency, fxRates),
    ),
  );
  return fromMinorUnits(totalMinor, currency);
}

export function computeCreditCardLiability(
  accounts: BankAccount[],
  currency: CurrencyCode = 'INR',
  fxRates?: Partial<Record<CurrencyCode, number | string>>,
): number {
  const cardAccounts = accounts.filter((acc) => acc.accountType === 'credit_card');
  const totalMinor = sumMinor(
    cardAccounts.map((item) =>
      Math.max(0, toTargetCurrencyMinor(item.actualBalance, item.currency, currency, fxRates)),
    ),
  );
  return fromMinorUnits(totalMinor, currency);
}

export function validateTransactionDomainRules(
  tx: Partial<Transaction>,
  accounts?: BankAccount[],
  existingTransactions?: Transaction[],
): void {
  if (tx.amount === undefined || !Number.isFinite(tx.amount) || tx.amount <= 0) {
    throw new Error('Transaction amount must be greater than zero.');
  }

  const nature = tx.transactionNature ?? 'standard';
  if (
    (nature === 'internal_transfer' || nature === 'credit_card_repayment') &&
    tx.accountId &&
    tx.destinationAccountId &&
    tx.accountId === tx.destinationAccountId
  ) {
    throw new Error('Source and destination accounts must be different for transfers and repayments.');
  }

  if (accounts && accounts.length > 0) {
    const srcAcc = tx.accountId ? accounts.find((a) => a.id === tx.accountId) : undefined;
    const dstAcc = tx.destinationAccountId
      ? accounts.find((a) => a.id === tx.destinationAccountId)
      : undefined;

    if (srcAcc && tx.currency && srcAcc.currency !== tx.currency) {
      throw new Error(
        `Cross-currency transaction on account "${srcAcc.name}" (${tx.currency} vs ${srcAcc.currency}) is not supported without explicit FX settlement.`,
      );
    }
    if (dstAcc && tx.currency && dstAcc.currency !== tx.currency) {
      throw new Error(
        `Cross-currency transfer to account "${dstAcc.name}" (${tx.currency} vs ${dstAcc.currency}) is not supported without explicit FX settlement.`,
      );
    }
    if (srcAcc && dstAcc && srcAcc.currency !== dstAcc.currency) {
      throw new Error(
        `Cross-currency transfer between "${srcAcc.name}" (${srcAcc.currency}) and "${dstAcc.name}" (${dstAcc.currency}) is not supported without explicit FX settlement.`,
      );
    }
  }

  if (nature === 'refund' && tx.originalTransactionId && existingTransactions) {
    const original = existingTransactions.find((t) => t.id === tx.originalTransactionId);
    if (original) {
      if (original.kind !== 'expense' || getTransactionNature(original) !== 'standard') {
        throw new Error('Refunds can only be linked to a standard expense transaction.');
      }
      const currency = original.currency ?? tx.currency ?? 'INR';
      const originalMinor = toMinorUnits(original.amount, currency);
      const priorRefundsMinor = sumMinor(
        existingTransactions
          .filter(
            (t) =>
              t.id !== tx.id &&
              getTransactionNature(t) === 'refund' &&
              t.originalTransactionId === original.id,
          )
          .map((t) => toMinorUnits(t.amount, t.currency ?? currency)),
      );
      const nextRefundMinor = toMinorUnits(tx.amount, tx.currency ?? currency);
      if (priorRefundsMinor + nextRefundMinor > originalMinor) {
        throw new Error('Refund total cannot exceed the original transaction amount.');
      }
    }
  }
}

/**
 * Computes signed minor-unit balance deltas per linked account for a transaction:
 * - Asset accounts (checking, savings, cash): income/refund/transfer-in increase balance; expense/transfer-out/repayment-out/savings-out decrease balance.
 * - Credit card accounts (`actualBalance` represents outstanding liability): expenses increase liability; repayments and refunds reduce liability.
 */
export function computeAccountBalanceDeltasMinor(
  tx: Transaction,
  accounts: BankAccount[],
): Map<string, number> {
  const deltas = new Map<string, number>();
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const nature = getTransactionNature(tx);

  const addDelta = (accountId: string | undefined, sign: 1 | -1, cardSign: 1 | -1) => {
    if (!accountId) return;
    const acc = accountMap.get(accountId);
    if (!acc) return;
    const accCurrency = acc.currency ?? tx.currency;
    const deltaMinor = toMinorUnits(tx.amount, accCurrency);
    const effectiveSign = acc.accountType === 'credit_card' ? cardSign : sign;
    const prev = deltas.get(accountId) ?? 0;
    deltas.set(accountId, addMinor(prev, effectiveSign * deltaMinor));
  };

  if (nature === 'standard') {
    if (tx.kind === 'expense') {
      addDelta(tx.accountId, -1, 1);
    } else {
      addDelta(tx.accountId, 1, -1);
    }
  } else if (nature === 'refund') {
    addDelta(tx.accountId, 1, -1);
  } else if (nature === 'internal_transfer') {
    addDelta(tx.accountId, -1, 1);
    addDelta(tx.destinationAccountId, 1, -1);
  } else if (nature === 'credit_card_repayment') {
    addDelta(tx.accountId, -1, 1);
    addDelta(tx.destinationAccountId, -1, -1);
  } else if (nature === 'savings_contribution') {
    addDelta(tx.accountId, -1, 1);
    addDelta(tx.destinationAccountId, 1, -1);
  }

  return deltas;
}

export function applyTransactionEffectsToAccounts(
  accounts: BankAccount[],
  tx: Transaction,
  direction: 1 | -1 = 1,
  timestamp: string = new Date().toISOString(),
): BankAccount[] {
  const deltas = computeAccountBalanceDeltasMinor(tx, accounts);
  if (deltas.size === 0) return accounts;

  return accounts.map((acc) => {
    const delta = deltas.get(acc.id);
    if (!delta) return acc;
    const currentMinor = toMinorUnits(acc.actualBalance, acc.currency);
    const nextMinor =
      direction === 1 ? addMinor(currentMinor, delta) : subtractMinor(currentMinor, delta);
    return {
      ...acc,
      actualBalance: fromMinorUnits(nextMinor, acc.currency),
      lastReconciledAt: timestamp,
    };
  });
}

export function applyTransactionEffectsToGoals(
  goals: SavingsGoal[],
  tx: Transaction,
  direction: 1 | -1 = 1,
  timestamp: string = new Date().toISOString(),
): SavingsGoal[] {
  if (getTransactionNature(tx) !== 'savings_contribution' || !tx.savingsGoalId) {
    return goals;
  }

  return goals.map((goal) => {
    if (goal.id !== tx.savingsGoalId) return goal;
    const goalCurrency = goal.currency ?? tx.currency;
    const currentMinor = toMinorUnits(goal.currentAmount, goalCurrency);
    const deltaMinor = toMinorUnits(tx.amount, goalCurrency);
    const nextMinor =
      direction === 1
        ? addMinor(currentMinor, deltaMinor)
        : Math.max(0, subtractMinor(currentMinor, deltaMinor));
    return {
      ...goal,
      currentAmount: fromMinorUnits(nextMinor, goalCurrency),
      updatedAt: timestamp,
    };
  });
}

/**
 * Documented Available-to-Spend Formula (Integer Minor Units):
 *
 *   EffectiveMonthlyIncome = max(ExpectedMonthlyIncome, RecordedStandardIncome)
 *   NetRecordedExpenses = max(0, RecordedStandardExpenses - PeriodRefunds)
 *   RemainingReservedBudgets = sum over category budgets of max(0, budget.monthlyLimit - netCategorySpent)
 *   EffectiveSavingsCommitment = max(MonthlySavingsTarget, PeriodSavingsContributions)
 *
 *   AvailableToSpend =
 *     EffectiveMonthlyIncome
 *     - NetRecordedExpenses
 *     - RemainingReservedBudgets
 *     - EffectiveSavingsCommitment
 *     - MonthlyDebtObligation
 *
 * Domain Rules Enforced:
 * 1. Refunds (`transactionNature: 'refund'`) reduce expenses/budget usage rather than inflating income.
 * 2. Internal transfers (`internal_transfer`) and credit-card repayments (`credit_card_repayment`) are excluded from income & expense totals.
 * 3. Savings contributions (`savings_contribution`) are excluded from expenses/budgets and deduplicated against `monthlySavingsTarget`.
 * 4. `occurredAt` determines the period; `postedAt` never alters reporting period assignment.
 * 5. Actual bank balances remain isolated from calculated cashflow estimates.
 */
export function computeAvailableToSpend(
  input: FinanceSnapshotInput,
): AvailableToSpendBreakdown {
  const currency = input.profile.currency;
  const refDate = input.referenceDate ?? new Date();
  const period = getCurrentFinancialPeriod(
    input.profile.financialPeriodStartDay,
    refDate,
    input.profile.locale,
  );

  const expectedIncomeMinor = sumMinor(
    input.incomeSources
      .filter((src) => src.isActive)
      .map((src) => {
        const srcCurrency = src.currency ?? currency;
        const normalized = normalizeIncomeToMonthlyMinor(src.amount, src.frequency, srcCurrency);
        return srcCurrency === currency || !input.fxRates?.[srcCurrency]
          ? normalized
          : convertMinorUnits(normalized, srcCurrency, currency, input.fxRates[srcCurrency]);
      }),
  );

  const recordedIncomeMinor = sumMinor(
    input.transactions
      .filter(
        (tx) =>
          isEligibleIncomeTransaction(tx) &&
          isDateInPeriod(tx.occurredAt, period.startIso, period.endIso),
      )
      .map((tx) => toTargetCurrencyMinor(tx.amount, tx.currency, currency, input.fxRates)),
  );

  const {
    refundsMinor,
    netExpensesMinor,
    savingsContributionsMinor,
  } = computePeriodExpenseMetricsMinor(
    input.transactions,
    period.startIso,
    period.endIso,
    currency,
    input.fxRates,
  );

  const budgetStatuses = computeBudgetStatuses(
    input.budgets,
    input.transactions,
    period.startIso,
    period.endIso,
    currency,
    input.fxRates,
  );

  const plannedBudgetsRemainingMinor = sumMinor(
    budgetStatuses
      .filter((b) => b.budget.category.toLowerCase() !== 'overall')
      .map((b) =>
        toTargetCurrencyMinor(Math.max(0, b.remaining), b.budget.currency, currency, input.fxRates),
      ),
  );

  const actualVerifiedBalance = computeActualVerifiedBalance(
    input.accounts,
    currency,
    input.fxRates,
  );
  const actualBalanceMinor =
    actualVerifiedBalance === null ? null : toMinorUnits(actualVerifiedBalance, currency);

  const effectiveIncomeMinor = Math.max(expectedIncomeMinor, recordedIncomeMinor);
  const unreceivedExpectedIncomeMinor = Math.max(
    0,
    expectedIncomeMinor - recordedIncomeMinor,
  );
  const profileSavingsTargetMinor = toMinorUnits(
    Math.max(0, input.profile.monthlySavingsTarget || 0),
    currency,
  );
  const effectiveSavingsCommitmentMinor = Math.max(
    profileSavingsTargetMinor,
    savingsContributionsMinor,
  );
  const monthlyDebtMinor = toMinorUnits(
    Math.max(0, input.profile.monthlyDebtPayment || 0),
    currency,
  );

  const missingInputs: string[] = [];
  if (effectiveIncomeMinor <= 0) {
    missingInputs.push('Active monthly income source');
  }
  if (netExpensesMinor <= 0 && input.budgets.length === 0) {
    missingInputs.push('Recent expenses or category budgets');
  }

  const rawProjectedAvailableMinor =
    effectiveIncomeMinor -
    netExpensesMinor -
    plannedBudgetsRemainingMinor -
    effectiveSavingsCommitmentMinor -
    monthlyDebtMinor;

  const isUnreceivedWithoutVerifiedCash =
    unreceivedExpectedIncomeMinor > 0 &&
    (actualBalanceMinor === null || actualBalanceMinor < rawProjectedAvailableMinor);

  if (isUnreceivedWithoutVerifiedCash) {
    missingInputs.push('Unreceived expected income');
  }

  let sufficiencyStatus: AvailableToSpendBreakdown['sufficiencyStatus'] = 'sufficient';
  if (effectiveIncomeMinor <= 0 && actualBalanceMinor === null) {
    sufficiencyStatus = 'insufficient';
  } else if (missingInputs.length > 0) {
    sufficiencyStatus = 'partial';
  }

  const availableMinor =
    sufficiencyStatus === 'insufficient' ? 0 : rawProjectedAvailableMinor;

  const receivedCashAvailableMinor =
    recordedIncomeMinor -
    netExpensesMinor -
    plannedBudgetsRemainingMinor -
    effectiveSavingsCommitmentMinor -
    monthlyDebtMinor;

  const currentlyAvailableCashMinor =
    sufficiencyStatus === 'insufficient'
      ? 0
      : actualBalanceMinor !== null
        ? Math.min(availableMinor, actualBalanceMinor)
        : receivedCashAvailableMinor;

  const netCashFlowMinor = recordedIncomeMinor - netExpensesMinor;

  return {
    availableToSpend: fromMinorUnits(availableMinor, currency),
    currentlyAvailableCash: fromMinorUnits(currentlyAvailableCashMinor, currency),
    unreceivedExpectedIncome: fromMinorUnits(unreceivedExpectedIncomeMinor, currency),
    actualVerifiedBalance,
    expectedMonthlyIncome: fromMinorUnits(expectedIncomeMinor, currency),
    recordedMonthlyIncome: fromMinorUnits(recordedIncomeMinor, currency),
    recordedMonthlyExpenses: fromMinorUnits(netExpensesMinor, currency),
    periodRefunds: fromMinorUnits(refundsMinor, currency),
    periodSavingsContributions: fromMinorUnits(savingsContributionsMinor, currency),
    netCashFlow: fromMinorUnits(netCashFlowMinor, currency),
    plannedCategoryBudgetsRemaining: fromMinorUnits(plannedBudgetsRemainingMinor, currency),
    monthlySavingsCommitment: fromMinorUnits(effectiveSavingsCommitmentMinor, currency),
    monthlyDebtObligation: fromMinorUnits(monthlyDebtMinor, currency),
    minorUnits: {
      availableToSpend: availableMinor,
      currentlyAvailableCash: currentlyAvailableCashMinor,
      unreceivedExpectedIncome: unreceivedExpectedIncomeMinor,
      actualVerifiedBalance: actualBalanceMinor,
      expectedMonthlyIncome: expectedIncomeMinor,
      recordedMonthlyIncome: recordedIncomeMinor,
      recordedMonthlyExpenses: netExpensesMinor,
      periodRefunds: refundsMinor,
      periodSavingsContributions: savingsContributionsMinor,
      netCashFlow: netCashFlowMinor,
      plannedCategoryBudgetsRemaining: plannedBudgetsRemainingMinor,
      monthlySavingsCommitment: effectiveSavingsCommitmentMinor,
      monthlyDebtObligation: monthlyDebtMinor,
    },
    formulaDescription:
      'Effective Monthly Income − Net Recorded Expenses − Remaining Reserved Category Budgets − Savings Commitment − Monthly Debt Obligations',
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
  const currency = goal.currency ?? 'INR';
  const targetMinor = toMinorUnits(goal.targetAmount, currency);
  const currentMinor = toMinorUnits(goal.currentAmount, currency);
  const remainingMinor = Math.max(0, targetMinor - currentMinor);
  const progressPct = Math.min(100, percentageOfMinor(currentMinor, targetMinor));

  const target = new Date(`${goal.targetDate}T00:00:00Z`);
  const diffDays = Math.max(
    1,
    Math.ceil((target.getTime() - referenceDate.getTime()) / (1000 * 60 * 60 * 24)),
  );
  const monthsRemaining = Math.max(1, Math.ceil(diffDays / 30));
  const requiredMonthlyMinor =
    remainingMinor > 0 ? multiplyMinorRatio(remainingMinor, 1, monthsRemaining) : 0;

  return {
    progressPct,
    remainingAmount: fromMinorUnits(remainingMinor, currency),
    monthsRemaining,
    requiredMonthlyContribution: fromMinorUnits(requiredMonthlyMinor, currency),
    isAchieved: targetMinor > 0 && currentMinor >= targetMinor,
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
    input.profile.currency,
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
