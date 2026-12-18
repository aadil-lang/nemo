import test from 'node:test';
import assert from 'node:assert/strict';
import { AvailableToSpendBreakdown, FinancialInsight } from '../src/types/domain';
import { selectHomePresentation } from '../src/services/finance/homePresentation';

function available(overrides: Partial<AvailableToSpendBreakdown> = {}): AvailableToSpendBreakdown {
  return {
    availableToSpend: 24000,
    currentlyAvailableCash: 18000,
    unreceivedExpectedIncome: 0,
    actualVerifiedBalance: 50000,
    expectedMonthlyIncome: 50000,
    recordedMonthlyIncome: 50000,
    recordedMonthlyExpenses: 16000,
    periodRefunds: 0,
    periodSavingsContributions: 0,
    netCashFlow: 34000,
    plannedCategoryBudgetsRemaining: 6000,
    monthlySavingsCommitment: 4000,
    monthlyDebtObligation: 0,
    minorUnits: {
      availableToSpend: 2400000,
      currentlyAvailableCash: 1800000,
      unreceivedExpectedIncome: 0,
      actualVerifiedBalance: 5000000,
      expectedMonthlyIncome: 5000000,
      recordedMonthlyIncome: 5000000,
      recordedMonthlyExpenses: 1600000,
      periodRefunds: 0,
      periodSavingsContributions: 0,
      netCashFlow: 3400000,
      plannedCategoryBudgetsRemaining: 600000,
      monthlySavingsCommitment: 400000,
      monthlyDebtObligation: 0,
    },
    formulaDescription: 'formula',
    sufficiencyStatus: 'sufficient',
    provenance: 'calculated',
    missingInputs: [],
    ...overrides,
  };
}

function insight(overrides: Partial<FinancialInsight> = {}): FinancialInsight {
  return {
    id: 'insight-healthy-headroom',
    title: 'Calm spending headroom',
    body: 'There is room in the plan.',
    tone: 'positive',
    provenance: 'calculated',
    ...overrides,
  };
}

test('verified cash remains primary and projected allowance is not treated as cash', () => {
  const result = selectHomePresentation({
    availableToSpend: available({ unreceivedExpectedIncome: 12000 }),
    insights: [],
    hasTransactions: true,
    hasAccounts: true,
    hasIncomeSources: true,
  });

  assert.equal(result.primary.kind, 'current_cash');
  assert.ok(/verified account balance/i.test(result.primary.explanation));
});

test('projected allowance states that expected income is not received', () => {
  const result = selectHomePresentation({
    availableToSpend: available({
      actualVerifiedBalance: null,
      unreceivedExpectedIncome: 12000,
      sufficiencyStatus: 'partial',
      provenance: 'estimated',
      missingInputs: ['Unreceived expected income'],
    }),
    insights: [],
    hasTransactions: true,
    hasAccounts: false,
    hasIncomeSources: true,
  });

  assert.equal(result.primary.kind, 'projected_allowance');
  assert.ok(/not been received/i.test(result.primary.explanation));
});

test('insufficient data is explicit and provides at most two supported actions', () => {
  const result = selectHomePresentation({
    availableToSpend: available({
      actualVerifiedBalance: null,
      availableToSpend: 0,
      currentlyAvailableCash: 0,
      sufficiencyStatus: 'insufficient',
      provenance: 'estimated',
      missingInputs: ['Recorded income', 'Verified balance'],
    }),
    insights: [insight({ id: 'insight-missing-data', tone: 'attention' })],
    hasTransactions: false,
    hasAccounts: false,
    hasIncomeSources: false,
  });

  assert.equal(result.primary.kind, 'unavailable');
  assert.deepEqual(result.actions.map((action) => action.key), ['add_income', 'review_plan']);
  assert.ok(result.actions.length <= 2);
});

test('over-budget attention outranks ordinary setup or positive insights', () => {
  const result = selectHomePresentation({
    availableToSpend: available(),
    insights: [
      insight({ id: 'insight-missing-data', tone: 'attention' }),
      insight({ id: 'insight-healthy-headroom', tone: 'positive' }),
      insight({
        id: 'insight-over-food',
        title: 'Food budget exceeded',
        tone: 'negative',
        actionLabel: 'Adjust Budget',
        actionTarget: 'Plan',
      }),
    ],
    hasTransactions: true,
    hasAccounts: true,
    hasIncomeSources: true,
  });

  assert.equal(result.attention?.id, 'insight-over-food');
  assert.deepEqual(result.actions.map((action) => action.key), ['review_plan']);
});

test('no meaningful insight omits attention and keeps one useful action', () => {
  const result = selectHomePresentation({
    availableToSpend: available(),
    insights: [insight()],
    hasTransactions: true,
    hasAccounts: true,
    hasIncomeSources: true,
  });

  assert.equal(result.attention, null);
  assert.deepEqual(result.actions.map((action) => action.key), ['ask_nemo']);
});
