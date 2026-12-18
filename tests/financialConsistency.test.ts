import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  WorkspaceDeps,
  executeAddTransaction,
  executeDeleteTransaction,
  executeUpdateTransaction,
} from '../src/store/workspaceActions';
import {
  INITIAL_STORE_STATE,
  WorkspaceCoordinator,
  createInitialWorkspace,
} from '../src/store/workspaceController';
import type { BankAccount, SavingsGoal, Transaction } from '../src/types/domain';

const USER_A = '11111111-1111-4111-8111-111111111111';
const CHECKING_ID = 'aaaaaaa1-1111-4111-8111-111111111111';
const SAVINGS_ID = 'aaaaaaa2-1111-4111-8111-111111111111';
const CARD_ID = 'aaaaaaa3-1111-4111-8111-111111111111';
const GOAL_ID = 'bbbbbbb1-1111-4111-8111-111111111111';

function seedCoordinator() {
  const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  const started = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_A, email: 'a@example.com', mode: 'supabase', accessToken: 'tok' },
    isHydrating: true,
  });
  const base = createInitialWorkspace(USER_A, 'a@example.com', 'Asha');
  const accounts: BankAccount[] = [
    {
      id: CHECKING_ID,
      userId: USER_A,
      name: 'HDFC Checking',
      institution: 'HDFC',
      accountType: 'checking',
      currency: 'INR',
      actualBalance: 50000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-01T00:00:00Z',
    },
    {
      id: SAVINGS_ID,
      userId: USER_A,
      name: 'SBI Savings',
      institution: 'SBI',
      accountType: 'savings',
      currency: 'INR',
      actualBalance: 20000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-01T00:00:00Z',
    },
    {
      id: CARD_ID,
      userId: USER_A,
      name: 'ICICI Card',
      institution: 'ICICI',
      accountType: 'credit_card',
      currency: 'INR',
      actualBalance: 1000,
      provenance: 'user_entered',
      lastReconciledAt: '2026-12-01T00:00:00Z',
    },
  ];
  const savingsGoals: SavingsGoal[] = [
    {
      id: GOAL_ID,
      userId: USER_A,
      title: 'Emergency Fund',
      targetAmount: 100000,
      currentAmount: 10000,
      targetDate: '2027-12-01',
      currency: 'INR',
      provenance: 'user_entered',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  coordinator.dispatch({
    type: 'HYDRATION_SUCCEEDED',
    epoch: started.authEpoch,
    userId: USER_A,
    workspace: {
      ...base,
      accounts,
      savingsGoals,
    },
  });
  return coordinator;
}

function makeInMemoryDeps() {
  const insertedTxs: Transaction[] = [];
  const updatedAccounts: BankAccount[] = [];
  const updatedGoals: SavingsGoal[] = [];

  const deps: WorkspaceDeps = {
    getSupabase: () => ({}) as SupabaseClient,
    insertTxFn: async (_sb, tx) => {
      insertedTxs.push(tx);
      return tx;
    },
    updateTxFn: async (_sb, _uid, tx) => tx,
    deleteTxFn: async (_sb, _uid, id) => ({ status: 'deleted', deletedId: id }),
    updateAccountFn: async (_sb, _uid, acc) => {
      updatedAccounts.push(acc);
      return acc;
    },
    updateGoalFn: async (_sb, _uid, goal) => {
      updatedGoals.push(goal);
      return goal;
    },
  };
  return { deps, insertedTxs, updatedAccounts, updatedGoals };
}

test('Account balances and goals stay consistent across transfers, card purchases/repayments, refunds, edits, and deletes', async () => {
  const coordinator = seedCoordinator();
  const { deps } = makeInMemoryDeps();

  // 1. Internal transfer 5000.25 INR checking -> savings
  await executeAddTransaction(coordinator, deps, {
    kind: 'expense',
    transactionNature: 'internal_transfer',
    amount: 5000.25,
    category: 'Transfer',
    description: 'Move to savings',
    occurredAt: '2026-12-10',
    accountId: CHECKING_ID,
    destinationAccountId: SAVINGS_ID,
  });

  let ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 44999.75);
  assert.equal(ws.accounts.find((a) => a.id === SAVINGS_ID)?.actualBalance, 25000.25);

  // 2. Credit card purchase 2500.50 INR -> increases card liability from 1000 to 3500.50
  await executeAddTransaction(coordinator, deps, {
    kind: 'expense',
    transactionNature: 'standard',
    amount: 2500.5,
    category: 'Shopping',
    description: 'Headphones',
    occurredAt: '2026-12-11',
    accountId: CARD_ID,
  });
  ws = coordinator.getState().workspace!;
  const purchaseTx = ws.transactions[0];
  assert.equal(ws.accounts.find((a) => a.id === CARD_ID)?.actualBalance, 3500.5);

  // 3. Credit card repayment 1500 INR from checking -> reduces checking and card liability
  await executeAddTransaction(coordinator, deps, {
    kind: 'expense',
    transactionNature: 'credit_card_repayment',
    amount: 1500,
    category: 'EMI & Loans',
    description: 'Card bill payment',
    occurredAt: '2026-12-12',
    accountId: CHECKING_ID,
    destinationAccountId: CARD_ID,
  });
  ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 43499.75);
  assert.equal(ws.accounts.find((a) => a.id === CARD_ID)?.actualBalance, 2000.5);

  // 4. Partial refund 500.50 on card purchase -> reduces card liability to 1500
  await executeAddTransaction(coordinator, deps, {
    kind: 'income',
    transactionNature: 'refund',
    amount: 500.5,
    category: 'Shopping',
    description: 'Partial refund',
    occurredAt: '2026-12-13',
    accountId: CARD_ID,
    originalTransactionId: purchaseTx.id,
  });
  ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CARD_ID)?.actualBalance, 1500);

  // 5. Savings contribution 3000 INR from checking -> goal increases 10000 -> 13000
  await executeAddTransaction(coordinator, deps, {
    kind: 'expense',
    transactionNature: 'savings_contribution',
    amount: 3000,
    category: 'Savings',
    description: 'Emergency top-up',
    occurredAt: '2026-12-14',
    accountId: CHECKING_ID,
    savingsGoalId: GOAL_ID,
  });
  ws = coordinator.getState().workspace!;
  const contribTx = ws.transactions[0];
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 40499.75);
  assert.equal(ws.savingsGoals.find((g) => g.id === GOAL_ID)?.currentAmount, 13000);

  // 6. Edit savings contribution 3000 -> 4000 -> checking -1000, goal +1000
  await executeUpdateTransaction(coordinator, deps, contribTx.id, { amount: 4000 });
  ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 39499.75);
  assert.equal(ws.savingsGoals.find((g) => g.id === GOAL_ID)?.currentAmount, 14000);

  // 7. Delete savings contribution -> reverts checking +4000, goal -4000
  await executeDeleteTransaction(coordinator, deps, contribTx.id);
  ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 43499.75);
  assert.equal(ws.savingsGoals.find((g) => g.id === GOAL_ID)?.currentAmount, 10000);
});

test('Failed linked account/goal persistence rolls back remote transaction and leaves local state unchanged', async () => {
  const coordinator = seedCoordinator();
  const rolledBackTxIds: string[] = [];
  const persistedAccSnapshots: Array<{ id: string; balance: number }> = [];

  const deps: WorkspaceDeps = {
    getSupabase: () => ({}) as SupabaseClient,
    insertTxFn: async (_sb, tx) => tx,
    deleteTxFn: async (_sb, _uid, id) => {
      rolledBackTxIds.push(id);
      return { status: 'deleted', deletedId: id };
    },
    updateAccountFn: async (_sb, _uid, acc) => {
      persistedAccSnapshots.push({ id: acc.id, balance: acc.actualBalance });
      if (acc.id === SAVINGS_ID) {
        throw new Error('Simulated account update timeout');
      }
      return acc;
    },
  };

  await assert.rejects(
    () =>
      executeAddTransaction(coordinator, deps, {
        kind: 'expense',
        transactionNature: 'internal_transfer',
        amount: 2000,
        category: 'Transfer',
        description: 'Failing transfer',
        occurredAt: '2026-12-15',
        accountId: CHECKING_ID,
        destinationAccountId: SAVINGS_ID,
      }),
    /Failed to save transaction/,
  );

  // Compensating rollback deleted the inserted tx and restored checking account balance to 50000
  assert.equal(rolledBackTxIds.length, 1);
  assert.deepEqual(persistedAccSnapshots, [
    { id: CHECKING_ID, balance: 48000 },
    { id: SAVINGS_ID, balance: 22000 },
    { id: CHECKING_ID, balance: 50000 },
  ]);

  // Local state untouched + syncError surfaced
  const state = coordinator.getState();
  assert.equal(state.workspace?.transactions.length, 0);
  assert.equal(state.workspace?.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 50000);
  assert.equal(state.workspace?.accounts.find((a) => a.id === SAVINGS_ID)?.actualBalance, 20000);
  assert.ok(state.syncError?.includes('Failed to save transaction'));
});

test('Self-transfer is rejected before persistence and leaves workspace untouched', async () => {
  const coordinator = seedCoordinator();
  let insertCalled = false;
  const deps: WorkspaceDeps = {
    getSupabase: () => ({}) as SupabaseClient,
    insertTxFn: async (_sb, tx) => {
      insertCalled = true;
      return tx;
    },
  };

  await assert.rejects(
    () =>
      executeAddTransaction(coordinator, deps, {
        kind: 'expense',
        transactionNature: 'internal_transfer',
        amount: 1000,
        category: 'Transfer',
        description: 'Invalid self transfer',
        occurredAt: '2026-12-15',
        accountId: CHECKING_ID,
        destinationAccountId: CHECKING_ID,
      }),
    /must be different/,
  );

  assert.equal(insertCalled, false);
  assert.equal(coordinator.getState().workspace?.transactions.length, 0);
});


test('Unsupported cross-currency linked transfer is rejected explicitly before persistence', async () => {
  const coordinator = seedCoordinator();
  const USD_ACC = 'aaaaaaa4-1111-4111-8111-111111111111';
  const state = coordinator.getState();
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch: state.authEpoch,
    userId: USER_A,
    updater: (prev) => ({
      ...prev,
      accounts: [
        ...prev.accounts,
        {
          id: USD_ACC,
          userId: USER_A,
          name: 'US Checking',
          institution: 'Mercury',
          accountType: 'checking',
          currency: 'USD',
          actualBalance: 1000,
          provenance: 'user_entered',
          lastReconciledAt: '2026-12-01T00:00:00Z',
        },
      ],
    }),
  });

  let insertCalled = false;
  const deps: WorkspaceDeps = {
    getSupabase: () => ({}) as SupabaseClient,
    insertTxFn: async (_sb, tx) => {
      insertCalled = true;
      return tx;
    },
  };

  await assert.rejects(
    () =>
      executeAddTransaction(coordinator, deps, {
        kind: 'expense',
        transactionNature: 'internal_transfer',
        amount: 5000,
        category: 'Transfer',
        description: 'INR to USD transfer',
        occurredAt: '2026-12-15',
        accountId: CHECKING_ID,
        destinationAccountId: USD_ACC,
      }),
    /Cross-currency/,
  );

  assert.equal(insertCalled, false);
  assert.equal(coordinator.getState().workspace?.transactions.length, 0);
});

test('Atomic RPCs handle linked add/update/delete, ownership rejection, PGRST202 fallback, and concurrent updates', async () => {
  const coordinator = seedCoordinator();
  const rpcCalls: string[] = [];

  const mockRpcClient = {
    rpc: async (fnName: string, params: Record<string, unknown>) => {
      rpcCalls.push(fnName);
      if (fnName === 'nemo_add_transaction_atomic') {
        const row = params.p_tx as Record<string, unknown>;
        return { data: row, error: null };
      }
      if (fnName === 'nemo_update_transaction_atomic') {
        const row = params.p_tx as Record<string, unknown>;
        return { data: { ...row, id: params.p_tx_id }, error: null };
      }
      if (fnName === 'nemo_delete_transaction_atomic') {
        return { data: { status: 'deleted', deletedId: params.p_tx_id }, error: null };
      }
      return { data: null, error: { code: 'PGRST202', message: 'Not found' } };
    },
  } as unknown as SupabaseClient;

  let separateAccountUpdates = 0;
  const deps: WorkspaceDeps = {
    getSupabase: () => mockRpcClient,
    updateAccountFn: async (_sb, _uid, acc) => {
      separateAccountUpdates += 1;
      return acc;
    },
  };

  // Concurrent linked updates to checking account serialize without losing either delta
  await Promise.all([
    executeAddTransaction(coordinator, deps, {
      kind: 'expense',
      transactionNature: 'standard',
      amount: 1000,
      category: 'Shopping',
      description: 'Order 1',
      occurredAt: '2026-12-15',
      accountId: CHECKING_ID,
    }),
    executeAddTransaction(coordinator, deps, {
      kind: 'expense',
      transactionNature: 'savings_contribution',
      amount: 2500,
      category: 'Savings',
      description: 'Goal top-up',
      occurredAt: '2026-12-15',
      accountId: CHECKING_ID,
      savingsGoalId: GOAL_ID,
    }),
  ]);

  assert.equal(separateAccountUpdates, 0);
  assert.deepEqual(rpcCalls, [
    'nemo_add_transaction_atomic',
    'nemo_add_transaction_atomic',
  ]);
  let ws = coordinator.getState().workspace!;
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 46500);
  assert.equal(ws.savingsGoals.find((g) => g.id === GOAL_ID)?.currentAmount, 12500);

  // Failed RPC (RLS/ownership error 42501) surfaces syncError and leaves local state unchanged
  const failingRpcClient = {
    rpc: async () => ({
      data: null,
      error: { code: '42501', message: 'Ownership validation failed.' },
    }),
  } as unknown as SupabaseClient;

  await assert.rejects(
    () =>
      executeAddTransaction(coordinator, { getSupabase: () => failingRpcClient }, {
        kind: 'expense',
        amount: 500,
        category: 'Shopping',
        description: 'Unauthorized account',
        occurredAt: '2026-12-15',
        accountId: CHECKING_ID,
      }),
    /Failed to save transaction/,
  );
  ws = coordinator.getState().workspace!;
  assert.equal(ws.transactions.length, 2);
  assert.equal(ws.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance, 46500);
  assert.ok(coordinator.getState().syncError?.includes('Ownership validation failed'));

  // Missing RPC (PGRST202) falls back cleanly to client-side safeguards
  const missingRpcClient = {
    rpc: async () => ({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find function' },
    }),
  } as unknown as SupabaseClient;
  let fallbackInsertCount = 0;
  await executeAddTransaction(
    coordinator,
    {
      getSupabase: () => missingRpcClient,
      insertTxFn: async (_sb, tx) => {
        fallbackInsertCount += 1;
        return tx;
      },
      updateAccountFn: async (_sb, _uid, acc) => {
        separateAccountUpdates += 1;
        return acc;
      },
    },
    {
      kind: 'expense',
      amount: 500,
      category: 'Shopping',
      description: 'Fallback tx',
      occurredAt: '2026-12-15',
      accountId: CHECKING_ID,
    },
  );
  assert.equal(fallbackInsertCount, 1);
  assert.equal(separateAccountUpdates, 1);
  assert.equal(
    coordinator.getState().workspace?.accounts.find((a) => a.id === CHECKING_ID)?.actualBalance,
    46000,
  );
});
