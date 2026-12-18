import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SupabasePersistenceError } from '../src/services/supabase/repositories';
import type { HydratedSupabaseWorkspace } from '../src/services/supabase/repositories';
import {
  buildConsentPatchUpdate,
  WorkspaceDeps,
  executeAddIncomeSource,
  executeAddTransaction,
  executeConfirmProposal,
  executeDeleteTransaction,
  executeUpdateTransaction,
  mutateProfileAndOnboarding,
  runEpochGuardedHydration,
} from '../src/store/workspaceActions';
import {
  INITIAL_STORE_STATE,
  WorkspaceCoordinator,
  createInitialWorkspace,
} from '../src/store/workspaceController';
import type { PendingMutationProposal, Transaction } from '../src/types/domain';
import { generateUuid } from '../src/utils/uuid';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeHydratedForUser(userId: string, email: string): HydratedSupabaseWorkspace {
  const base = createInitialWorkspace(userId, email, email.split('@')[0]);
  return {
    profile: base.profile,
    onboarding: base.onboarding,
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [],
  };
}

function makeSeededCoordinator(userId = USER_A, email = 'a@example.com') {
  const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  const started = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId, email, mode: 'supabase', accessToken: 'tok-1' },
    isHydrating: true,
  });
  const ws = createInitialWorkspace(userId, email, 'User');
  coordinator.dispatch({
    type: 'HYDRATION_SUCCEEDED',
    epoch: started.authEpoch,
    userId,
    workspace: ws,
  });
  return { coordinator, epoch: started.authEpoch };
}

const dummySupabase = {} as SupabaseClient;

test('1. Sequential addIncomeSource + addTransaction preserves both without stale-closure loss (QuickActionsModal flow)', async () => {
  const { coordinator } = makeSeededCoordinator();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    insertIncomeFn: async (_s, src) => src,
    insertTxFn: async (_s, tx) => tx,
  };

  await executeAddIncomeSource(coordinator, deps, {
    name: 'Monthly Salary',
    amount: 75000,
    frequency: 'monthly',
    category: 'Salary',
  });
  await executeAddTransaction(coordinator, deps, {
    kind: 'income',
    amount: 75000,
    category: 'Salary',
    description: 'Monthly Salary',
    occurredAt: '2026-12-15',
  });

  const ws = coordinator.getState().workspace!;
  assert.equal(ws.incomeSources.length, 1);
  assert.equal(ws.incomeSources[0].name, 'Monthly Salary');
  assert.equal(ws.transactions.length, 1);
  assert.equal(ws.transactions[0].amount, 75000);
});

test('2. Two concurrent independent mutations preserve both updates deterministically', async () => {
  const { coordinator } = makeSeededCoordinator();
  const incDeferred = createDeferred<never>();
  const txDeferred = createDeferred<never>();

  let resolveInc!: (v: unknown) => void;
  let resolveTx!: (v: unknown) => void;

  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    insertIncomeFn: (_s, src) =>
      new Promise((res) => {
        resolveInc = () => res(src);
        void incDeferred;
      }),
    insertTxFn: (_s, tx) =>
      new Promise((res) => {
        resolveTx = () => res(tx);
        void txDeferred;
      }),
  };

  const p1 = executeAddIncomeSource(coordinator, deps, {
    name: 'Consulting',
    amount: 25000,
    frequency: 'irregular',
    category: 'Freelance & Consulting',
  });
  const p2 = executeAddTransaction(coordinator, deps, {
    kind: 'expense',
    amount: 450,
    category: 'Dining & Chai',
    description: 'Lunch',
    occurredAt: '2026-12-15',
  });

  // Resolve transaction BEFORE income source (out-of-order async completion)
  resolveTx(undefined);
  await p2;
  resolveInc(undefined);
  await p1;

  const ws = coordinator.getState().workspace!;
  assert.equal(ws.transactions.length, 1);
  assert.equal(ws.transactions[0].description, 'Lunch');
  assert.equal(ws.incomeSources.length, 1);
  assert.equal(ws.incomeSources[0].name, 'Consulting');
});

test('3. Updating two different transaction IDs concurrently preserves both edits', async () => {
  const { coordinator, epoch } = makeSeededCoordinator();
  const tx1: Transaction = {
    id: generateUuid(),
    userId: USER_A,
    kind: 'expense',
    transactionNature: 'standard',
    amount: 100,
    currency: 'INR',
    category: 'Shopping',
    description: 'Item 1',
    occurredAt: '2026-12-10',
    provenance: 'user_entered',
    createdAt: '2026-12-10T00:00:00Z',
    updatedAt: '2026-12-10T00:00:00Z',
  };
  const tx2: Transaction = {
    ...tx1,
    id: generateUuid(),
    amount: 200,
    description: 'Item 2',
    occurredAt: '2026-12-11',
  };

  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId: USER_A,
    updater: (prev) => ({ ...prev, transactions: [tx2, tx1] }),
  });

  const resolvers = new Map<string, () => void>();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    updateTxFn: (_s, _u, updated) =>
      new Promise((res) => {
        resolvers.set(updated.id, () => res(updated));
      }),
  };

  const p1 = executeUpdateTransaction(coordinator, deps, tx1.id, { amount: 150 });
  const p2 = executeUpdateTransaction(coordinator, deps, tx2.id, { amount: 275 });

  // Yield microtask so both queued updates invoke updateTxFn
  await Promise.resolve();
  await Promise.resolve();

  // Complete tx2 first, then tx1
  resolvers.get(tx2.id)!();
  await p2;
  resolvers.get(tx1.id)!();
  await p1;

  const list = coordinator.getState().workspace!.transactions;
  assert.equal(list.find((t) => t.id === tx1.id)?.amount, 150);
  assert.equal(list.find((t) => t.id === tx2.id)?.amount, 275);
});

test('4. Hydration finishing after logout is discarded by auth epoch', async () => {
  const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  const started = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_A, email: 'a@example.com', mode: 'supabase', accessToken: 't1' },
    isHydrating: true,
  });

  const deferred = createDeferred<HydratedSupabaseWorkspace>();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: () => deferred.promise,
  };

  const hydrationPromise = runEpochGuardedHydration(coordinator, deps, {
    epoch: started.authEpoch,
    userId: USER_A,
    email: 'a@example.com',
  });

  // User logs out while hydration is in flight
  coordinator.dispatch({ type: 'SIGN_OUT' });

  // Late hydration resolves after logout
  deferred.resolve(makeHydratedForUser(USER_A, 'a@example.com'));
  const applied = await hydrationPromise;

  assert.equal(applied, false);
  assert.equal(coordinator.getState().session, null);
  assert.equal(coordinator.getState().workspace, null);
});

test('5. User A hydration finishing after User B signs in is discarded', async () => {
  const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  const stateA = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_A, email: 'a@example.com', mode: 'supabase', accessToken: 'tok-a' },
    isHydrating: true,
  });

  const defA = createDeferred<HydratedSupabaseWorkspace>();
  const defB = createDeferred<HydratedSupabaseWorkspace>();

  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: (_s, userId) => (userId === USER_A ? defA.promise : defB.promise),
  };

  const hydA = runEpochGuardedHydration(coordinator, deps, {
    epoch: stateA.authEpoch,
    userId: USER_A,
    email: 'a@example.com',
  });

  // User B signs in immediately before User A's fetch finishes
  const stateB = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_B, email: 'b@example.com', mode: 'supabase', accessToken: 'tok-b' },
    isHydrating: true,
  });
  const hydB = runEpochGuardedHydration(coordinator, deps, {
    epoch: stateB.authEpoch,
    userId: USER_B,
    email: 'b@example.com',
  });

  // Resolve B, then resolve stale A afterwards
  defB.resolve(makeHydratedForUser(USER_B, 'b@example.com'));
  assert.equal(await hydB, true);

  defA.resolve(makeHydratedForUser(USER_A, 'a@example.com'));
  assert.equal(await hydA, false);

  assert.equal(coordinator.getState().session?.userId, USER_B);
  assert.equal(coordinator.getState().workspace?.profile.id, USER_B);
});

test('5b. Profile hydration and consent persistence are serialized', async () => {
  const { coordinator, epoch } = makeSeededCoordinator(USER_A, 'a@example.com');
  const staleRemote = makeHydratedForUser(USER_A, 'a@example.com');
  staleRemote.profile.consent.aiContextRetrieval = false;
  const hydration = runEpochGuardedHydration(coordinator, {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => staleRemote,
  }, { epoch, userId: USER_A, email: 'a@example.com' });

  await mutateProfileAndOnboarding(
    coordinator,
    {
      getSupabase: () => dummySupabase,
      upsertProfileFn: async () => {},
    },
    (prev) => buildConsentPatchUpdate(prev, { aiContextRetrieval: true }),
  );
  assert.equal(await hydration, true);
  assert.equal(coordinator.getState().workspace?.profile.consent.aiContextRetrieval, true);
});

test('5c. Failed consent persistence is visible and leaves consent disabled', async () => {
  const { coordinator } = makeSeededCoordinator(USER_A, 'a@example.com');
  const before = coordinator.getState().workspace!.profile.consent;
  await assert.rejects(() => mutateProfileAndOnboarding(
    coordinator,
    {
      getSupabase: () => dummySupabase,
      upsertProfileFn: async () => {
        throw new SupabasePersistenceError('user_profiles', 'RLS denied', '42501', 'rls_denied');
      },
    },
    (prev) => buildConsentPatchUpdate(prev, { aiContextRetrieval: true }),
  ));
  assert.deepEqual(coordinator.getState().workspace!.profile.consent, before);
  assert.ok(/RLS denied/.test(coordinator.getState().syncError ?? ''));
});

test('6. TOKEN_REFRESHED updates active session accessToken without resetting workspace or triggering hydration', async () => {
  const { coordinator } = makeSeededCoordinator(USER_A, 'a@example.com');
  let scheduledHydrations = 0;

  coordinator.applyAuthEvent(
    'TOKEN_REFRESHED',
    { user: { id: USER_A, email: 'a@example.com' }, access_token: 'tok-refreshed-2' },
    () => {
      scheduledHydrations += 1;
    },
  );

  await Promise.resolve();
  assert.equal(scheduledHydrations, 0);
  assert.equal(coordinator.getState().session?.accessToken, 'tok-refreshed-2');
  assert.equal(coordinator.getState().workspace?.profile.id, USER_A);
});

test('7. External SIGNED_IN schedules and completes hydration outside auth callback without duplicating active hydration', async () => {
  const coordinator = new WorkspaceCoordinator({
    ...INITIAL_STORE_STATE,
    isHydrating: false,
  });

  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async (_s, userId, email) => makeHydratedForUser(userId, email),
  };

  let hydrationDone!: () => void;
  const waited = new Promise<void>((res) => {
    hydrationDone = res;
  });
  let hydrationCalls = 0;

  coordinator.applyAuthEvent(
    'SIGNED_IN',
    { user: { id: USER_B, email: 'b@example.com' }, access_token: 'ext-tok' },
    (target) => {
      hydrationCalls += 1;
      void runEpochGuardedHydration(coordinator, deps, target).then(() => hydrationDone());
    },
  );

  // Immediately firing duplicate SIGNED_IN for same user before microtask completes should NOT double-hydrate
  coordinator.applyAuthEvent(
    'SIGNED_IN',
    { user: { id: USER_B, email: 'b@example.com' }, access_token: 'ext-tok' },
    () => {
      hydrationCalls += 1;
    },
  );

  await waited;
  assert.equal(hydrationCalls, 1);
  assert.equal(coordinator.getState().session?.userId, USER_B);
  assert.equal(coordinator.getState().workspace?.profile.id, USER_B);
});

test('8. Failed persistence surfaces syncError and does not change workspace state', async () => {
  const { coordinator } = makeSeededCoordinator();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    insertTxFn: async () => {
      throw new SupabasePersistenceError('transactions', 'Connection timed out', '503');
    },
  };

  await assert.rejects(
    () =>
      executeAddTransaction(coordinator, deps, {
        kind: 'expense',
        amount: 500,
        category: 'Shopping',
        description: 'Should not persist',
        occurredAt: '2026-12-15',
      }),
    /Failed to save transaction/,
  );

  assert.equal(coordinator.getState().workspace?.transactions.length, 0);
  assert.ok(coordinator.getState().syncError?.includes('Connection timed out'));
});

test('9. Failed AI action confirmation surfaces syncError, throws for UI handling, and keeps proposal pending', async () => {
  const { coordinator, epoch } = makeSeededCoordinator();
  const proposal: PendingMutationProposal = {
    id: 'prop-1',
    type: 'create_expense',
    summary: 'Add ₹450 expense',
    payload: {
      amount: 450,
      category: 'Dining & Chai',
      description: 'Coffee',
      occurredAt: '2026-12-15',
    },
    status: 'pending_confirmation',
  };

  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId: USER_A,
    updater: (prev) => ({
      ...prev,
      chatMessages: [
        ...prev.chatMessages,
        {
          id: 'msg-prop-1',
          userId: USER_A,
          role: 'nemo',
          content: 'Confirm?',
          proposal,
          createdAt: '2026-12-15T00:00:00Z',
        },
      ],
    }),
  });

  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    confirmProposalAtomicFn: async () => {
      throw new SupabasePersistenceError('ai_messages', 'Database write rejected', '500');
    },
  };

  await assert.rejects(
    () => executeConfirmProposal(coordinator, deps, 'msg-prop-1', proposal),
    /Database write rejected/,
  );

  const state = coordinator.getState();
  assert.ok(state.syncError?.includes('Database write rejected'));
  const msg = state.workspace!.chatMessages.find((m) => m.id === 'msg-prop-1');
  assert.equal(msg?.proposal?.status, 'pending_confirmation');
  assert.equal(state.workspace!.transactions.length, 0);
});

test('10. Deleting an ambiguous/missing or RLS-denied record returns explicit error outcome and keeps state untouched', async () => {
  const { coordinator } = makeSeededCoordinator();

  const notFoundDeps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    deleteTxFn: async () => ({ status: 'not_found_or_inaccessible', deletedId: null }),
  };
  await assert.rejects(
    () => executeDeleteTransaction(coordinator, notFoundDeps, generateUuid()),
    /not found or is inaccessible/i,
  );
  assert.ok(coordinator.getState().syncError?.includes('not found'));

  const rlsDeps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    deleteTxFn: async () => ({ status: 'rls_denied', deletedId: null }),
  };
  await assert.rejects(
    () => executeDeleteTransaction(coordinator, rlsDeps, generateUuid()),
    /Permission denied/i,
  );
  assert.ok(coordinator.getState().syncError?.includes('Permission denied'));
});

test('11. Interactive sign-in firing synchronous SIGNED_IN event does not prematurely invalidate signIn epoch', async () => {
  const coordinator = new WorkspaceCoordinator({
    ...INITIAL_STORE_STATE,
    isHydrating: false,
  });

  const pre = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: null,
    isHydrating: true,
  });
  const signInEpoch = pre.authEpoch;
  coordinator.beginInteractiveAuth(signInEpoch);

  let scheduledFromEvent = 0;
  // Simulate Supabase signInWithPassword emitting SIGNED_IN mid-call before resolving
  coordinator.applyAuthEvent(
    'SIGNED_IN',
    { user: { id: USER_A, email: 'a@example.com' }, access_token: 'tok-a' },
    () => {
      scheduledFromEvent += 1;
    },
  );
  coordinator.endInteractiveAuth(signInEpoch);

  assert.equal(scheduledFromEvent, 0);
  assert.equal(coordinator.getState().authEpoch, signInEpoch);
});
