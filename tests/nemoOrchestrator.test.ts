import test from 'node:test';
import assert from 'node:assert/strict';
import { orchestrateNemoReply } from '../src/services/ai/nemoOrchestrator';
import type { FinanceSnapshotInput } from '../src/services/finance/financeEngine';
import type { UserProfile } from '../src/types/domain';

function baseSnapshot(overrides: Partial<UserProfile> = {}): FinanceSnapshotInput {
  return {
    profile: {
      id: 'u1',
      email: 'u1@example.com',
      fullName: 'Dev',
      preferredName: 'Dev',
      country: 'IN',
      currency: 'INR',
      locale: 'en-IN',
      financialPeriodStartDay: 1,
      employmentType: 'Salaried',
      financialLiteracyLevel: 'beginner',
      primaryChallenges: [],
      monthlySavingsTarget: 10000,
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
        consentedAt: '2026-12-01T00:00:00Z',
        consentVersion: '1.0',
      },
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
      ...overrides,
    },
    accounts: [],
    incomeSources: [
      {
        id: 'inc-1',
        userId: 'u1',
        name: 'Salary',
        amount: 60000,
        currency: 'INR',
        frequency: 'monthly',
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        userId: 'u1',
        kind: 'expense',
        amount: 5000,
        currency: 'INR',
        category: 'Groceries & Kirana',
        description: 'Weekly food',
        occurredAt: '2026-12-05',
        provenance: 'user_entered',
        createdAt: '2026-12-05T00:00:00Z',
        updatedAt: '2026-12-05T00:00:00Z',
      },
    ],
    budgets: [],
    savingsGoals: [],
    referenceDate: new Date('2026-12-15T00:00:00Z'),
  };
}

test('Nemo AI orchestrator requires explicit confirmation for expense mutations', async () => {
  const snapshot = baseSnapshot();
  const res = await orchestrateNemoReply({
    userPrompt: 'Add ₹450 expense for coffee and snacks',
    snapshot,
    history: [],
  });

  assert.ok(res.proposal);
  if (!res.proposal) throw new Error('Expected proposal');
  assert.equal(res.proposal.type, 'create_expense');
  assert.equal(res.proposal.status, 'pending_confirmation');
  assert.equal(res.proposal.payload.amount, 450);
  // Original transactions remain untouched until user confirms
  assert.equal(snapshot.transactions.length, 1);
});

test('Nemo AI orchestrator respects revoked AI context consent', async () => {
  const snapshot = baseSnapshot({
    consent: {
      financialDataProcessing: true,
      aiContextRetrieval: false,
      statementParsing: true,
      consentedAt: null,
      consentVersion: '1.0',
    },
  });

  const res = await orchestrateNemoReply({
    userPrompt: 'How much is safe to spend?',
    snapshot,
    history: [],
  });

  assert.equal(res.nemoState, 'concerned');
  assert.equal(res.groundedFacts.length, 0);
  assert.ok(res.replyText.includes('AI context retrieval'));
});

test('Nemo AI orchestrator returns grounded calculated Available-to-Spend', async () => {
  const snapshot = baseSnapshot();
  const res = await orchestrateNemoReply({
    userPrompt: 'How much can I spend right now?',
    snapshot,
    history: [],
  });

  // 60000 - 5000 - 10000 = 45000
  assert.equal(res.nemoState, 'happy');
  assert.ok(res.replyText.includes('45,000'));
  assert.ok(res.groundedFacts.some((f) => f.label === 'Available-to-Spend'));
});

test('Nemo distinguishes verified currently available cash from projected allowance when expected salary exceeds recorded income', async () => {
  const snapshot: FinanceSnapshotInput = {
    ...baseSnapshot({ monthlySavingsTarget: 10000, monthlyDebtPayment: 0 }),
    accounts: [
      {
        id: 'acc-1',
        userId: 'u1',
        name: 'HDFC Checking',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 5000,
        provenance: 'verified',
        lastReconciledAt: '2026-12-10T00:00:00Z',
      },
    ],
    incomeSources: [
      {
        id: 'inc-65k',
        userId: 'u1',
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
    ],
    transactions: [],
  };

  const res = await orchestrateNemoReply({
    userPrompt: 'How much can I spend right now?',
    snapshot,
    history: [],
  });

  assert.ok(res.replyText.includes('5,000'));
  assert.ok(res.replyText.includes('55,000'));
  assert.ok(res.replyText.includes('not yet received'));
  assert.ok(res.groundedFacts.some((f) => f.label === 'Currently Available Cash' && f.value.includes('5,000')));
  assert.ok(res.groundedFacts.some((f) => f.label === 'Available-to-Spend' && f.value.includes('55,000')));
});

test('Nemo avoids implying verified cash when no bank account or income exists', async () => {
  const noAccountsRes = await orchestrateNemoReply({
    userPrompt: 'How much can I spend?',
    snapshot: baseSnapshot({ monthlySavingsTarget: 10000 }),
    history: [],
  });
  assert.ok(noAccountsRes.replyText.includes('do not have a verified account balance'));
  assert.equal(noAccountsRes.groundedFacts.some((f) => f.label === 'Currently Available Cash'), false);

  const missingIncomeRes = await orchestrateNemoReply({
    userPrompt: 'How much can I spend?',
    snapshot: { ...baseSnapshot(), accounts: [], incomeSources: [], transactions: [] },
    history: [],
  });
  assert.equal(missingIncomeRes.nemoState, 'concerned');
  assert.ok(missingIncomeRes.replyText.includes('do not have enough'));
});
