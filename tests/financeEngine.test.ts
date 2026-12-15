import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAvailableToSpend,
  computeBudgetStatuses,
  computeSavingsGoalProgress,
  generatePersonalizedInsights,
} from '../src/services/finance/financeEngine';
import {
  formatMoney,
  getCurrentFinancialPeriod,
  normalizeIncomeToMonthly,
} from '../src/services/globalisation/locale';
import type {
  BankAccount,
  Budget,
  IncomeSource,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '../src/types/domain';

function makeProfile(overrides: Partial<UserProfile> = {}): UserProfile {
  return {
    id: 'user-1',
    email: 'asha@example.com',
    fullName: 'Asha Rao',
    preferredName: 'Asha',
    country: 'IN',
    currency: 'INR',
    locale: 'en-IN',
    financialPeriodStartDay: 1,
    employmentType: 'Salaried',
    financialLiteracyLevel: 'beginner',
    primaryChallenges: ['Spending clarity'],
    monthlySavingsTarget: 15000,
    existingDebtTotal: 120000,
    monthlyDebtPayment: 10000,
    themePreference: 'light',
    reducedMotionOverride: false,
    notifications: {
      budgetWarnings: true,
      billReminders: true,
      goalMilestones: true,
      weeklyCalmSummary: true,
    },
    consent: {
      financialDataProcessing: true,
      aiContextRetrieval: true,
      statementParsing: true,
      consentedAt: '2026-12-01T00:00:00Z',
      consentVersion: '1.0',
    },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

test('Available-to-Spend uses documented formula without double-counting budgeted expenses', () => {
  const profile = makeProfile({
    monthlySavingsTarget: 15000,
    monthlyDebtPayment: 10000,
  });
  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-1',
      userId: 'user-1',
      name: 'Monthly Salary',
      amount: 80000,
      currency: 'INR',
      frequency: 'monthly',
      category: 'Salary',
      isActive: true,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const budgets: Budget[] = [
    {
      id: 'bud-1',
      userId: 'user-1',
      category: 'Groceries & Kirana',
      monthlyLimit: 12000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const transactions: Transaction[] = [
    {
      id: 'tx-1',
      userId: 'user-1',
      kind: 'expense',
      amount: 5000,
      currency: 'INR',
      category: 'Groceries & Kirana',
      description: 'Weekly groceries',
      occurredAt: '2026-12-05',
      provenance: 'user_entered',
      createdAt: '2026-12-05T10:00:00Z',
      updatedAt: '2026-12-05T10:00:00Z',
    },
    {
      id: 'tx-2',
      userId: 'user-1',
      kind: 'expense',
      amount: 2000,
      currency: 'INR',
      category: 'Dining & Chai',
      description: 'Cafe dinner',
      occurredAt: '2026-12-06',
      provenance: 'user_entered',
      createdAt: '2026-12-06T10:00:00Z',
      updatedAt: '2026-12-06T10:00:00Z',
    },
  ];
  const accounts: BankAccount[] = [
    {
      id: 'acc-1',
      userId: 'user-1',
      name: 'HDFC Savings',
      institution: 'HDFC',
      accountType: 'savings',
      currency: 'INR',
      actualBalance: 145000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-10T00:00:00Z',
    },
  ];

  const result = computeAvailableToSpend({
    profile,
    accounts,
    incomeSources,
    transactions,
    budgets,
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  });

  // 80000 - 7000 (recorded expenses) - 7000 (remaining in Groceries budget) - 15000 (savings) - 10000 (debt) = 41000
  assert.equal(result.availableToSpend, 41000);
  assert.equal(result.actualVerifiedBalance, 145000);
  assert.equal(result.sufficiencyStatus, 'sufficient');
  assert.equal(result.provenance, 'calculated');
});

test('Available-to-Spend flags insufficient source data rather than fabricating a number', () => {
  const result = computeAvailableToSpend({
    profile: makeProfile({ monthlySavingsTarget: 0, monthlyDebtPayment: 0 }),
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  });

  assert.equal(result.availableToSpend, 0);
  assert.equal(result.sufficiencyStatus, 'insufficient');
  assert.equal(result.provenance, 'estimated');
  assert.ok(result.missingInputs.length >= 1);
});

test('Budget statuses trigger attention at 80% and over_budget at >= 100%', () => {
  const budgets: Budget[] = [
    {
      id: 'b-1',
      userId: 'user-1',
      category: 'Dining & Chai',
      monthlyLimit: 5000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'b-2',
      userId: 'user-1',
      category: 'Shopping',
      monthlyLimit: 4000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const txs: Transaction[] = [
    {
      id: 't-1',
      userId: 'user-1',
      kind: 'expense',
      amount: 4200,
      currency: 'INR',
      category: 'Dining & Chai',
      description: 'Meals',
      occurredAt: '2026-12-10',
      provenance: 'user_entered',
      createdAt: '2026-12-10T00:00:00Z',
      updatedAt: '2026-12-10T00:00:00Z',
    },
    {
      id: 't-2',
      userId: 'user-1',
      kind: 'expense',
      amount: 4500,
      currency: 'INR',
      category: 'Shopping',
      description: 'Shoes',
      occurredAt: '2026-12-11',
      provenance: 'user_entered',
      createdAt: '2026-12-11T00:00:00Z',
      updatedAt: '2026-12-11T00:00:00Z',
    },
  ];

  const statuses = computeBudgetStatuses(budgets, txs, '2026-12-01', '2026-12-31');
  assert.equal(statuses[0].status, 'attention');
  assert.equal(statuses[1].status, 'over_budget');
  assert.equal(statuses[1].remaining, -500);
});

test('Globalisation helpers support configurable financial periods, frequencies, and currencies', () => {
  const period = getCurrentFinancialPeriod(25, new Date(2026, 11, 10), 'en-US');
  assert.equal(period.startIso, '2026-11-25');
  assert.equal(period.endIso, '2026-12-24');

  assert.equal(Math.round(normalizeIncomeToMonthly(2000, 'biweekly')), 4333);
  assert.ok(formatMoney(125000, 'INR', 'en-IN').includes('1,25,000'));
  assert.ok(formatMoney(1250, 'USD', 'en-US').includes('$1,250'));
});

test('Savings goal progress and insights detect goal achievement', () => {
  const goal: SavingsGoal = {
    id: 'g-1',
    userId: 'user-1',
    title: 'Emergency Cushion',
    targetAmount: 100000,
    currentAmount: 100000,
    targetDate: '2027-06-01',
    currency: 'INR',
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-15T00:00:00Z',
  };

  const progress = computeSavingsGoalProgress(goal, new Date('2026-12-15T00:00:00Z'));
  assert.equal(progress.isAchieved, true);
  assert.equal(progress.progressPct, 100);

  const insights = generatePersonalizedInsights({
    profile: makeProfile(),
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [goal],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  });
  assert.ok(insights.some((i) => i.title.includes('100% funded')));
});
