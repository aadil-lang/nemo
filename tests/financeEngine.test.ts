import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeActualVerifiedBalance,
  computeAvailableToSpend,
  computeBudgetStatuses,
  computeCategorySpendingBreakdown,
  computeCreditCardLiability,
  computeSavingsGoalProgress,
  generatePersonalizedInsights,
  getOverallBudgetSummary,
  validateTransactionDomainRules,
} from '../src/services/finance/financeEngine';
import {
  convertMinorUnits,
  fromMinorUnits,
  multiplyMinorRatio,
  sumMinor,
  toMinorUnits,
} from '../src/services/finance/money';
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
    id: '00000000-0000-4000-8000-000000000001',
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

function makeTx(overrides: Partial<Transaction>): Transaction {
  return {
    id: '00000000-0000-4000-8000-000000000100',
    userId: '00000000-0000-4000-8000-000000000001',
    kind: 'expense',
    transactionNature: 'standard',
    amount: 0,
    currency: 'INR',
    category: 'Other',
    description: 'Entry',
    occurredAt: '2026-12-10',
    provenance: 'user_entered',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
    ...overrides,
  };
}

test('Minor-unit arithmetic eliminates IEEE-754 floating-point drift', () => {
  // Classic JS float traps: 0.1 + 0.2 === 0.30000000000000004, 19.99 * 3 === 59.97
  const cents = sumMinor([
    toMinorUnits(0.1, 'USD'),
    toMinorUnits(0.2, 'USD'),
    toMinorUnits('19.99', 'USD'),
    toMinorUnits('19.99', 'USD'),
    toMinorUnits('19.99', 'USD'),
  ]);
  assert.equal(cents, 6027);
  assert.equal(fromMinorUnits(cents, 'USD'), 60.27);
  assert.equal(toMinorUnits(19.99, 'INR'), 1999);
  assert.equal(multiplyMinorRatio(100000, 1, 3), 33333);
});

test('Available-to-Spend uses documented formula without double-counting budgeted expenses', () => {
  const profile = makeProfile({
    monthlySavingsTarget: 15000,
    monthlyDebtPayment: 10000,
  });
  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-1',
      userId: profile.id,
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
      userId: profile.id,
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
    makeTx({
      id: 'tx-1',
      amount: 5000,
      category: 'Groceries & Kirana',
      description: 'Weekly groceries',
      occurredAt: '2026-12-05',
    }),
    makeTx({
      id: 'tx-2',
      amount: 2000,
      category: 'Dining & Chai',
      description: 'Cafe dinner',
      occurredAt: '2026-12-06',
    }),
  ];
  const accounts: BankAccount[] = [
    {
      id: 'acc-1',
      userId: profile.id,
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

  // 80000 - 7000 (expenses) - 7000 (remaining Groceries budget) - 15000 (savings) - 10000 (debt) = 41000
  assert.equal(result.availableToSpend, 41000);
  assert.equal(result.minorUnits.availableToSpend, 4100000);
  assert.equal(result.actualVerifiedBalance, 145000);
  assert.equal(result.sufficiencyStatus, 'sufficient');
  assert.equal(result.provenance, 'calculated');
});

test('Financial rules: refunds offset expenses/budgets, transfers & card repayments are excluded, savings avoid double-counting, occurredAt sets period', () => {
  const profile = makeProfile({
    currency: 'USD',
    locale: 'en-US',
    monthlySavingsTarget: 500,
    monthlyDebtPayment: 200,
  });

  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-1',
      userId: profile.id,
      name: 'Salary',
      amount: 4000,
      currency: 'USD',
      frequency: 'monthly',
      category: 'Salary / Payroll',
      isActive: true,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const budgets: Budget[] = [
    {
      id: 'b-shop',
      userId: profile.id,
      category: 'Shopping',
      monthlyLimit: 300,
      currency: 'USD',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const transactions: Transaction[] = [
    // Planned salary receipt in Activity: must NOT double-count planned IncomeSource (4000 + 4000)
    makeTx({
      id: 't-sal',
      kind: 'income',
      transactionNature: 'standard',
      amount: 4000,
      currency: 'USD',
      category: 'Salary / Payroll',
      occurredAt: '2026-12-01',
    }),
    // Standard shopping expense $200.10
    makeTx({
      id: 't-shop',
      kind: 'expense',
      transactionNature: 'standard',
      amount: 200.1,
      currency: 'USD',
      category: 'Shopping',
      occurredAt: '2026-12-04',
      postedAt: '2026-12-06',
    }),
    // Refund $50.05 on Shopping -> net Shopping spend becomes $150.05; does NOT count as income
    makeTx({
      id: 't-ref',
      kind: 'income',
      transactionNature: 'refund',
      amount: 50.05,
      currency: 'USD',
      category: 'Shopping',
      occurredAt: '2026-12-08',
    }),
    // Internal transfer $1,000 -> completely excluded from income & expenses
    makeTx({
      id: 't-xfer',
      kind: 'expense',
      transactionNature: 'internal_transfer',
      amount: 1000,
      currency: 'USD',
      category: 'Other',
      occurredAt: '2026-12-09',
    }),
    // Credit card repayment $600 -> excluded from expenses so card bills don't double-count
    makeTx({
      id: 't-cc',
      kind: 'expense',
      transactionNature: 'credit_card_repayment',
      amount: 600,
      currency: 'USD',
      category: 'Debt & Loans',
      occurredAt: '2026-12-10',
    }),
    // Savings contribution $300 -> excluded from expenses; satisfies part of $500 target without double-subtracting
    makeTx({
      id: 't-sav',
      kind: 'expense',
      transactionNature: 'savings_contribution',
      amount: 300,
      currency: 'USD',
      category: 'Savings',
      occurredAt: '2026-12-11',
    }),
    // Nov 30 transaction posted Dec 2 -> belongs to November, NOT December
    makeTx({
      id: 't-nov',
      kind: 'expense',
      transactionNature: 'standard',
      amount: 999,
      currency: 'USD',
      category: 'Shopping',
      occurredAt: '2026-11-30',
      postedAt: '2026-12-02',
    }),
  ];

  const budgetStatuses = computeBudgetStatuses(
    budgets,
    transactions,
    '2026-12-01',
    '2026-12-31',
    'USD',
  );
  assert.equal(budgetStatuses[0].spent, 150.05);
  assert.equal(budgetStatuses[0].remaining, 149.95);

  const avail = computeAvailableToSpend({
    profile,
    accounts: [],
    incomeSources,
    transactions,
    budgets,
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  });

  // Income = max(4000, 4000) = 4000
  // Net expenses = 200.10 - 50.05 = 150.05
  // Remaining Shopping budget = 300 - 150.05 = 149.95
  // Effective savings commitment = max(500 target, 300 contribution) = 500
  // Debt = 200
  // Available = 4000 - 150.05 - 149.95 - 500 - 200 = 3000.00
  assert.equal(avail.recordedMonthlyIncome, 4000);
  assert.equal(avail.recordedMonthlyExpenses, 150.05);
  assert.equal(avail.periodRefunds, 50.05);
  assert.equal(avail.periodSavingsContributions, 300);
  assert.equal(avail.netCashFlow, 3849.95);
  assert.equal(avail.availableToSpend, 3000);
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
    makeTx({
      id: 't-1',
      amount: 4200,
      category: 'Dining & Chai',
      description: 'Meals',
      occurredAt: '2026-12-10',
    }),
    makeTx({
      id: 't-2',
      amount: 4500,
      category: 'Shopping',
      description: 'Shoes',
      occurredAt: '2026-12-11',
    }),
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

  assert.equal(Math.round(normalizeIncomeToMonthly(2000, 'biweekly', 'USD')), 4333);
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


function expectThrows(fn: () => unknown, pattern: RegExp) {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  assert.ok(caught instanceof Error, 'Expected function to throw an Error');
  assert.ok(pattern.test((caught as Error).message), `Unexpected error message: ${(caught as Error).message}`);
}

test('Currency conversions, rounding, and safe integer bounds validate inputs strictly', () => {
  // 100.00 USD -> INR at 84.505 -> 8450.50 INR (845050 paise)
  assert.equal(convertMinorUnits(10000, 'USD', 'INR', '84.505'), 845050);
  // Half-away-from-zero rounding: 0.01 USD * 84.50 = 0.845 INR -> 0.85 INR (85 paise)
  assert.equal(convertMinorUnits(1, 'USD', 'INR', '84.50'), 85);
  assert.equal(convertMinorUnits(-1, 'USD', 'INR', '84.50'), -85);
  // Same currency requires no rate
  assert.equal(convertMinorUnits(12345, 'INR', 'INR'), 12345);
  // Missing or non-positive rate throws
  expectThrows(() => convertMinorUnits(100, 'USD', 'INR'), /Exchange rate is required/);
  expectThrows(() => convertMinorUnits(100, 'USD', 'INR', '0'), /must be positive/);
  expectThrows(() => convertMinorUnits(100, 'USD', 'INR', '-5'), /Invalid exchange rate/);
  // Overflow beyond Number.MAX_SAFE_INTEGER throws
  expectThrows(() => toMinorUnits('99999999999999999', 'INR'), /Invalid or overflowing/);
});

test('Cross-currency Available-to-Spend converts amounts via fxRates in minor units', () => {
  const profile = makeProfile({
    currency: 'INR',
    monthlySavingsTarget: 0,
    monthlyDebtPayment: 0,
  });
  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-usd',
      userId: profile.id,
      name: 'US Contract',
      amount: 1000,
      currency: 'USD',
      frequency: 'monthly',
      category: 'Freelance',
      isActive: true,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const txs: Transaction[] = [
    makeTx({
      id: 'tx-usd',
      kind: 'expense',
      amount: 100,
      currency: 'USD',
      category: 'Subscriptions',
      occurredAt: '2026-12-05',
    }),
  ];
  const res = computeAvailableToSpend({
    profile,
    accounts: [],
    incomeSources,
    transactions: txs,
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
    fxRates: { USD: '84.50' },
  });
  // 1000 USD * 84.50 = 84500 INR; 100 USD * 84.50 = 8450 INR -> Available = 76050 INR
  assert.equal(res.expectedMonthlyIncome, 84500);
  assert.equal(res.recordedMonthlyExpenses, 8450);
  assert.equal(res.availableToSpend, 76050);
});

test('Refunds and partial refunds validate against originalTransactionId and recalculate budgets', () => {
  const orig = makeTx({
    id: 'orig-1',
    kind: 'expense',
    transactionNature: 'standard',
    amount: 1000,
    category: 'Shopping',
    occurredAt: '2026-12-02',
  });
  const partial1 = makeTx({
    id: 'ref-1',
    kind: 'income',
    transactionNature: 'refund',
    amount: 400,
    category: 'Shopping',
    originalTransactionId: 'orig-1',
    occurredAt: '2026-12-05',
  });
  const partial2 = makeTx({
    id: 'ref-2',
    kind: 'income',
    transactionNature: 'refund',
    amount: 600,
    category: 'Shopping',
    originalTransactionId: 'orig-1',
    occurredAt: '2026-12-08',
  });
  // Exact full refund via two partial refunds is valid
  validateTransactionDomainRules(partial2, [], [orig, partial1]);

  // Over-refund exceeding original purchase is rejected
  const overRefund = makeTx({
    id: 'ref-over',
    kind: 'income',
    transactionNature: 'refund',
    amount: 600.01,
    category: 'Shopping',
    originalTransactionId: 'orig-1',
    occurredAt: '2026-12-09',
  });
  expectThrows(
    () => validateTransactionDomainRules(overRefund, [], [orig, partial1]),
    /cannot exceed the original transaction amount/,
  );

  // Budget recalculation with partial refund and prior-period refund clamp
  const budgets: Budget[] = [
    {
      id: 'b-shop',
      userId: 'user-1',
      category: 'Shopping',
      monthlyLimit: 1000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const statuses = computeBudgetStatuses(budgets, [orig, partial1], '2026-12-01', '2026-12-31');
  assert.equal(statuses[0].spent, 600);
  assert.equal(statuses[0].remaining, 400);
  assert.equal(statuses[0].status, 'healthy');
});

test('Reporting period boundary respects financialPeriodStartDay and occurredAt over postedAt', () => {
  const profile = makeProfile({
    financialPeriodStartDay: 25,
    monthlySavingsTarget: 0,
    monthlyDebtPayment: 0,
  });
  // Reference date Dec 10 -> period is 2026-11-25 to 2026-12-24
  const period = getCurrentFinancialPeriod(25, new Date(2026, 11, 10), 'en-IN');
  assert.equal(period.startIso, '2026-11-25');
  assert.equal(period.endIso, '2026-12-24');

  const txs: Transaction[] = [
    // In period (occurred Nov 26, posted Dec 1)
    makeTx({
      id: 'in-1',
      amount: 1200,
      occurredAt: '2026-11-26',
      postedAt: '2026-12-01',
    }),
    // Outside period (occurred Nov 24 even though posted Nov 26)
    makeTx({
      id: 'out-1',
      amount: 5000,
      occurredAt: '2026-11-24',
      postedAt: '2026-11-26',
    }),
  ];
  const avail = computeAvailableToSpend({
    profile,
    accounts: [
      {
        id: 'acc-chk',
        userId: profile.id,
        name: 'Checking',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 25000,
        provenance: 'user_entered',
        lastReconciledAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'acc-cc',
        userId: profile.id,
        name: 'Card',
        institution: 'HDFC',
        accountType: 'credit_card',
        currency: 'INR',
        actualBalance: 4500,
        provenance: 'user_entered',
        lastReconciledAt: '2026-12-10T00:00:00Z',
      },
    ],
    incomeSources: [
      {
        id: 'inc-1',
        userId: profile.id,
        name: 'Salary',
        amount: 30000,
        currency: 'INR',
        frequency: 'monthly',
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    transactions: txs,
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date(2026, 11, 10),
  });
  assert.equal(avail.recordedMonthlyExpenses, 1200);
  assert.equal(computeActualVerifiedBalance(
    [
      {
        id: 'acc-chk',
        userId: profile.id,
        name: 'Checking',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 25000,
        provenance: 'user_entered',
        lastReconciledAt: '2026-12-10T00:00:00Z',
      },
      {
        id: 'acc-cc',
        userId: profile.id,
        name: 'Card',
        institution: 'HDFC',
        accountType: 'credit_card',
        currency: 'INR',
        actualBalance: 4500,
        provenance: 'user_entered',
        lastReconciledAt: '2026-12-10T00:00:00Z',
      },
    ],
    'INR',
  ), 25000);
  assert.equal(
    computeCreditCardLiability(
      [
        {
          id: 'acc-cc',
          userId: profile.id,
          name: 'Card',
          institution: 'HDFC',
          accountType: 'credit_card',
          currency: 'INR',
          actualBalance: 4500,
          provenance: 'user_entered',
          lastReconciledAt: '2026-12-10T00:00:00Z',
        },
      ],
      'INR',
    ),
    4500,
  );
});


test('Available-to-Spend does not silently present unreceived expected income as calculated currently available money', () => {
  const profile = makeProfile({
    currency: 'INR',
    monthlySavingsTarget: 5000,
    monthlyDebtPayment: 2000,
  });
  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-planned',
      userId: profile.id,
      name: 'Planned Salary',
      amount: 60000,
      currency: 'INR',
      frequency: 'monthly',
      category: 'Salary',
      isActive: true,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const txs: Transaction[] = [
    makeTx({
      id: 'exp-1',
      kind: 'expense',
      amount: 3000,
      category: 'Groceries & Kirana',
      occurredAt: '2026-12-05',
    }),
  ];

  const unbacked = computeAvailableToSpend({
    profile,
    accounts: [],
    incomeSources,
    transactions: txs,
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date('2026-12-10T00:00:00Z'),
  });

  // Unreceived expected income = 60000; currentlyAvailableCash excludes unreceived expected income (-10000)
  assert.equal(unbacked.expectedMonthlyIncome, 60000);
  assert.equal(unbacked.recordedMonthlyIncome, 0);
  assert.equal(unbacked.unreceivedExpectedIncome, 60000);
  assert.equal(unbacked.currentlyAvailableCash, -10000);
  assert.equal(unbacked.availableToSpend, 50000);
  assert.equal(unbacked.sufficiencyStatus, 'partial');
  assert.equal(unbacked.provenance, 'estimated');
  assert.ok(unbacked.missingInputs.includes('Unreceived expected income'));
});

test('Expected salary ₹65,000 with ₹0 recorded income and ₹5,000 verified cash keeps currentlyAvailableCash at ₹5,000 and keeps savings targets distinct from contributions', () => {
  const profile = makeProfile({
    currency: 'INR',
    monthlySavingsTarget: 10000,
    monthlyDebtPayment: 0,
  });
  const incomeSources: IncomeSource[] = [
    {
      id: 'inc-65k',
      userId: profile.id,
      name: 'Expected Salary',
      amount: 65000,
      currency: 'INR',
      frequency: 'monthly',
      category: 'Salary',
      isActive: true,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const accounts: BankAccount[] = [
    {
      id: 'acc-cash',
      userId: profile.id,
      name: 'HDFC Checking',
      institution: 'HDFC',
      accountType: 'checking',
      currency: 'INR',
      actualBalance: 5000,
      provenance: 'verified',
      lastReconciledAt: '2026-12-10T00:00:00Z',
    },
  ];
  const txs: Transaction[] = [
    makeTx({
      id: 'sav-contrib-1',
      kind: 'expense',
      transactionNature: 'savings_contribution',
      amount: 4000,
      category: 'Savings',
      occurredAt: '2026-12-08',
    }),
  ];

  const res = computeAvailableToSpend({
    profile,
    accounts,
    incomeSources,
    transactions: txs,
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  });

  // Projected income is not treated as received or currently available cash
  assert.equal(res.expectedMonthlyIncome, 65000);
  assert.equal(res.recordedMonthlyIncome, 0);
  assert.equal(res.unreceivedExpectedIncome, 65000);
  assert.equal(res.actualVerifiedBalance, 5000);
  assert.equal(res.currentlyAvailableCash, 5000);
  assert.equal(res.sufficiencyStatus, 'partial');
  assert.equal(res.provenance, 'estimated');
  assert.ok(res.missingInputs.includes('Unreceived expected income'));

  // Planned savings target (10,000) and actual contribution (4,000) are not double-counted or conflated
  assert.equal(res.periodSavingsContributions, 4000);
  assert.equal(res.monthlySavingsCommitment, 10000);
  assert.equal(res.recordedMonthlyExpenses, 0);
  assert.equal(res.availableToSpend, 55000);
});

test('Overall budget summary uses configured overall budget and returns null when missing', () => {
  const categoryOnlyBudgets: Budget[] = [
    {
      id: 'b-food',
      userId: 'u1',
      category: 'Dining & Chai',
      monthlyLimit: 5000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 'b-shop',
      userId: 'u1',
      category: 'Shopping',
      monthlyLimit: 10000,
      currency: 'INR',
      alertThresholdPct: 80,
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];
  const txs: Transaction[] = [
    makeTx({ id: 't1', amount: 3000, category: 'Dining & Chai', occurredAt: '2026-12-05' }),
  ];
  const catStatuses = computeBudgetStatuses(categoryOnlyBudgets, txs, '2026-12-01', '2026-12-31', 'INR');
  // Must NOT aggregate category budgets into a fake overall budget
  assert.equal(getOverallBudgetSummary(catStatuses), null);

  const withOverall = computeBudgetStatuses(
    [
      ...categoryOnlyBudgets,
      {
        id: 'b-overall',
        userId: 'u1',
        category: 'overall',
        monthlyLimit: 25000,
        currency: 'INR',
        alertThresholdPct: 80,
        provenance: 'user_entered',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    txs,
    '2026-12-01',
    '2026-12-31',
    'INR',
  );
  const overall = getOverallBudgetSummary(withOverall);
  assert.ok(overall);
  assert.equal(overall!.spent, 3000);
  assert.equal(overall!.remaining, 22000);
  assert.equal(overall!.utilizationPct, 12);
  assert.equal(overall!.status, 'healthy');
});

test('Category spending breakdown offsets refunds and excludes transfers, repayments, and savings contributions', () => {
  const txs: Transaction[] = [
    makeTx({ id: 't1', kind: 'expense', transactionNature: 'standard', amount: 3000, category: 'Groceries & Kirana', occurredAt: '2026-12-02' }),
    makeTx({ id: 't2', kind: 'expense', transactionNature: 'standard', amount: 1500, category: 'Shopping', occurredAt: '2026-12-03' }),
    makeTx({ id: 't3', kind: 'income', transactionNature: 'refund', amount: 500, category: 'Shopping', occurredAt: '2026-12-04' }),
    makeTx({ id: 't4', kind: 'expense', transactionNature: 'internal_transfer', amount: 10000, category: 'Transfer', occurredAt: '2026-12-05' }),
    makeTx({ id: 't5', kind: 'expense', transactionNature: 'savings_contribution', amount: 4000, category: 'Savings', occurredAt: '2026-12-06' }),
    makeTx({ id: 't6', kind: 'expense', transactionNature: 'credit_card_repayment', amount: 2000, category: 'EMI & Loans', occurredAt: '2026-12-07' }),
  ];

  const breakdown = computeCategorySpendingBreakdown(txs, '2026-12-01', '2026-12-31', 'INR');
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].category, 'Groceries & Kirana');
  assert.equal(breakdown[0].spent, 3000);
  assert.equal(breakdown[0].sharePct, 75);
  assert.equal(breakdown[1].category, 'Shopping');
  assert.equal(breakdown[1].spent, 1000);
  assert.equal(breakdown[1].sharePct, 25);
});
