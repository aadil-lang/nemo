import AsyncStorage from '@react-native-async-storage/async-storage';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  applyTransactionEffectsToAccounts,
  applyTransactionEffectsToGoals,
  validateTransactionDomainRules,
} from '../services/finance/financeEngine';
import {
  addMinor,
  fromMinorUnits,
  multiplyMinorRatio,
  toMinorUnits,
} from '../services/finance/money';
import { COUNTRIES } from '../services/globalisation/locale';
import {
  loadAuthenticatedSnapshot,
  saveAuthenticatedSnapshot,
} from '../services/continuity/continuitySnapshotStorage';
import {
  buildTransactionFingerprint,
  confirmStatementCandidates,
} from '../services/statements/statementPipeline';
import {
  DeleteResult,
  HydratedSupabaseWorkspace,
  SupabasePersistenceError,
  addTransactionAtomicRpc,
  confirmProposalAtomicRpc,
  deleteBankAccountRow,
  deleteBudgetRow,
  deleteIncomeSourceRow,
  deleteSavingsGoalRow,
  deleteTransactionAtomicRpc,
  deleteTransactionRow,
  fetchAuthenticatedWorkspace,
  insertAiActionAuditRow,
  insertAiMessageRow,
  markOnboardingCompletedRow,
  insertBankAccountRow,
  insertIncomeSourceRow,
  insertSavingsGoalRow,
  insertTransactionRow,
  insertTransactionsBatch,
  updateAiMessageProposalRow,
  updateBankAccountRow,
  updateIncomeSourceRow,
  updateSavingsGoalRow,
  updateTransactionAtomicRpc,
  updateTransactionRow,
  upsertBudgetRow,
  upsertUserProfileRow,
} from '../services/supabase/repositories';
import {
  BankAccount,
  Budget,
  ChatMessage,
  ConsentRecord,
  CountryCode,
  IncomeFrequency,
  IncomeSource,
  OnboardingState,
  OnboardingStepKey,
  PendingMutationProposal,
  SavingsGoal,
  Transaction,
  TransactionKind,
  TransactionNature,
  UserProfile,
} from '../types/domain';
import { generateUuid } from '../utils/uuid';
import {
  UserWorkspaceData,
  WorkspaceCoordinator,
  createWelcomeChatMessages,
  mergeByIdAppend,
  replaceById,
  sortTransactionsDesc,
} from './workspaceController';

export interface WorkspaceDeps {
  getSupabase: () => SupabaseClient | null;
  saveLocalWorkspace?: (next: UserWorkspaceData) => Promise<void>;
  fetchWorkspaceFn?: typeof fetchAuthenticatedWorkspace;
  upsertProfileFn?: typeof upsertUserProfileRow;
  markOnboardingCompletedFn?: typeof markOnboardingCompletedRow;
  insertAccountFn?: typeof insertBankAccountRow;
  updateAccountFn?: typeof updateBankAccountRow;
  deleteAccountFn?: typeof deleteBankAccountRow;
  insertIncomeFn?: typeof insertIncomeSourceRow;
  updateIncomeFn?: typeof updateIncomeSourceRow;
  deleteIncomeFn?: typeof deleteIncomeSourceRow;
  insertTxFn?: typeof insertTransactionRow;
  insertTxBatchFn?: typeof insertTransactionsBatch;
  updateTxFn?: typeof updateTransactionRow;
  deleteTxFn?: typeof deleteTransactionRow;
  addTxAtomicFn?: typeof addTransactionAtomicRpc;
  confirmProposalAtomicFn?: typeof confirmProposalAtomicRpc;
  updateTxAtomicFn?: typeof updateTransactionAtomicRpc;
  deleteTxAtomicFn?: typeof deleteTransactionAtomicRpc;
  upsertBudgetFn?: typeof upsertBudgetRow;
  deleteBudgetFn?: typeof deleteBudgetRow;
  insertGoalFn?: typeof insertSavingsGoalRow;
  updateGoalFn?: typeof updateSavingsGoalRow;
  insertAiMessageFn?: typeof insertAiMessageRow;
  deleteGoalFn?: typeof deleteSavingsGoalRow;
  saveAuthenticatedSnapshotFn?: typeof saveAuthenticatedSnapshot;
  loadAuthenticatedSnapshotFn?: typeof loadAuthenticatedSnapshot;
}

export const localDataStorageKey = (userId: string) =>
  `nemo:local_workspace:${userId}:v1`;

export async function defaultSaveLocalWorkspace(next: UserWorkspaceData): Promise<void> {
  await AsyncStorage.setItem(localDataStorageKey(next.profile.id), JSON.stringify(next));
}

function errMsg(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function isSupabaseSession(coordinator: WorkspaceCoordinator): boolean {
  return coordinator.getState().session?.mode === 'supabase';
}

function getAuthenticatedClient(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
): SupabaseClient | null {
  if (!isSupabaseSession(coordinator)) return null;
  return deps.getSupabase();
}

function assertDeleted(entity: string, result: DeleteResult): void {
  if (result.status === 'deleted') return;
  if (result.status === 'rls_denied') {
    throw new Error(`Permission denied while deleting ${entity}.`);
  }
  throw new Error(`${entity} was not found or is inaccessible.`);
}

export async function runEpochGuardedHydration(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  params: { epoch: number; userId: string; email: string; preferredName?: string },
): Promise<boolean> {
  const { epoch, userId, email, preferredName = '' } = params;
  return coordinator.enqueueKeyed(`profile:${epoch}:${userId}`, async () => {
    const supabase = deps.getSupabase();
    if (!supabase) {
      coordinator.dispatch({
        type: 'HYDRATION_FAILED',
        epoch,
        userId,
        error: 'Supabase client is not configured.',
      });
      return false;
    }

    coordinator.setInFlightHydrationUserId(userId);
    try {
      const fetchFn = deps.fetchWorkspaceFn ?? fetchAuthenticatedWorkspace;
      const remote: HydratedSupabaseWorkspace = await fetchFn(
        supabase,
        userId,
        email,
        preferredName,
      );

      if (!coordinator.isEpochAndUserCurrent(epoch, userId)) {
        return false;
      }

      const hydrated: UserWorkspaceData = {
        ...remote,
        statementJobs: [],
        chatMessages:
          remote.chatMessages && remote.chatMessages.length > 0
            ? remote.chatMessages
            : createWelcomeChatMessages(userId),
      };
      const synchronizedAt = new Date().toISOString();
      try {
        await (deps.saveAuthenticatedSnapshotFn ?? saveAuthenticatedSnapshot)(userId, hydrated, synchronizedAt);
      } catch {
        // Server hydration remains authoritative even if the continuity cache cannot update.
        // The previous valid snapshot is not replaced by a failed storage write.
      }
      coordinator.dispatch({
        type: 'HYDRATION_SUCCEEDED',
        epoch,
        userId,
        workspace: hydrated,
        snapshotStatus: 'synchronized',
        lastSuccessfulSyncAt: synchronizedAt,
      });
      return true;
    } catch (err) {
      const msg = `Could not load your remote financial workspace: ${errMsg(err, 'Network error')}`;
      const cached = await (deps.loadAuthenticatedSnapshotFn ?? loadAuthenticatedSnapshot)(userId);
      if (cached && coordinator.isEpochAndUserCurrent(epoch, userId)) {
        coordinator.dispatch({
          type: 'HYDRATION_SUCCEEDED',
          epoch,
          userId,
          workspace: cached.workspace,
          snapshotStatus: 'cached_offline',
          lastSuccessfulSyncAt: cached.lastSuccessfulSyncAt,
        });
        return true;
      }
      coordinator.dispatch({
        type: 'HYDRATION_FAILED',
        epoch,
        userId,
        error: msg,
      });
      return false;
    } finally {
      if (coordinator.getInFlightHydrationUserId() === userId) {
        coordinator.setInFlightHydrationUserId(null);
      }
    }
  });
}

export async function mutateProfileAndOnboarding(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  buildPatch: (prev: UserWorkspaceData) => {
    profile: UserProfile;
    onboarding: OnboardingState;
  },
): Promise<void> {
  const startState = coordinator.getState();
  if (!startState.workspace || !startState.session) return;
  const epoch = startState.authEpoch;
  const userId = startState.session.userId;

  await coordinator.enqueueKeyed(`profile:${epoch}:${userId}`, async () => {
    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    const latest = coordinator.getState().workspace;
    if (!latest || latest.profile.id !== userId) return;

    const { profile, onboarding } = buildPatch(latest);
    const supabase = getAuthenticatedClient(coordinator, deps);

    if (supabase) {
      try {
        const upsertFn = deps.upsertProfileFn ?? upsertUserProfileRow;
        await upsertFn(supabase, profile, onboarding);
      } catch (err) {
        const msg = `Unable to save profile changes to Supabase: ${errMsg(err, 'Network error')}`;
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
        throw new Error(msg);
      }
      if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
      coordinator.dispatch({
        type: 'MUTATE_WORKSPACE',
        epoch,
        userId,
        updater: (prev) => ({
          ...prev,
          profile,
          onboarding,
        }),
      });
      return;
    }

    const next: UserWorkspaceData = { ...latest, profile, onboarding };
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)(next);
    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({ ...prev, profile, onboarding }),
    });
  });
}

export async function executeAddIncomeSource(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  input: {
    name: string;
    amount: number;
    frequency: IncomeFrequency;
    category: string;
  },
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const now = new Date().toISOString();

  const item: IncomeSource = {
    id: generateUuid(),
    userId,
    name: input.name.trim(),
    amount: input.amount,
    currency: start.workspace.profile.currency,
    frequency: input.frequency,
    category: input.category,
    isActive: true,
    provenance: 'user_entered',
    createdAt: now,
    updatedAt: now,
  };

  const supabase = getAuthenticatedClient(coordinator, deps);
  let saved = item;
  if (supabase) {
    try {
      saved = await (deps.insertIncomeFn ?? insertIncomeSourceRow)(supabase, item);
    } catch (err) {
      const msg = `Failed to save income source: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      incomeSources: mergeByIdAppend(latest.incomeSources, saved),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      incomeSources: mergeByIdAppend(prev.incomeSources, saved),
    }),
    nextGlobalNemoState: 'happy',
  });
}

export async function executeUpdateIncomeSource(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
  patch: Partial<IncomeSource>,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  await coordinator.enqueueKeyed(`income:${epoch}:${id}`, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    const target = latest.incomeSources.find((s) => s.id === id);
    if (!target) return;

    const updated: IncomeSource = {
      ...target,
      ...patch,
      updatedAt: new Date().toISOString(),
    };

    const supabase = getAuthenticatedClient(coordinator, deps);
    let saved = updated;
    if (supabase) {
      try {
        saved = await (deps.updateIncomeFn ?? updateIncomeSourceRow)(
          supabase,
          userId,
          updated,
        );
      } catch (err) {
        const msg = `Failed to update income source: ${errMsg(err, 'Network error')}`;
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
        throw new Error(msg);
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        incomeSources: replaceById(latest.incomeSources, saved),
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        incomeSources: replaceById(prev.incomeSources, saved),
      }),
    });
  });
}

export async function executeDeleteIncomeSource(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const supabase = getAuthenticatedClient(coordinator, deps);
  if (supabase) {
    try {
      const del = await (deps.deleteIncomeFn ?? deleteIncomeSourceRow)(
        supabase,
        userId,
        id,
      );
      assertDeleted('Income source', del);
    } catch (err) {
      const msg = `Failed to delete income source: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      incomeSources: latest.incomeSources.filter((s) => s.id !== id),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      incomeSources: prev.incomeSources.filter((s) => s.id !== id),
    }),
  });
}

function changedAccounts(prev: BankAccount[], next: BankAccount[]): BankAccount[] {
  const prevMap = new Map(prev.map((a) => [a.id, a]));
  return next.filter((a) => {
    const old = prevMap.get(a.id);
    return !old || old.actualBalance !== a.actualBalance;
  });
}

function changedGoals(prev: SavingsGoal[], next: SavingsGoal[]): SavingsGoal[] {
  const prevMap = new Map(prev.map((g) => [g.id, g]));
  return next.filter((g) => {
    const old = prevMap.get(g.id);
    return !old || old.currentAmount !== g.currentAmount;
  });
}

async function persistLinkedUpdatesWithRollback(
  supabase: SupabaseClient,
  userId: string,
  deps: WorkspaceDeps,
  prevAccounts: BankAccount[],
  nextAccounts: BankAccount[],
  prevGoals: SavingsGoal[],
  nextGoals: SavingsGoal[],
): Promise<{ accounts: BankAccount[]; goals: SavingsGoal[] }> {
  const accountUpdates = changedAccounts(prevAccounts, nextAccounts);
  const goalUpdates = changedGoals(prevGoals, nextGoals);
  const updatedAccounts: BankAccount[] = [];
  const updatedGoals: SavingsGoal[] = [];

  try {
    for (const acc of accountUpdates) {
      const savedAcc = await (deps.updateAccountFn ?? updateBankAccountRow)(
        supabase,
        userId,
        acc,
      );
      updatedAccounts.push(savedAcc);
    }
    for (const goal of goalUpdates) {
      const savedGoal = await (deps.updateGoalFn ?? updateSavingsGoalRow)(
        supabase,
        userId,
        goal,
      );
      updatedGoals.push(savedGoal);
    }
    return {
      accounts: updatedAccounts.reduce((acc, item) => replaceById(acc, item), prevAccounts),
      goals: updatedGoals.reduce((acc, item) => replaceById(acc, item), prevGoals),
    };
  } catch (err) {
    // Best-effort rollback of any account/goal rows already persisted in this step.
    for (const savedAcc of updatedAccounts) {
      const original = prevAccounts.find((a) => a.id === savedAcc.id);
      if (original) {
        await (deps.updateAccountFn ?? updateBankAccountRow)(
          supabase,
          userId,
          original,
        ).catch(() => {});
      }
    }
    for (const savedGoal of updatedGoals) {
      const original = prevGoals.find((g) => g.id === savedGoal.id);
      if (original) {
        await (deps.updateGoalFn ?? updateSavingsGoalRow)(
          supabase,
          userId,
          original,
        ).catch(() => {});
      }
    }
    throw err;
  }
}

export async function executeAddTransaction(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  input: {
    kind: TransactionKind;
    transactionNature?: TransactionNature;
    amount: number;
    category: string;
    description: string;
    occurredAt: string;
    postedAt?: string;
    merchant?: string;
    accountId?: string;
    destinationAccountId?: string;
    savingsGoalId?: string;
    originalTransactionId?: string;
    provenance?: Transaction['provenance'];
  },
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const run = async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;

    const now = new Date().toISOString();
    const tx: Transaction = {
      id: generateUuid(),
      userId,
      kind: input.kind,
      transactionNature: input.transactionNature ?? 'standard',
      amount: fromMinorUnits(
        toMinorUnits(input.amount, latest.profile.currency),
        latest.profile.currency,
      ),
      currency: latest.profile.currency,
      category: input.category,
      description: input.description.trim() || input.category,
      merchant: input.merchant?.trim(),
      occurredAt: input.occurredAt,
      postedAt: input.postedAt,
      accountId: input.accountId,
      destinationAccountId: input.destinationAccountId,
      savingsGoalId: input.savingsGoalId,
      originalTransactionId: input.originalTransactionId,
      provenance: input.provenance ?? 'user_entered',
      fingerprint: buildTransactionFingerprint(
        input.occurredAt,
        input.amount,
        input.kind,
        input.merchant || input.description || input.category,
      ),
      createdAt: now,
      updatedAt: now,
    };

    try {
      validateTransactionDomainRules(tx, latest.accounts, latest.transactions);
    } catch (err) {
      const msg = errMsg(err, 'Invalid transaction');
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }

    const nextAccounts = applyTransactionEffectsToAccounts(latest.accounts, tx, 1, now);
    const nextGoals = applyTransactionEffectsToGoals(latest.savingsGoals, tx, 1, now);

    const supabase = getAuthenticatedClient(coordinator, deps);
    let saved = tx;
    let persistedAccounts = nextAccounts;
    let persistedGoals = nextGoals;

    if (supabase) {
      let usedAtomicRpc = false;
      const canTryAtomicRpc =
        Boolean(deps.addTxAtomicFn) ||
        (hasLinkedEntities && typeof supabase.rpc === 'function');

      if (canTryAtomicRpc) {
        try {
          saved = await (deps.addTxAtomicFn ?? addTransactionAtomicRpc)(supabase, tx);
          usedAtomicRpc = true;
        } catch (err) {
          if (
            !(err instanceof SupabasePersistenceError && err.kind === 'migration_required')
          ) {
            const msg = `Failed to save transaction: ${errMsg(err, 'Network error')}`;
            coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
            throw new Error(msg);
          }
        }
      }

      if (!usedAtomicRpc) {
        let inserted = false;
        try {
          saved = await (deps.insertTxFn ?? insertTransactionRow)(supabase, tx);
          inserted = true;
          const linked = await persistLinkedUpdatesWithRollback(
            supabase,
            userId,
            deps,
            latest.accounts,
            nextAccounts,
            latest.savingsGoals,
            nextGoals,
          );
          persistedAccounts = linked.accounts;
          persistedGoals = linked.goals;
        } catch (err) {
          if (inserted) {
            await (deps.deleteTxFn ?? deleteTransactionRow)(supabase, userId, saved.id).catch(
              () => {},
            );
          }
          const msg = `Failed to save transaction: ${errMsg(err, 'Network error')}`;
          coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
          throw new Error(msg);
        }
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        transactions: sortTransactionsDesc(mergeByIdAppend(latest.transactions, saved)),
        accounts: persistedAccounts,
        savingsGoals: persistedGoals,
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        transactions: sortTransactionsDesc(mergeByIdAppend(prev.transactions, saved)),
        accounts: persistedAccounts.reduce((acc, a) => replaceById(acc, a), prev.accounts),
        savingsGoals: persistedGoals.reduce(
          (acc, g) => replaceById(acc, g),
          prev.savingsGoals,
        ),
      }),
      nextGlobalNemoState: 'happy',
    });
  };

  const hasLinkedEntities = Boolean(
    input.accountId || input.destinationAccountId || input.savingsGoalId,
  );
  if (hasLinkedEntities) {
    await coordinator.enqueueKeyed(`ledger:${epoch}:${userId}`, run);
  } else {
    await run();
  }
}

export async function executeUpdateTransaction(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
  patch: Partial<Transaction>,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const existingTarget = start.workspace.transactions.find((t) => t.id === id);
  const hasLinkedEntities = Boolean(
    existingTarget?.accountId ||
      existingTarget?.destinationAccountId ||
      existingTarget?.savingsGoalId ||
      patch.accountId ||
      patch.destinationAccountId ||
      patch.savingsGoalId,
  );
  const queueKey = hasLinkedEntities ? `ledger:${epoch}:${userId}` : `tx:${epoch}:${id}`;

  await coordinator.enqueueKeyed(queueKey, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    const target = latest.transactions.find((t) => t.id === id);
    if (!target) return;

    const now = new Date().toISOString();
    const updated: Transaction = {
      ...target,
      ...patch,
      updatedAt: now,
    };

    try {
      validateTransactionDomainRules(updated, latest.accounts, latest.transactions);
    } catch (err) {
      const msg = errMsg(err, 'Invalid transaction');
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }

    const revertedAccounts = applyTransactionEffectsToAccounts(latest.accounts, target, -1, now);
    const nextAccounts = applyTransactionEffectsToAccounts(revertedAccounts, updated, 1, now);
    const revertedGoals = applyTransactionEffectsToGoals(latest.savingsGoals, target, -1, now);
    const nextGoals = applyTransactionEffectsToGoals(revertedGoals, updated, 1, now);

    const supabase = getAuthenticatedClient(coordinator, deps);
    let saved = updated;
    let persistedAccounts = nextAccounts;
    let persistedGoals = nextGoals;

    if (supabase) {
      let usedAtomicRpc = false;
      const canTryAtomicRpc =
        Boolean(deps.updateTxAtomicFn) ||
        (hasLinkedEntities && typeof supabase.rpc === 'function');

      if (canTryAtomicRpc) {
        try {
          saved = await (deps.updateTxAtomicFn ?? updateTransactionAtomicRpc)(
            supabase,
            userId,
            updated,
          );
          usedAtomicRpc = true;
        } catch (err) {
          if (
            !(err instanceof SupabasePersistenceError && err.kind === 'migration_required')
          ) {
            const msg = `Failed to update transaction: ${errMsg(err, 'Network error')}`;
            coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
            throw new Error(msg);
          }
        }
      }

      if (!usedAtomicRpc) {
        let txUpdated = false;
        try {
          saved = await (deps.updateTxFn ?? updateTransactionRow)(
            supabase,
            userId,
            updated,
          );
          txUpdated = true;
          const linked = await persistLinkedUpdatesWithRollback(
            supabase,
            userId,
            deps,
            latest.accounts,
            nextAccounts,
            latest.savingsGoals,
            nextGoals,
          );
          persistedAccounts = linked.accounts;
          persistedGoals = linked.goals;
        } catch (err) {
          if (txUpdated) {
            await (deps.updateTxFn ?? updateTransactionRow)(supabase, userId, target).catch(
              () => {},
            );
          }
          const msg = `Failed to update transaction: ${errMsg(err, 'Network error')}`;
          coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
          throw new Error(msg);
        }
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        transactions: sortTransactionsDesc(replaceById(latest.transactions, saved)),
        accounts: persistedAccounts,
        savingsGoals: persistedGoals,
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        transactions: sortTransactionsDesc(replaceById(prev.transactions, saved)),
        accounts: persistedAccounts.reduce((acc, a) => replaceById(acc, a), prev.accounts),
        savingsGoals: persistedGoals.reduce(
          (acc, g) => replaceById(acc, g),
          prev.savingsGoals,
        ),
      }),
    });
  });
}

export async function executeDeleteTransaction(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  await coordinator.enqueueKeyed(`ledger:${epoch}:${userId}`, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    const target = latest.transactions.find((t) => t.id === id);
    const now = new Date().toISOString();

    const nextAccounts = target
      ? applyTransactionEffectsToAccounts(latest.accounts, target, -1, now)
      : latest.accounts;
    const nextGoals = target
      ? applyTransactionEffectsToGoals(latest.savingsGoals, target, -1, now)
      : latest.savingsGoals;

    const supabase = getAuthenticatedClient(coordinator, deps);
    let persistedAccounts = nextAccounts;
    let persistedGoals = nextGoals;

    const hasLinkedTarget = Boolean(
      target?.accountId || target?.destinationAccountId || target?.savingsGoalId,
    );

    if (supabase) {
      let usedAtomicRpc = false;
      const canTryAtomicRpc =
        Boolean(deps.deleteTxAtomicFn) ||
        (hasLinkedTarget && typeof supabase.rpc === 'function');

      if (canTryAtomicRpc) {
        try {
          const del = await (deps.deleteTxAtomicFn ?? deleteTransactionAtomicRpc)(
            supabase,
            userId,
            id,
          );
          assertDeleted('Transaction', del);
          usedAtomicRpc = true;
        } catch (err) {
          if (
            !(err instanceof SupabasePersistenceError && err.kind === 'migration_required')
          ) {
            const msg = `Failed to delete transaction: ${errMsg(err, 'Network error')}`;
            coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
            throw new Error(msg);
          }
        }
      }

      if (!usedAtomicRpc) {
        let deletedRemote = false;
        try {
          const del = await (deps.deleteTxFn ?? deleteTransactionRow)(supabase, userId, id);
          assertDeleted('Transaction', del);
          deletedRemote = true;
          const linked = await persistLinkedUpdatesWithRollback(
            supabase,
            userId,
            deps,
            latest.accounts,
            nextAccounts,
            latest.savingsGoals,
            nextGoals,
          );
          persistedAccounts = linked.accounts;
          persistedGoals = linked.goals;
        } catch (err) {
          if (deletedRemote && target) {
            await (deps.insertTxFn ?? insertTransactionRow)(supabase, target).catch(() => {});
          }
          const msg = `Failed to delete transaction: ${errMsg(err, 'Network error')}`;
          coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
          throw new Error(msg);
        }
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        transactions: latest.transactions.filter((t) => t.id !== id),
        accounts: persistedAccounts,
        savingsGoals: persistedGoals,
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.id !== id),
        accounts: persistedAccounts.reduce((acc, a) => replaceById(acc, a), prev.accounts),
        savingsGoals: persistedGoals.reduce(
          (acc, g) => replaceById(acc, g),
          prev.savingsGoals,
        ),
      }),
    });
  });
}

export async function executeUpsertBudget(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  input: {
    id?: string;
    category: string;
    monthlyLimit: number;
    alertThresholdPct?: number;
  },
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const catKey = input.category.toLowerCase();

  await coordinator.enqueueKeyed(`budget:${epoch}:${catKey}`, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    const now = new Date().toISOString();
    const existing = latest.budgets.find(
      (b) =>
        (input.id && b.id === input.id) ||
        b.category.toLowerCase() === catKey,
    );

    const candidate: Budget = existing
      ? {
          ...existing,
          category: input.category,
          monthlyLimit: input.monthlyLimit,
          alertThresholdPct: input.alertThresholdPct ?? existing.alertThresholdPct,
          updatedAt: now,
        }
      : {
          id: generateUuid(),
          userId,
          category: input.category,
          monthlyLimit: input.monthlyLimit,
          currency: latest.profile.currency,
          alertThresholdPct: input.alertThresholdPct ?? 80,
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        };

    const supabase = getAuthenticatedClient(coordinator, deps);
    let saved = candidate;
    if (supabase) {
      try {
        saved = await (deps.upsertBudgetFn ?? upsertBudgetRow)(supabase, candidate);
      } catch (err) {
        const msg = `Failed to save budget: ${errMsg(err, 'Network error')}`;
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
        throw new Error(msg);
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        budgets: replaceById(latest.budgets, saved),
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        budgets: replaceById(prev.budgets, saved),
      }),
    });
  });
}

export async function executeDeleteBudget(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const supabase = getAuthenticatedClient(coordinator, deps);
  if (supabase) {
    try {
      const del = await (deps.deleteBudgetFn ?? deleteBudgetRow)(supabase, userId, id);
      assertDeleted('Budget', del);
    } catch (err) {
      const msg = `Failed to delete budget: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      budgets: latest.budgets.filter((b) => b.id !== id),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      budgets: prev.budgets.filter((b) => b.id !== id),
    }),
  });
}

export async function executeAddBankAccount(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  input: Omit<BankAccount, 'id' | 'userId' | 'lastReconciledAt'>,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const now = new Date().toISOString();

  const item: BankAccount = {
    ...input,
    id: generateUuid(),
    userId,
    lastReconciledAt: now,
  };

  const supabase = getAuthenticatedClient(coordinator, deps);
  let saved = item;
  if (supabase) {
    try {
      saved = await (deps.insertAccountFn ?? insertBankAccountRow)(supabase, item);
    } catch (err) {
      const msg = `Failed to add account: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      accounts: mergeByIdAppend(latest.accounts, saved),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      accounts: mergeByIdAppend(prev.accounts, saved),
    }),
  });
}

export async function executeDeleteBankAccount(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const supabase = getAuthenticatedClient(coordinator, deps);
  if (supabase) {
    try {
      const del = await (deps.deleteAccountFn ?? deleteBankAccountRow)(
        supabase,
        userId,
        id,
      );
      assertDeleted('Bank account', del);
    } catch (err) {
      const msg = `Failed to delete account: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      accounts: latest.accounts.filter((a) => a.id !== id),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      accounts: prev.accounts.filter((a) => a.id !== id),
    }),
  });
}

export async function executeAddSavingsGoal(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  input: {
    title: string;
    targetAmount: number;
    currentAmount: number;
    targetDate: string;
  },
): Promise<{ achievedMilestone: boolean }> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return { achievedMilestone: false };
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const now = new Date().toISOString();
  const achieved = input.currentAmount >= input.targetAmount && input.targetAmount > 0;

  const goal: SavingsGoal = {
    id: generateUuid(),
    userId,
    title: input.title.trim(),
    targetAmount: input.targetAmount,
    currentAmount: input.currentAmount,
    targetDate: input.targetDate,
    currency: start.workspace.profile.currency,
    provenance: 'user_entered',
    createdAt: now,
    updatedAt: now,
  };

  const supabase = getAuthenticatedClient(coordinator, deps);
  let saved = goal;
  if (supabase) {
    try {
      saved = await (deps.insertGoalFn ?? insertSavingsGoalRow)(supabase, goal);
    } catch (err) {
      const msg = `Failed to create savings goal: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) {
      return { achievedMilestone: false };
    }
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      savingsGoals: mergeByIdAppend(latest.savingsGoals, saved),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) {
    return { achievedMilestone: false };
  }
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      savingsGoals: mergeByIdAppend(prev.savingsGoals, saved),
    }),
    nextGlobalNemoState: achieved ? 'celebrating' : undefined,
  });
  return { achievedMilestone: achieved };
}

export async function executeContributeToGoal(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  goalId: string,
  amount: number,
): Promise<{ achievedMilestone: boolean }> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session || amount <= 0) {
    return { achievedMilestone: false };
  }
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  return coordinator.enqueueKeyed(`goal:${epoch}:${goalId}`, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) {
      return { achievedMilestone: false };
    }
    const target = latest.savingsGoals.find((g) => g.id === goalId);
    if (!target) return { achievedMilestone: false };

    const goalCurrency = target.currency ?? latest.profile.currency;
    const targetMinor = toMinorUnits(target.targetAmount, goalCurrency);
    const currentMinor = toMinorUnits(target.currentAmount, goalCurrency);
    const contribMinor = toMinorUnits(amount, goalCurrency);
    const nextMinor = addMinor(currentMinor, contribMinor);
    const prevPct = targetMinor > 0 ? currentMinor / targetMinor : 0;
    const nextAmt = fromMinorUnits(nextMinor, goalCurrency);
    const nextPct = targetMinor > 0 ? nextMinor / targetMinor : 0;
    const achieved =
      (prevPct < 1 && nextPct >= 1) || (prevPct < 0.5 && nextPct >= 0.5);

    const updatedGoal: SavingsGoal = {
      ...target,
      currentAmount: nextAmt,
      updatedAt: new Date().toISOString(),
    };

    const supabase = getAuthenticatedClient(coordinator, deps);
    let saved = updatedGoal;
    if (supabase) {
      try {
        saved = await (deps.updateGoalFn ?? updateSavingsGoalRow)(
          supabase,
          userId,
          updatedGoal,
        );
      } catch (err) {
        const msg = `Failed to update savings goal: ${errMsg(err, 'Network error')}`;
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
        throw new Error(msg);
      }
    } else {
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
        ...latest,
        savingsGoals: replaceById(latest.savingsGoals, saved),
      });
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) {
      return { achievedMilestone: false };
    }
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        savingsGoals: replaceById(prev.savingsGoals, saved),
      }),
      nextGlobalNemoState: achieved ? 'celebrating' : undefined,
    });
    return { achievedMilestone: achieved };
  });
}

export async function executeDeleteSavingsGoal(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  id: string,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  const supabase = getAuthenticatedClient(coordinator, deps);
  if (supabase) {
    try {
      const del = await (deps.deleteGoalFn ?? deleteSavingsGoalRow)(
        supabase,
        userId,
        id,
      );
      assertDeleted('Savings goal', del);
    } catch (err) {
      const msg = `Failed to delete savings goal: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      savingsGoals: latest.savingsGoals.filter((g) => g.id !== id),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      savingsGoals: prev.savingsGoals.filter((g) => g.id !== id),
    }),
  });
}

export async function executeConfirmStatementImport(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  jobId: string,
): Promise<number> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return 0;
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const job = start.workspace.statementJobs.find((j) => j.id === jobId);
  if (!job) return 0;

  const confirmedTxs = confirmStatementCandidates({
    userId,
    job,
    currency: start.workspace.profile.currency,
  });

  const now = new Date().toISOString();
  const supabase = getAuthenticatedClient(coordinator, deps);
  let savedTxs = confirmedTxs;

  if (supabase) {
    try {
      savedTxs = await (deps.insertTxBatchFn ?? insertTransactionsBatch)(
        supabase,
        confirmedTxs,
      );
    } catch (err) {
      const msg = `Failed to persist confirmed statement transactions: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return 0;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)({
      ...latest,
      transactions: sortTransactionsDesc([...savedTxs, ...latest.transactions]),
      statementJobs: latest.statementJobs.map((j) =>
        j.id === jobId
          ? { ...j, stage: 'completed' as const, progressPct: 100, updatedAt: now }
          : j,
      ),
    });
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return 0;
  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: (prev) => ({
      ...prev,
      transactions: sortTransactionsDesc([...savedTxs, ...prev.transactions]),
      statementJobs: prev.statementJobs.map((j) =>
        j.id === jobId
          ? { ...j, stage: 'completed' as const, progressPct: 100, updatedAt: now }
          : j,
      ),
    }),
    nextGlobalNemoState: savedTxs.length > 0 ? 'happy' : undefined,
  });
  return savedTxs.length;
}

export async function executeConfirmProposal(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  messageId: string,
  proposal: PendingMutationProposal,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session || proposal.status !== 'pending_confirmation') {
    return;
  }
  const epoch = start.authEpoch;
  const userId = start.session.userId;
  const now = new Date().toISOString();
  const supabase = getAuthenticatedClient(coordinator, deps);

  let savedTx: Transaction | null = null;
  let savedBudget: Budget | null = null;
  let savedGoal: SavingsGoal | null = null;
  let alreadyConfirmed = false;

  if (supabase) {
    try {
      const rpcResult = await (deps.confirmProposalAtomicFn ?? confirmProposalAtomicRpc)(
        supabase,
        {
          messageId,
          proposalId: proposal.id,
          expectedVersion: proposal.version ?? 1,
        },
      );
      savedTx = rpcResult.transaction ?? null;
      savedBudget = rpcResult.budget ?? null;
      savedGoal = rpcResult.savingsGoal ?? null;
      alreadyConfirmed = rpcResult.outcome === 'already_confirmed';
    } catch (err) {
      const msg = `Failed to apply confirmed action: ${errMsg(err, 'Network error')}`;
      coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
      throw new Error(msg);
    }
  } else {
    // Local/offline workspace mode only (never pretends to commit to Supabase)
    if (proposal.type === 'create_expense' || proposal.type === 'create_income') {
      const kind: TransactionKind = proposal.type === 'create_income' ? 'income' : 'expense';
      const amount = Number(proposal.payload.amount ?? 0);
      const category = String(proposal.payload.category ?? 'Other');
      const description = String(proposal.payload.description ?? category);
      const occurredAt = String(proposal.payload.occurredAt ?? now.slice(0, 10));

      if (amount > 0) {
        savedTx = {
          id: generateUuid(),
          userId,
          kind,
          transactionNature: 'standard',
          amount,
          currency: start.workspace.profile.currency,
          category,
          description,
          occurredAt,
          provenance: 'user_entered',
          fingerprint: buildTransactionFingerprint(occurredAt, amount, kind, description),
          createdAt: now,
          updatedAt: now,
        };
      }
    } else if (proposal.type === 'create_budget') {
      const category = String(proposal.payload.category ?? '').trim();
      const monthlyLimit = Number(proposal.payload.monthlyLimit ?? proposal.payload.amount ?? 0);
      if (category && monthlyLimit > 0) {
        savedBudget = {
          id: generateUuid(),
          userId,
          category,
          monthlyLimit,
          currency: start.workspace.profile.currency,
          alertThresholdPct: Number(proposal.payload.alertThresholdPct ?? 80),
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        };
      }
    } else if (proposal.type === 'create_savings_goal') {
      const title = String(proposal.payload.title ?? '').trim();
      const targetAmount = Number(proposal.payload.targetAmount ?? proposal.payload.amount ?? 0);
      const targetDate = String(
        proposal.payload.targetDate ??
          new Date(Date.now() + 180 * 86_400_000).toISOString().slice(0, 10),
      );
      if (title && targetAmount > 0) {
        savedGoal = {
          id: generateUuid(),
          userId,
          title,
          targetAmount,
          currentAmount: Math.max(0, Number(proposal.payload.currentAmount ?? 0)),
          targetDate,
          currency: start.workspace.profile.currency,
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        };
      }
    } else if (proposal.type === 'contribute_savings_goal') {
      const goalId = String(proposal.payload.goalId ?? '');
      const amount = Number(proposal.payload.amount ?? 0);
      const target = coordinator
        .getState()
        .workspace?.savingsGoals.find((g) => g.id === goalId);
      if (target && amount > 0) {
        const goalCurrency = target.currency ?? start.workspace.profile.currency;
        const nextAmt = fromMinorUnits(
          addMinor(
            toMinorUnits(target.currentAmount, goalCurrency),
            toMinorUnits(amount, goalCurrency),
          ),
          goalCurrency,
        );
        savedGoal = {
          ...target,
          currentAmount: nextAmt,
          updatedAt: now,
        };
      }
    }
  }

  if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;

  const confirmMsgId = generateUuid();
  const confirmMessage: ChatMessage = {
    id: confirmMsgId,
    userId,
    role: 'nemo',
    content: `Confirmed and saved: ${proposal.summary}. Your dashboard and budgets are updated.`,
    nemoState: 'happy',
    createdAt: now,
  };

  const applyUpdate = (prev: UserWorkspaceData): UserWorkspaceData => {
    const nextTransactions =
      savedTx && !prev.transactions.some((t) => t.id === savedTx!.id)
        ? sortTransactionsDesc(mergeByIdAppend(prev.transactions, savedTx))
        : prev.transactions;

    let nextBudgets = prev.budgets;
    if (savedBudget) {
      const idx = prev.budgets.findIndex(
        (b) => b.id === savedBudget!.id || b.category === savedBudget!.category,
      );
      nextBudgets =
        idx >= 0
          ? prev.budgets.map((b, i) => (i === idx ? savedBudget! : b))
          : [...prev.budgets, savedBudget];
    }

    let nextGoals = prev.savingsGoals;
    if (savedGoal) {
      const exists = prev.savingsGoals.some((g) => g.id === savedGoal!.id);
      nextGoals = exists
        ? replaceById(prev.savingsGoals, savedGoal)
        : [savedGoal, ...prev.savingsGoals];
    }

    const updatedMessages = prev.chatMessages.map((m) =>
      m.id === messageId && m.proposal
        ? { ...m, proposal: { ...m.proposal, status: 'confirmed' as const } }
        : m,
    );

    return {
      ...prev,
      transactions: nextTransactions,
      budgets: nextBudgets,
      savingsGoals: nextGoals,
      chatMessages: alreadyConfirmed
        ? updatedMessages
        : [...updatedMessages, confirmMessage],
    };
  };

  if (!supabase) {
    const latest = coordinator.getState().workspace;
    if (!latest) return;
    await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)(applyUpdate(latest));
    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  } else if (!alreadyConfirmed) {
    try {
      await (deps.insertAiMessageFn ?? insertAiMessageRow)(supabase, confirmMessage);
    } catch {
      // Primary proposal + financial + audit RPC already committed atomically
    }
    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
  }

  coordinator.dispatch({
    type: 'MUTATE_WORKSPACE',
    epoch,
    userId,
    updater: applyUpdate,
    nextGlobalNemoState: 'happy',
  });
}

export async function executeFinishOnboarding(
  coordinator: WorkspaceCoordinator,
  deps: WorkspaceDeps,
  allowIncomplete = false,
): Promise<void> {
  const start = coordinator.getState();
  if (!start.workspace || !start.session) return;
  const epoch = start.authEpoch;
  const userId = start.session.userId;

  await coordinator.enqueueKeyed(`profile:${epoch}:${userId}`, async () => {
    const latest = coordinator.getState().workspace;
    if (!latest || !coordinator.isEpochAndUserCurrent(epoch, userId)) return;

    const now = new Date().toISOString();
    const draft = latest.onboarding.draft;
    const currency = latest.profile.currency;

    let newIncome: IncomeSource | null = null;
    const parsedIncome = Number(draft.monthlyIncomeEstimate);
    if (
      Number.isFinite(parsedIncome) &&
      parsedIncome > 0 &&
      latest.incomeSources.length === 0
    ) {
      newIncome = {
        id: generateUuid(),
        userId,
        name: draft.employmentType ? `${draft.employmentType} Income` : 'Primary Income',
        amount: parsedIncome,
        currency,
        frequency: draft.incomeFrequency,
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      };
    }

    const newBudgets: Budget[] = [];
    const rentAmt = Number(draft.fixedRentOrHousing);
    if (Number.isFinite(rentAmt) && rentAmt > 0) {
      const rentCat = COUNTRIES[latest.profile.country].expenseCategories[0];
      if (!latest.budgets.some((b) => b.category === rentCat)) {
        newBudgets.push({
          id: generateUuid(),
          userId,
          category: rentCat,
          monthlyLimit: rentAmt,
          currency,
          alertThresholdPct: 80,
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    const utilAmt = Number(draft.fixedUtilitiesAndBills);
    if (Number.isFinite(utilAmt) && utilAmt > 0) {
      const utilCat =
        COUNTRIES[latest.profile.country].expenseCategories.find((c) =>
          /utilit/i.test(c),
        ) ?? 'Utilities';
      if (!latest.budgets.some((b) => b.category === utilCat)) {
        newBudgets.push({
          id: generateUuid(),
          userId,
          category: utilCat,
          monthlyLimit: utilAmt,
          currency,
          alertThresholdPct: 80,
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        });
      }
    }

    let newAccount: BankAccount | null = null;
    const existingSav = Number(draft.existingSavingsBalance);
    if (
      Number.isFinite(existingSav) &&
      existingSav > 0 &&
      latest.accounts.length === 0
    ) {
      newAccount = {
        id: generateUuid(),
        userId,
        name: 'Primary Savings / Checking',
        institution: 'Self-reported',
        accountType: 'savings',
        currency,
        actualBalance: existingSav,
        provenance: 'user_entered',
        lastReconciledAt: now,
      };
    }

    let newGoal: SavingsGoal | null = null;
    const goalTarget = Number(draft.primaryGoalTarget);
    if (
      draft.primaryGoalTitle.trim() &&
      Number.isFinite(goalTarget) &&
      goalTarget > 0 &&
      latest.savingsGoals.length === 0
    ) {
      const oneYearAhead = new Date();
      oneYearAhead.setFullYear(oneYearAhead.getFullYear() + 1);
      newGoal = {
        id: generateUuid(),
        userId,
        title: draft.primaryGoalTitle.trim(),
        targetAmount: goalTarget,
        currentAmount:
          Number.isFinite(existingSav) && existingSav > 0
            ? Math.min(existingSav, goalTarget)
            : 0,
        targetDate: oneYearAhead.toISOString().slice(0, 10),
        currency,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      };
    }

    const debtTotal = Number(draft.existingDebtTotal);
    const debtMonthly = Number(draft.monthlyDebtPayment);

    const nextProfile: UserProfile = {
      ...latest.profile,
      preferredName: draft.preferredName || latest.profile.preferredName,
      employmentType: draft.employmentType,
      financialLiteracyLevel: draft.literacyLevel,
      primaryChallenges: draft.challenges,
      existingDebtTotal: Number.isFinite(debtTotal) && debtTotal > 0 ? debtTotal : 0,
      monthlyDebtPayment: Number.isFinite(debtMonthly) && debtMonthly > 0 ? debtMonthly : 0,
      monthlySavingsTarget:
        latest.profile.monthlySavingsTarget > 0
          ? latest.profile.monthlySavingsTarget
          : Number.isFinite(goalTarget) && goalTarget > 0
            ? fromMinorUnits(
                multiplyMinorRatio(toMinorUnits(goalTarget, currency), 1, 12),
                currency,
              )
            : 0,
      updatedAt: now,
    };
    const nextOnboarding: OnboardingState = {
      ...latest.onboarding,
      isCompleted: true,
      allowDashboardWithIncomplete: allowIncomplete,
      lastSavedAt: now,
    };

    const supabase = getAuthenticatedClient(coordinator, deps);
    let savedIncome = newIncome;
    let savedBudgets = newBudgets;
    let savedAccount = newAccount;
    let savedGoal = newGoal;

    if (supabase) {
      try {
        await (deps.upsertProfileFn ?? upsertUserProfileRow)(
          supabase,
          nextProfile,
          nextOnboarding,
        );
        savedIncome = newIncome
          ? await (deps.insertIncomeFn ?? insertIncomeSourceRow)(supabase, newIncome)
          : null;
        savedBudgets = await Promise.all(
          newBudgets.map((b) => (deps.upsertBudgetFn ?? upsertBudgetRow)(supabase, b)),
        );
        savedAccount = newAccount
          ? await (deps.insertAccountFn ?? insertBankAccountRow)(supabase, newAccount)
          : null;
        savedGoal = newGoal
          ? await (deps.insertGoalFn ?? insertSavingsGoalRow)(supabase, newGoal)
          : null;
      } catch (err) {
        const msg = `Failed to save onboarding data to Supabase: ${errMsg(err, 'Network error')}`;
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
        throw new Error(msg);
      }
    } else {
      const next: UserWorkspaceData = {
        ...latest,
        profile: nextProfile,
        onboarding: nextOnboarding,
        accounts: savedAccount
          ? mergeByIdAppend(latest.accounts, savedAccount)
          : latest.accounts,
        incomeSources: savedIncome
          ? mergeByIdAppend(latest.incomeSources, savedIncome)
          : latest.incomeSources,
        budgets: savedBudgets.reduce((acc, b) => replaceById(acc, b), latest.budgets),
        savingsGoals: savedGoal
          ? mergeByIdAppend(latest.savingsGoals, savedGoal)
          : latest.savingsGoals,
      };
      await (deps.saveLocalWorkspace ?? defaultSaveLocalWorkspace)(next);
    }

    if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: (prev) => ({
        ...prev,
        profile: nextProfile,
        onboarding: nextOnboarding,
        accounts: savedAccount
          ? mergeByIdAppend(prev.accounts, savedAccount)
          : prev.accounts,
        incomeSources: savedIncome
          ? mergeByIdAppend(prev.incomeSources, savedIncome)
          : prev.incomeSources,
        budgets: savedBudgets.reduce((acc, b) => replaceById(acc, b), prev.budgets),
        savingsGoals: savedGoal
          ? mergeByIdAppend(prev.savingsGoals, savedGoal)
          : prev.savingsGoals,
      }),
      nextGlobalNemoState: allowIncomplete ? 'idle' : 'celebrating',
    });
  });
}

export function buildDraftPatchUpdate(
  prev: UserWorkspaceData,
  patch: Partial<OnboardingState['draft']>,
  step?: OnboardingStepKey,
): { profile: UserProfile; onboarding: OnboardingState } {
  const now = new Date().toISOString();
  const nextCountry = (patch.country ?? prev.onboarding.draft.country) as CountryCode;
  const countryCfg = COUNTRIES[nextCountry] ?? COUNTRIES.IN;
  const nextCurrency =
    patch.currency ??
    (patch.country ? countryCfg.defaultCurrency : prev.onboarding.draft.currency);

  return {
    profile: {
      ...prev.profile,
      preferredName: patch.preferredName ?? prev.profile.preferredName,
      country: nextCountry,
      currency: nextCurrency,
      locale: patch.country ? countryCfg.defaultLocale : prev.profile.locale,
      employmentType: patch.employmentType ?? prev.profile.employmentType,
      financialLiteracyLevel:
        patch.literacyLevel ?? prev.profile.financialLiteracyLevel,
      primaryChallenges: patch.challenges ?? prev.profile.primaryChallenges,
      updatedAt: now,
    },
    onboarding: {
      ...prev.onboarding,
      currentStep: step ?? prev.onboarding.currentStep,
      lastSavedAt: now,
      draft: {
        ...prev.onboarding.draft,
        ...patch,
        country: nextCountry,
        currency: nextCurrency,
      },
    },
  };
}

export function buildConsentPatchUpdate(
  prev: UserWorkspaceData,
  consentPatch: Partial<ConsentRecord>,
): { profile: UserProfile; onboarding: OnboardingState } {
  const now = new Date().toISOString();
  return {
    profile: {
      ...prev.profile,
      consent: {
        ...prev.profile.consent,
        ...consentPatch,
        consentedAt: now,
      },
      updatedAt: now,
    },
    onboarding: prev.onboarding,
  };
}
