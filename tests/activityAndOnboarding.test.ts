import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildTransactionDetailModel,
  formatDateGroupHeading,
  formatDateKeyInTimeZone,
  groupTransactionsByDate,
  matchesActivityFilter,
} from '../src/services/finance/activityHelpers';
import {
  buildOnboardingReviewItems,
  getNextOnboardingStep,
  getOnboardingProgress,
  getPrevOnboardingStep,
  hasRequiredOnboardingConsent,
  ONBOARDING_STEP_ORDER,
} from '../src/services/onboarding/onboardingHelpers';
import {
  executeDeleteTransaction,
  executeFinishOnboarding,
  executeUpdateTransaction,
  WorkspaceDeps,
} from '../src/store/workspaceActions';
import {
  UserWorkspaceData,
  WorkspaceCoordinator,
} from '../src/store/workspaceController';
import type {
  BankAccount,
  ConsentRecord,
  OnboardingState,
  SavingsGoal,
  Transaction,
} from '../src/types/domain';

const TEST_USER_ID = '00000000-0000-4000-8000-000000000001';

function makeTx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    userId: TEST_USER_ID,
    kind: 'expense',
    transactionNature: 'standard',
    amount: 450,
    currency: 'INR',
    category: 'Food & Dining',
    description: 'Lunch',
    occurredAt: '2026-12-16',
    provenance: 'user_entered',
    createdAt: '2026-12-16T10:00:00.000Z',
    updatedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  };
}

function makeWorkspace(): UserWorkspaceData {
  const now = '2026-12-16T10:00:00.000Z';
  return {
    profile: {
      id: TEST_USER_ID,
      email: 'asha@example.com',
      fullName: 'Asha Rao',
      preferredName: 'Asha',
      country: 'IN',
      currency: 'INR',
      locale: 'en-IN',
      financialPeriodStartDay: 1,
      employmentType: 'Salaried',
      financialLiteracyLevel: 'beginner',
      primaryChallenges: ['Knowing what is safe to spend'],
      monthlySavingsTarget: 0,
      existingDebtTotal: 0,
      monthlyDebtPayment: 0,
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
        consentedAt: now,
        consentVersion: '1.0',
      },
      createdAt: now,
      updatedAt: now,
    },
    onboarding: {
      currentStep: 'welcome',
      completedSteps: [],
      skippedSteps: [],
      isCompleted: false,
      allowDashboardWithIncomplete: true,
      lastSavedAt: now,
      draft: {
        preferredName: 'Asha',
        country: 'IN',
        currency: 'INR',
        literacyLevel: 'beginner',
        employmentType: 'Salaried',
        monthlyIncomeEstimate: '75000',
        incomeFrequency: 'monthly',
        fixedRentOrHousing: '22000',
        fixedUtilitiesAndBills: '4500',
        existingSavingsBalance: '50000',
        existingDebtTotal: '0',
        monthlyDebtPayment: '0',
        primaryGoalTitle: 'Emergency Cushion',
        primaryGoalTarget: '150000',
        challenges: ['Knowing what is safe to spend'],
      },
    },
    accounts: [
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        userId: TEST_USER_ID,
        name: 'HDFC Savings',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 25000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        userId: TEST_USER_ID,
        name: 'ICICI Card',
        institution: 'ICICI',
        accountType: 'credit_card',
        currency: 'INR',
        actualBalance: -4000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      },
    ],
    incomeSources: [],
    transactions: [
      makeTx({
        id: 'tx-1',
        amount: 1200,
        description: 'Groceries',
        accountId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
      }),
    ],
    budgets: [],
    savingsGoals: [
      {
        id: 'gggggggg-gggg-4ggg-8ggg-ggggggggggg1',
        userId: TEST_USER_ID,
        title: 'Emergency Cushion',
        targetAmount: 150000,
        currentAmount: 50000,
        currency: 'INR',
        targetDate: '2027-06-01',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      },
    ],
    statementJobs: [],
    chatMessages: [],
  };
}

test('matchesActivityFilter classifies natures without misclassifying refunds or card repayments', () => {
  const stdExpense = makeTx({ kind: 'expense', transactionNature: 'standard' });
  const stdIncome = makeTx({ kind: 'income', transactionNature: 'standard' });
  const refund = makeTx({ kind: 'income', transactionNature: 'refund' });
  const transfer = makeTx({ kind: 'expense', transactionNature: 'internal_transfer' });
  const cardRepay = makeTx({ kind: 'expense', transactionNature: 'credit_card_repayment' });
  const savings = makeTx({ kind: 'expense', transactionNature: 'savings_contribution' });

  assert.equal(matchesActivityFilter(stdExpense, 'all'), true);
  assert.equal(matchesActivityFilter(refund, 'all'), true);
  assert.equal(matchesActivityFilter(cardRepay, 'all'), true);

  assert.equal(matchesActivityFilter(stdExpense, 'expenses'), true);
  assert.equal(matchesActivityFilter(transfer, 'expenses'), false);
  assert.equal(matchesActivityFilter(cardRepay, 'expenses'), false);
  assert.equal(matchesActivityFilter(savings, 'expenses'), false);
  assert.equal(matchesActivityFilter(refund, 'expenses'), false);

  assert.equal(matchesActivityFilter(stdIncome, 'income'), true);
  assert.equal(matchesActivityFilter(refund, 'income'), false);

  assert.equal(matchesActivityFilter(transfer, 'transfers'), true);
  assert.equal(matchesActivityFilter(cardRepay, 'transfers'), true);
  assert.equal(matchesActivityFilter(stdExpense, 'transfers'), false);

  assert.equal(matchesActivityFilter(savings, 'savings'), true);
  assert.equal(matchesActivityFilter(stdExpense, 'savings'), false);
});

test('date grouping respects timezone boundaries and Today / Yesterday headings', () => {
  const utcInstant = new Date('2026-12-16T20:00:00Z');
  assert.equal(formatDateKeyInTimeZone(utcInstant, 'Asia/Kolkata'), '2026-12-17');
  assert.equal(formatDateKeyInTimeZone(utcInstant, 'America/New_York'), '2026-12-16');

  assert.equal(
    formatDateGroupHeading('2026-12-17', {
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      referenceDate: utcInstant,
    }),
    'Today',
  );
  assert.equal(
    formatDateGroupHeading('2026-12-16', {
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      referenceDate: utcInstant,
    }),
    'Yesterday',
  );

  const grouped = groupTransactionsByDate(
    [
      makeTx({ id: 'old', occurredAt: '2026-12-10', createdAt: '2026-12-10T09:00:00Z' }),
      makeTx({ id: 'today-1', occurredAt: '2026-12-17', createdAt: '2026-12-17T08:00:00Z' }),
      makeTx({ id: 'today-2', occurredAt: '2026-12-17', createdAt: '2026-12-17T11:00:00Z' }),
      makeTx({ id: 'yest', occurredAt: '2026-12-16', createdAt: '2026-12-16T12:00:00Z' }),
    ],
    {
      locale: 'en-IN',
      timeZone: 'Asia/Kolkata',
      referenceDate: utcInstant,
    },
  );

  assert.equal(grouped.length, 3);
  assert.equal(grouped[0].title, 'Today');
  assert.deepEqual(
    grouped[0].transactions.map((t) => t.id),
    ['today-2', 'today-1'],
  );
  assert.equal(grouped[1].title, 'Yesterday');
  assert.equal(grouped[2].dateKey, '2026-12-10');
});

test('buildTransactionDetailModel renders applicable fields per nature without exposing internal IDs', () => {
  const accounts: BankAccount[] = [
    {
      id: 'acc-1',
      userId: TEST_USER_ID,
      name: 'HDFC Savings',
      institution: 'HDFC',
      accountType: 'checking',
      currency: 'INR',
      actualBalance: 25000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-16T00:00:00Z',
    },
    {
      id: 'acc-2',
      userId: TEST_USER_ID,
      name: 'ICICI Credit Card',
      institution: 'ICICI',
      accountType: 'credit_card',
      currency: 'INR',
      actualBalance: -5000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-16T00:00:00Z',
    },
  ];
  const savingsGoals: SavingsGoal[] = [
    {
      id: 'goal-1',
      userId: TEST_USER_ID,
      title: 'Emergency Cushion',
      targetAmount: 150000,
      currentAmount: 50000,
      currency: 'INR',
      targetDate: '2027-06-01',
      provenance: 'user_entered',
      createdAt: '2026-12-16T00:00:00Z',
      updatedAt: '2026-12-16T00:00:00Z',
    },
  ];
  const origExpense = makeTx({
    id: 'orig-exp-uuid',
    description: 'Swiggy Order',
    amount: 640,
    accountId: 'acc-1',
  });

  const refundDetail = buildTransactionDetailModel(
    makeTx({
      id: 'ref-uuid',
      kind: 'income',
      transactionNature: 'refund',
      amount: 320,
      description: 'Swiggy Partial Refund',
      postedAt: '2026-12-17',
      accountId: 'acc-1',
      originalTransactionId: 'orig-exp-uuid',
    }),
    { accounts, savingsGoals, transactions: [origExpense], currency: 'INR', locale: 'en-IN' },
  );
  assert.equal(refundDetail.natureBadgeLabel, 'Refund');
  assert.ok(refundDetail.fields.some((f) => f.label === 'Posting date'));
  assert.ok(refundDetail.fields.some((f) => f.label === 'Source account' && f.value === 'HDFC Savings'));
  const origField = refundDetail.fields.find((f) => f.label === 'Original expense');
  assert.ok(origField?.value.includes('Swiggy Order'));
  assert.ok(!JSON.stringify(refundDetail.fields).includes('orig-exp-uuid'));

  const repayDetail = buildTransactionDetailModel(
    makeTx({
      id: 'repay-uuid',
      kind: 'expense',
      transactionNature: 'credit_card_repayment',
      amount: 5000,
      description: 'Card Bill Payment',
      accountId: 'acc-1',
      destinationAccountId: 'acc-2',
    }),
    { accounts, savingsGoals, transactions: [origExpense], currency: 'INR', locale: 'en-IN' },
  );
  assert.equal(repayDetail.natureBadgeLabel, 'Card Repay');
  assert.ok(repayDetail.fields.some((f) => f.label === 'Destination account' && f.value === 'ICICI Credit Card'));

  const savingsDetail = buildTransactionDetailModel(
    makeTx({
      id: 'sav-uuid',
      kind: 'expense',
      transactionNature: 'savings_contribution',
      amount: 3000,
      description: 'Emergency Top-up',
      accountId: 'acc-1',
      savingsGoalId: 'goal-1',
    }),
    { accounts, savingsGoals, transactions: [origExpense], currency: 'INR', locale: 'en-IN' },
  );
  assert.equal(savingsDetail.natureBadgeLabel, 'Savings');
  assert.ok(savingsDetail.fields.some((f) => f.label === 'Linked savings goal' && f.value === 'Emergency Cushion'));
  assert.ok(!savingsDetail.fields.some((f) => f.label === 'Posting date'));
  assert.ok(!savingsDetail.fields.some((f) => f.label === 'Destination account'));
});

test('edit and delete actions update workspace transactions and linked account balance', async () => {
  const ws = makeWorkspace();
  const coordinator = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: TEST_USER_ID, email: 'asha@example.com', mode: 'local' },
    workspace: ws,
    syncError: null,
    activeTab: 'Activity',
    globalNemoState: 'idle',
  });
  const deps: WorkspaceDeps = {
    getSupabase: () => null,
    saveLocalWorkspace: async () => {},
  };

  await executeUpdateTransaction(coordinator, deps, 'tx-1', {
    amount: 1500,
    description: 'Big Basket',
  });
  const afterUpdate = coordinator.getState().workspace!;
  assert.equal(afterUpdate.transactions[0].amount, 1500);
  assert.equal(afterUpdate.transactions[0].description, 'Big Basket');
  assert.equal(afterUpdate.accounts[0].actualBalance, 24700);

  await executeDeleteTransaction(coordinator, deps, 'tx-1');
  const afterDelete = coordinator.getState().workspace!;
  assert.equal(afterDelete.transactions.length, 0);
  // Deleting tx-1 (1500) reverses the full 1500 from 24700 -> 26200 (1200 original + 25000)
  assert.equal(afterDelete.accounts[0].actualBalance, 26200);
});

test('onboarding helpers support step progression, editable review items, and consent checks', () => {
  assert.equal(ONBOARDING_STEP_ORDER.length, 9);
  assert.equal(getNextOnboardingStep('welcome'), 'financial_context_consent');
  assert.equal(getPrevOnboardingStep('personal_details'), 'financial_context_consent');

  const progress = getOnboardingProgress('employment_income');
  assert.equal(progress.stepIndex, 3);
  assert.equal(progress.stepLabel, 'STEP 4 OF 9');

  const draft: OnboardingState['draft'] = {
    preferredName: 'Asha',
    country: 'IN',
    currency: 'INR',
    literacyLevel: 'beginner',
    employmentType: 'Salaried',
    monthlyIncomeEstimate: '',
    incomeFrequency: 'monthly',
    fixedRentOrHousing: '20000',
    fixedUtilitiesAndBills: '',
    existingSavingsBalance: '',
    existingDebtTotal: '',
    monthlyDebtPayment: '',
    primaryGoalTitle: 'Emergency Fund',
    primaryGoalTarget: '100000',
    challenges: [],
  };

  const review = buildOnboardingReviewItems(draft);
  assert.equal(review.length, 5);
  assert.equal(review[1].isSkipped, true);
  assert.equal(review[1].value, 'Skipped for now');
  assert.equal(review[2].isSkipped, false);
  assert.equal(review[4].step, 'goals_challenges');

  const noConsent: ConsentRecord = {
    financialDataProcessing: false,
    aiContextRetrieval: true,
    statementParsing: false,
    consentedAt: null,
    consentVersion: '1.0',
  };
  assert.equal(hasRequiredOnboardingConsent(noConsent), false);
  assert.equal(
    hasRequiredOnboardingConsent({ ...noConsent, financialDataProcessing: true }),
    true,
  );
});

test('executeFinishOnboarding supports skip-to-dashboard and full profile completion', async () => {
  const deps: WorkspaceDeps = {
    getSupabase: () => null,
    saveLocalWorkspace: async () => {},
  };

  // Skip with incomplete setup (no income entered yet)
  const incompleteWs = makeWorkspace();
  incompleteWs.onboarding.draft.monthlyIncomeEstimate = '';
  const skipCoord = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: TEST_USER_ID, email: 'asha@example.com', mode: 'local' },
    workspace: incompleteWs,
    syncError: null,
    activeTab: 'Home',
    globalNemoState: 'idle',
  });
  await executeFinishOnboarding(skipCoord, deps, true);
  assert.equal(skipCoord.getState().workspace?.onboarding.isCompleted, true);
  assert.equal(skipCoord.getState().workspace?.onboarding.allowDashboardWithIncomplete, true);
  assert.equal(skipCoord.getState().workspace?.incomeSources.length, 0);

  const fullCoord = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: TEST_USER_ID, email: 'asha@example.com', mode: 'local' },
    workspace: makeWorkspace(),
    syncError: null,
    activeTab: 'Home',
    globalNemoState: 'idle',
  });
  await executeFinishOnboarding(fullCoord, deps, false);
  const doneWs = fullCoord.getState().workspace!;
  assert.equal(doneWs.onboarding.isCompleted, true);
  assert.equal(doneWs.incomeSources.length, 1);
  assert.equal(doneWs.incomeSources[0].amount, 75000);
  assert.ok(doneWs.budgets.some((b) => b.monthlyLimit === 22000));
});
