import test from 'node:test';
import assert from 'node:assert/strict';
import {
  authenticatedSnapshotStorageKey,
  loadContinuityEnvelope,
  loadAuthenticatedSnapshot,
  loadNemoMessageDrafts,
  loadTransactionDrafts,
  saveNemoMessageDraft,
  saveAuthenticatedSnapshot,
  saveTransactionDraft,
} from '../src/services/continuity/continuitySnapshotStorage';
import { runEpochGuardedHydration, type WorkspaceDeps } from '../src/store/workspaceActions';
import {
  INITIAL_STORE_STATE,
  WorkspaceCoordinator,
  createInitialWorkspace,
} from '../src/store/workspaceController';
import type { HydratedSupabaseWorkspace } from '../src/services/supabase/repositories';
import type { SupabaseClient } from '@supabase/supabase-js';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const capturedAt = '2026-12-18T00:00:00.000Z';
const dummySupabase = {} as SupabaseClient;

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => { values.set(key, value); },
  };
}

function remoteWorkspace(userId: string, email: string): HydratedSupabaseWorkspace {
  const workspace = createInitialWorkspace(userId, email, email.split('@')[0]);
  return {
    profile: workspace.profile,
    onboarding: workspace.onboarding,
    accounts: workspace.accounts,
    incomeSources: workspace.incomeSources,
    transactions: workspace.transactions,
    budgets: workspace.budgets,
    savingsGoals: workspace.savingsGoals,
    chatMessages: workspace.chatMessages,
  };
}

function authenticatedCoordinator(userId = USER_A) {
  const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  const started = coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId, email: `${userId}@example.com`, mode: 'supabase', accessToken: 'token-not-persisted' },
    isHydrating: true,
  });
  return { coordinator, epoch: started.authEpoch };
}

test('authenticated snapshot storage is user-scoped and excludes credentials', async () => {
  const storage = memoryStorage();
  const workspace = createInitialWorkspace(USER_A, 'a@example.com');
  await saveAuthenticatedSnapshot(USER_A, workspace, capturedAt, storage);
  const raw = storage.values.get(authenticatedSnapshotStorageKey(USER_A));
  assert.ok(raw);
  assert.equal(raw.includes('token-not-persisted'), false);
  assert.equal((await loadAuthenticatedSnapshot(USER_A, storage))?.workspace.profile.id, USER_A);
  assert.equal(await loadAuthenticatedSnapshot(USER_B, storage), null);
});

test('transaction and Nemo drafts persist in separate account-scoped envelope collections', async () => {
  const storage = memoryStorage();
  const supabaseScope = { mode: 'supabase' as const, providerUserId: USER_A };
  const localScope = { mode: 'local' as const, localAccountId: `local-${USER_A}` };
  await saveTransactionDraft(supabaseScope, {
    draftId: 'tx-draft-1', accountScope: supabaseScope, kind: 'expense', amountText: '450', category: 'Food',
    description: 'Groceries', occurredAt: '2026-12-18', createdAt: capturedAt, updatedAt: capturedAt, status: 'created',
  }, storage);
  await saveNemoMessageDraft(supabaseScope, {
    draftId: 'nemo-draft-1', accountScope: supabaseScope, clientMessageId: 'client-1', content: 'How much can I save?',
    createdAt: capturedAt, updatedAt: capturedAt, status: 'created',
  }, storage);
  await saveTransactionDraft(localScope, {
    draftId: 'local-draft-1', accountScope: localScope, kind: 'income', amountText: '80000', category: 'Salary',
    description: 'Salary', occurredAt: '2026-12-18', createdAt: capturedAt, updatedAt: capturedAt, status: 'created',
  }, storage);
  assert.equal((await loadTransactionDrafts(supabaseScope, storage)).length, 1);
  assert.equal((await loadNemoMessageDrafts(supabaseScope, storage))[0].content, 'How much can I save?');
  assert.equal((await loadTransactionDrafts(localScope, storage))[0].draftId, 'local-draft-1');
  assert.equal(await loadContinuityEnvelope({ mode: 'supabase', providerUserId: USER_B }, storage), null);
});

test('concurrent snapshot and draft writes preserve newer envelope contents', async () => {
  const storage = memoryStorage();
  const scope = { mode: 'supabase' as const, providerUserId: USER_A };
  await Promise.all([
    saveAuthenticatedSnapshot(USER_A, createInitialWorkspace(USER_A, 'a@example.com'), capturedAt, storage),
    saveTransactionDraft(scope, {
      draftId: 'tx-concurrent', accountScope: scope, kind: 'expense', amountText: '100', category: 'Food',
      description: 'Coffee', occurredAt: '2026-12-18', createdAt: capturedAt, updatedAt: capturedAt, status: 'created',
    }, storage),
    saveNemoMessageDraft(scope, {
      draftId: 'nemo-concurrent', accountScope: scope, clientMessageId: 'client-concurrent', content: 'Review my spending',
      createdAt: capturedAt, updatedAt: capturedAt, status: 'created',
    }, storage),
  ]);
  const envelope = await loadContinuityEnvelope(scope, storage);
  assert.ok(envelope?.lastServerSnapshot);
  assert.equal(envelope?.transactionDrafts[0].draftId, 'tx-concurrent');
  assert.equal(envelope?.nemoMessageDrafts[0].draftId, 'nemo-concurrent');
});

test('successful server hydration persists the authoritative snapshot and marks synchronized', async () => {
  const { coordinator, epoch } = authenticatedCoordinator();
  const storage = memoryStorage();
  let saved = 0;
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => remoteWorkspace(USER_A, 'a@example.com'),
    saveAuthenticatedSnapshotFn: async (userId, workspace) => {
      saved += 1;
      await saveAuthenticatedSnapshot(userId, workspace, capturedAt, storage);
    },
  };
  assert.equal(await runEpochGuardedHydration(coordinator, deps, { epoch, userId: USER_A, email: 'a@example.com' }), true);
  assert.equal(saved, 1);
  assert.equal(coordinator.getState().workspaceSnapshotStatus, 'synchronized');
  assert.equal((await loadAuthenticatedSnapshot(USER_A, storage))?.workspace.profile.id, USER_A);
});

test('failed server hydration restores only the matching snapshot as cached offline', async () => {
  const storage = memoryStorage();
  const workspace = createInitialWorkspace(USER_A, 'a@example.com');
  workspace.transactions.push({
    id: 'cached-tx', userId: USER_A, kind: 'expense', amount: 125, currency: 'INR', category: 'Food',
    description: 'Cached lunch', occurredAt: '2026-12-17', provenance: 'user_entered', createdAt: capturedAt, updatedAt: capturedAt,
  });
  await saveAuthenticatedSnapshot(USER_A, workspace, capturedAt, storage);
  const { coordinator, epoch } = authenticatedCoordinator();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => { throw new Error('offline'); },
    loadAuthenticatedSnapshotFn: (userId) => loadAuthenticatedSnapshot(userId, storage),
  };
  assert.equal(await runEpochGuardedHydration(coordinator, deps, { epoch, userId: USER_A, email: 'a@example.com' }), true);
  assert.equal(coordinator.getState().workspaceSnapshotStatus, 'cached_offline');
  assert.equal(coordinator.getState().lastSuccessfulSyncAt, capturedAt);
  assert.equal(coordinator.getState().workspace?.transactions[0].id, 'cached-tx');
  assert.equal(coordinator.getState().syncError, null);
});

test('corrupt or unsupported snapshots fail closed and leave the workspace unavailable', async () => {
  const storage = memoryStorage();
  storage.values.set(authenticatedSnapshotStorageKey(USER_A), '{bad-json');
  const { coordinator, epoch } = authenticatedCoordinator();
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => { throw new Error('offline'); },
    loadAuthenticatedSnapshotFn: (userId) => loadAuthenticatedSnapshot(userId, storage),
  };
  assert.equal(await runEpochGuardedHydration(coordinator, deps, { epoch, userId: USER_A, email: 'a@example.com' }), false);
  assert.equal(coordinator.getState().workspace, null);
  assert.ok(/Could not load/.test(coordinator.getState().syncError ?? ''));
});

test('authoritative network recovery replaces cached state and stale auth cannot commit', async () => {
  const storage = memoryStorage();
  await saveAuthenticatedSnapshot(USER_A, createInitialWorkspace(USER_A, 'a@example.com'), capturedAt, storage);
  const { coordinator, epoch } = authenticatedCoordinator();
  let useNetwork = false;
  const deps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => {
      if (!useNetwork) throw new Error('offline');
      const remote = remoteWorkspace(USER_A, 'a@example.com');
      remote.profile.preferredName = 'Authoritative';
      return remote;
    },
    loadAuthenticatedSnapshotFn: (userId) => loadAuthenticatedSnapshot(userId, storage),
    saveAuthenticatedSnapshotFn: async (userId, workspace) => saveAuthenticatedSnapshot(userId, workspace, capturedAt, storage),
  };
  await runEpochGuardedHydration(coordinator, deps, { epoch, userId: USER_A, email: 'a@example.com' });
  assert.equal(coordinator.getState().workspaceSnapshotStatus, 'cached_offline');
  useNetwork = true;
  await runEpochGuardedHydration(coordinator, deps, { epoch, userId: USER_A, email: 'a@example.com' });
  assert.equal(coordinator.getState().workspaceSnapshotStatus, 'synchronized');
  assert.equal(coordinator.getState().workspace?.profile.preferredName, 'Authoritative');

  const stale = authenticatedCoordinator(USER_B);
  const staleDeps: WorkspaceDeps = {
    getSupabase: () => dummySupabase,
    fetchWorkspaceFn: async () => {
      stale.coordinator.dispatch({ type: 'SIGN_OUT' });
      return remoteWorkspace(USER_B, 'b@example.com');
    },
  };
  assert.equal(await runEpochGuardedHydration(stale.coordinator, staleDeps, { epoch: stale.epoch, userId: USER_B, email: 'b@example.com' }), false);
  assert.equal(stale.coordinator.getState().workspace, null);
});
