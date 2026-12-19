import AsyncStorage from '@react-native-async-storage/async-storage';
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { orchestrateNemoReply } from '../services/ai/nemoOrchestrator';
import { AgentTurnResponse, ScenarioContextPayload } from '../services/ai/agentContracts';
import {
  AgentTurnError,
  getProposalOutcome,
  isAgentBackendConfigured,
  postAgentTurn,
} from '../services/ai/agentClient';
import {
  computeAvailableToSpend,
  computeBudgetStatuses,
  generatePersonalizedInsights,
} from '../services/finance/financeEngine';
import {
  COUNTRIES,
  getCurrentFinancialPeriod,
} from '../services/globalisation/locale';
import { runStatementProcessingPipeline } from '../services/statements/statementPipeline';
import {
  getEdgeFunctionUrl,
  getSupabaseClient,
  isSupabaseConfigured,
} from '../services/supabase/client';
import {
  deleteUserAiMessages,
  insertAiMessageRow,
  markOnboardingCompletedRow,
  updateAiMessageProposalRow,
} from '../services/supabase/repositories';
import {
  continuityScopeForSession,
  loadNemoMessageDrafts,
  loadTransactionDrafts,
  saveNemoMessageDraft as persistNemoMessageDraft,
  saveTransactionDraft as persistTransactionDraft,
  updateNemoMessageDraftStatus,
  updateTransactionDraftStatus,
} from '../services/continuity/continuitySnapshotStorage';
import {
  transitionContinuityDraft,
  type NemoMessageDraft,
  type TransactionDraft,
} from '../services/continuity/continuityContracts';
import {
  ActiveScenarioState,
  createCareerBreakScenario,
  ScenarioAssumptionPatch,
  updateActiveScenarioAssumptions,
} from '../services/finance/activeScenario';
import { computeActualVerifiedBalance } from '../services/finance/financeEngine';
import { generateUuid } from '../utils/uuid';
import {
  AvailableToSpendBreakdown,
  BankAccount,
  BudgetStatusItem,
  ChatMessage,
  ConsentRecord,
  FinancialInsight,
  IncomeFrequency,
  IncomeSource,
  NemoState,
  OnboardingState,
  OnboardingStepKey,
  PendingMutationProposal,
  PrimaryTab,
  StatementCandidate,
  StatementJob,
  Transaction,
  TransactionKind,
  TransactionNature,
  UserProfile,
} from '../types/domain';
import {
  WorkspaceDeps,
  buildConsentPatchUpdate,
  buildDraftPatchUpdate,
  defaultSaveLocalWorkspace,
  executeAddBankAccount,
  executeAddIncomeSource,
  executeAddSavingsGoal,
  executeAddTransaction,
  executeConfirmProposal,
  executeConfirmStatementImport,
  executeContributeToGoal,
  executeDeleteBankAccount,
  executeDeleteBudget,
  executeDeleteIncomeSource,
  executeDeleteSavingsGoal,
  executeDeleteTransaction,
  executeFinishOnboarding,
  executeUpdateIncomeSource,
  executeUpdateTransaction,
  executeUpsertBudget,
  localDataStorageKey,
  mutateProfileAndOnboarding,
  runEpochGuardedHydration,
} from './workspaceActions';
import {
  AuthSession,
  INITIAL_STORE_STATE,
  UserWorkspaceData,
  WorkspaceCoordinator,
  WorkspaceStoreState,
  createInitialWorkspace,
} from './workspaceController';

export type { AuthSession, UserWorkspaceData } from './workspaceController';

const SESSION_KEY = 'nemo:active_session:v1';

interface NemoContextValue {
  isHydrating: boolean;
  session: AuthSession | null;
  workspace: UserWorkspaceData | null;
  isSupabaseMode: boolean;
  syncError: string | null;
  workspaceSnapshotStatus: 'unavailable' | 'synchronized' | 'cached_offline';
  lastSuccessfulSyncAt: string | null;
  transactionDrafts: TransactionDraft[];
  nemoMessageDrafts: NemoMessageDraft[];
  saveTransactionDraft: (input: Omit<TransactionDraft, 'draftId' | 'accountScope' | 'createdAt' | 'updatedAt' | 'status'> & { draftId?: string }) => Promise<TransactionDraft>;
  restoreTransactionDraft: (draftId: string) => Promise<TransactionDraft | null>;
  submitTransactionDraft: (draftId: string) => Promise<TransactionDraft | null>;
  discardTransactionDraft: (draftId: string) => Promise<TransactionDraft | null>;
  saveNemoMessageDraft: (input: { draftId?: string; clientMessageId: string; content: string }) => Promise<NemoMessageDraft>;
  restoreNemoMessageDraft: (draftId: string) => Promise<NemoMessageDraft | null>;
  submitNemoMessageDraft: (draftId: string) => Promise<NemoMessageDraft | null>;
  discardNemoMessageDraft: (draftId: string) => Promise<NemoMessageDraft | null>;
  clearSyncError: () => void;
  retrySupabaseSync: () => Promise<void>;
  activeTab: PrimaryTab;
  setActiveTab: (tab: PrimaryTab) => void;
  pendingActivityFilter: import('../services/finance/activityHelpers').ActivityFilterKey | null;
  openActivityWithFilter: (filter: import('../services/finance/activityHelpers').ActivityFilterKey) => void;
  clearPendingActivityFilter: () => void;
  pendingNemoPrompt: string | null;
  openNemoWithPrompt: (prompt: string) => void;
  clearPendingNemoPrompt: () => void;
  activeScenario: ActiveScenarioState | null;
  openCareerBreakSimulation: (originatingTab?: PrimaryTab) => void;
  closeSimulationWorkspace: () => void;
  updateScenarioAssumptions: (
    expectedVersion: number,
    patch: ScenarioAssumptionPatch,
  ) => { ok: true; next: ActiveScenarioState } | { ok: false; reason: 'missing' | 'stale_version' | 'invalid_assumption' };
  globalNemoState: NemoState;
  setGlobalNemoState: (state: NemoState) => void;
  // Derived deterministic metrics
  availableToSpend: AvailableToSpendBreakdown | null;
  budgetStatuses: BudgetStatusItem[];
  insights: FinancialInsight[];
  currentPeriodLabel: string;
  // Auth
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (email: string, password: string, name: string) => Promise<{ ok: boolean; error?: string }>;
  enterLocalWorkspace: (name: string, email: string) => Promise<void>;
  signOut: () => Promise<void>;
  // Onboarding & Profile
  updateOnboardingDraft: (
    patch: Partial<OnboardingState['draft']>,
    step?: OnboardingStepKey,
  ) => Promise<void>;
  markOnboardingStep: (
    step: OnboardingStepKey,
    status: 'completed' | 'skipped',
    nextStep: OnboardingStepKey,
  ) => Promise<void>;
  goToOnboardingStep: (step: OnboardingStepKey) => Promise<void>;
  finishOnboarding: (allowIncomplete?: boolean) => Promise<void>;
  completeRemoteOnboarding: () => Promise<void>;
  reopenOnboarding: () => Promise<void>;
  updateProfile: (patch: Partial<UserProfile>) => Promise<void>;
  updateConsent: (consentPatch: Partial<ConsentRecord>) => Promise<void>;
  // Financial Entities
  addBankAccount: (input: Omit<BankAccount, 'id' | 'userId' | 'lastReconciledAt'>) => Promise<void>;
  deleteBankAccount: (id: string) => Promise<void>;
  addIncomeSource: (input: {
    name: string;
    amount: number;
    frequency: IncomeFrequency;
    category: string;
  }) => Promise<void>;
  updateIncomeSource: (id: string, patch: Partial<IncomeSource>) => Promise<void>;
  deleteIncomeSource: (id: string) => Promise<void>;
  addTransaction: (input: {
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
  }) => Promise<void>;
  updateTransaction: (id: string, patch: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  upsertBudget: (input: {
    id?: string;
    category: string;
    monthlyLimit: number;
    alertThresholdPct?: number;
  }) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;
  addSavingsGoal: (input: {
    title: string;
    targetAmount: number;
    currentAmount: number;
    targetDate: string;
  }) => Promise<{ achievedMilestone: boolean }>;
  contributeToGoal: (goalId: string, amount: number) => Promise<{ achievedMilestone: boolean }>;
  deleteSavingsGoal: (id: string) => Promise<void>;
  // Bank Statement PDF Pipeline
  processStatementFile: (
    fileName: string,
    bytes: Uint8Array,
    onProgress?: (pct: number, msg: string) => void,
  ) => Promise<StatementJob>;
  updateStatementCandidate: (
    jobId: string,
    candidateId: string,
    patch: Partial<StatementCandidate>,
  ) => Promise<void>;
  confirmStatementImport: (jobId: string) => Promise<number>;
  // AI Companion
  sendNemoPrompt: (
    prompt: string,
    options?: { clientMessageId?: string; scenarioContext?: ScenarioContextPayload },
  ) => Promise<AgentTurnResponse | void>;
  confirmProposal: (messageId: string, proposal: PendingMutationProposal) => Promise<{ outcome: 'confirmed' | 'already_confirmed'; refreshPending: boolean }>;
  cancelProposal: (messageId: string) => Promise<void>;
  clearChatHistory: () => Promise<void>;
}

const NemoStoreContext = createContext<NemoContextValue | null>(null);

const DEFAULT_DEPS: WorkspaceDeps = {
  getSupabase: getSupabaseClient,
  saveLocalWorkspace: defaultSaveLocalWorkspace,
};

export function NemoStoreProvider({ children }: { children: React.ReactNode }) {
  const coordinatorRef = useRef<WorkspaceCoordinator | null>(null);
  if (!coordinatorRef.current) {
    coordinatorRef.current = new WorkspaceCoordinator(INITIAL_STORE_STATE);
  }
  const coordinator = coordinatorRef.current;

  const [storeState, setStoreState] = useState<WorkspaceStoreState>(() =>
    coordinator.getState(),
  );

  useEffect(() => {
    return coordinator.subscribe(setStoreState);
  }, [coordinator]);

  const {
    isHydrating,
    authEpoch,
    session,
    workspace,
    syncError,
    workspaceSnapshotStatus = 'unavailable',
    lastSuccessfulSyncAt = null,
    activeTab,
    globalNemoState,
  } = storeState;
  const [transactionDrafts, setTransactionDrafts] = useState<TransactionDraft[]>([]);
  const [nemoMessageDrafts, setNemoMessageDrafts] = useState<NemoMessageDraft[]>([]);

  useEffect(() => {
    let active = true;
    if (!session) {
      setTransactionDrafts([]);
      setNemoMessageDrafts([]);
      return () => { active = false; };
    }
    const targetEpoch = authEpoch;
    const scope = continuityScopeForSession(session);
    void Promise.all([loadTransactionDrafts(scope), loadNemoMessageDrafts(scope)]).then(([transactions, messages]) => {
      if (active && coordinator.isEpochAndUserCurrent(targetEpoch, session.userId)) {
        setTransactionDrafts(transactions);
        setNemoMessageDrafts(messages);
      }
    });
    return () => { active = false; };
  }, [authEpoch, coordinator, session?.mode, session?.userId]);

  const saveTransactionDraft = useCallback(async (input: Omit<TransactionDraft, 'draftId' | 'accountScope' | 'createdAt' | 'updatedAt' | 'status'> & { draftId?: string }) => {
    const current = coordinator.getState();
    if (!current.session) throw new Error('Workspace is not authenticated.');
    const scope = continuityScopeForSession(current.session);
    const existing = input.draftId ? transactionDrafts.find((draft) => draft.draftId === input.draftId) : undefined;
    const now = new Date().toISOString();
    const draft: TransactionDraft = {
      ...input,
      draftId: input.draftId ?? generateUuid(),
      accountScope: scope,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      status: existing ? 'edited' : 'created',
    };
    const saved = await persistTransactionDraft(scope, draft);
    if (coordinator.isEpochAndUserCurrent(current.authEpoch, current.session.userId)) setTransactionDrafts((items) => [...items.filter((item) => item.draftId !== saved.draftId), saved]);
    return saved;
  }, [coordinator, transactionDrafts]);

  const transitionTransactionDraft = useCallback(async (draftId: string, transition: 'restore' | 'submit' | 'discard') => {
    const current = coordinator.getState();
    const draft = transactionDrafts.find((item) => item.draftId === draftId);
    if (!current.session || !draft) return null;
    const next = transitionContinuityDraft(draft, { type: transition, at: new Date().toISOString() });
    const saved = await updateTransactionDraftStatus(continuityScopeForSession(current.session), draftId, next.status, next.updatedAt);
    if (coordinator.isEpochAndUserCurrent(current.authEpoch, current.session.userId)) setTransactionDrafts((items) => items.map((item) => item.draftId === draftId ? next : item));
    return saved ?? next;
  }, [coordinator, transactionDrafts]);

  const saveNemoMessageDraft = useCallback(async (input: { draftId?: string; clientMessageId: string; content: string }) => {
    const current = coordinator.getState();
    if (!current.session) throw new Error('Workspace is not authenticated.');
    const scope = continuityScopeForSession(current.session);
    const existing = input.draftId ? nemoMessageDrafts.find((draft) => draft.draftId === input.draftId) : undefined;
    const now = new Date().toISOString();
    const draft: NemoMessageDraft = { ...input, draftId: input.draftId ?? generateUuid(), accountScope: scope, createdAt: existing?.createdAt ?? now, updatedAt: now, status: existing ? 'edited' : 'created' };
    const saved = await persistNemoMessageDraft(scope, draft);
    if (coordinator.isEpochAndUserCurrent(current.authEpoch, current.session.userId)) setNemoMessageDrafts((items) => [...items.filter((item) => item.draftId !== saved.draftId), saved]);
    return saved;
  }, [coordinator, nemoMessageDrafts]);

  const transitionNemoMessageDraft = useCallback(async (draftId: string, transition: 'restore' | 'submit' | 'discard') => {
    const current = coordinator.getState();
    const draft = nemoMessageDrafts.find((item) => item.draftId === draftId);
    if (!current.session || !draft) return null;
    const next = transitionContinuityDraft(draft, { type: transition, at: new Date().toISOString() });
    const saved = await updateNemoMessageDraftStatus(continuityScopeForSession(current.session), draftId, next.status, next.updatedAt);
    if (coordinator.isEpochAndUserCurrent(current.authEpoch, current.session.userId)) setNemoMessageDrafts((items) => items.map((item) => item.draftId === draftId ? next : item));
    return saved ?? next;
  }, [coordinator, nemoMessageDrafts]);

  const clearSyncError = useCallback(() => {
    coordinator.dispatch({ type: 'SET_SYNC_ERROR', error: null });
  }, [coordinator]);

  const [pendingActivityFilter, setPendingActivityFilter] = useState<
    import('../services/finance/activityHelpers').ActivityFilterKey | null
  >(null);
  const [pendingNemoPrompt, setPendingNemoPrompt] = useState<string | null>(null);
  const [activeScenario, setActiveScenario] = useState<ActiveScenarioState | null>(null);

  useEffect(() => {
    setActiveScenario((prev) => {
      if (!prev) return null;
      if (!session?.userId || prev.userId !== session.userId) return null;
      return prev;
    });
  }, [session?.userId]);

  const setActiveTab = useCallback(
    (tab: PrimaryTab) => {
      coordinator.dispatch({ type: 'SET_ACTIVE_TAB', tab });
    },
    [coordinator],
  );

  const openActivityWithFilter = useCallback(
    (filter: import('../services/finance/activityHelpers').ActivityFilterKey) => {
      setPendingActivityFilter(filter);
      coordinator.dispatch({ type: 'SET_ACTIVE_TAB', tab: 'Activity' });
    },
    [coordinator],
  );

  const clearPendingActivityFilter = useCallback(() => {
    setPendingActivityFilter(null);
  }, []);

  const openNemoWithPrompt = useCallback(
    (prompt: string) => {
      setPendingNemoPrompt(prompt);
      coordinator.dispatch({ type: 'SET_ACTIVE_TAB', tab: 'Nemo' });
    },
    [coordinator],
  );

  const clearPendingNemoPrompt = useCallback(() => {
    setPendingNemoPrompt(null);
  }, []);

  const openCareerBreakSimulation = useCallback(
    (originatingTab: PrimaryTab = 'Nemo') => {
      const userId = session?.userId ?? 'local';
      const currency = workspace?.profile.currency ?? 'INR';
      const openingCash = workspace
        ? computeActualVerifiedBalance(workspace.accounts, currency)
        : null;
      setActiveScenario((prev) => {
        if (prev && prev.userId === userId && prev.scenarioType === 'cash_flow') {
          return { ...prev, isOpen: true, originatingTab };
        }
        return createCareerBreakScenario({
          scenarioId: generateUuid(),
          userId,
          originatingTab,
          currency,
          openingCash,
          monthlyIncome: null,
          monthlyExpenses: null,
          monthlySavings: 0,
        });
      });
    },
    [session?.userId, workspace],
  );

  const closeSimulationWorkspace = useCallback(() => {
    setActiveScenario((prev) => (prev ? { ...prev, isOpen: false } : null));
  }, []);

  const updateScenarioAssumptions = useCallback(
    (expectedVersion: number, patch: ScenarioAssumptionPatch) => {
      let outcome:
        | { ok: true; next: ActiveScenarioState }
        | { ok: false; reason: 'missing' | 'stale_version' | 'invalid_assumption' } = {
        ok: false,
        reason: 'missing',
      };
      setActiveScenario((prev) => {
        outcome = updateActiveScenarioAssumptions(prev, expectedVersion, patch);
        return outcome.ok ? outcome.next : prev;
      });
      return outcome;
    },
    [],
  );

  const setGlobalNemoState = useCallback(
    (state: NemoState) => {
      coordinator.dispatch({ type: 'SET_GLOBAL_NEMO_STATE', state });
    },
    [coordinator],
  );

  const loadLocalWorkspace = useCallback(
    async (
      epoch: number,
      userId: string,
      email: string,
      preferredName = '',
    ): Promise<void> => {
      try {
        const raw = await AsyncStorage.getItem(localDataStorageKey(userId));
        const loaded = raw
          ? (JSON.parse(raw) as UserWorkspaceData)
          : createInitialWorkspace(userId, email, preferredName);
        if (!raw) {
          await AsyncStorage.setItem(localDataStorageKey(userId), JSON.stringify(loaded));
        }
        coordinator.dispatch({
          type: 'HYDRATION_SUCCEEDED',
          epoch,
          userId,
          workspace: loaded,
        });
      } catch (err) {
        coordinator.dispatch({
          type: 'HYDRATION_FAILED',
          epoch,
          userId,
          error:
            err instanceof Error
              ? err.message
              : 'Failed to load local workspace.',
        });
      }
    },
    [coordinator],
  );

  const retrySupabaseSync = useCallback(async () => {
    const current = coordinator.getState();
    if (!current.session || current.session.mode !== 'supabase') return;
    coordinator.dispatch({ type: 'SET_SYNC_ERROR', error: null });
    await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, {
      epoch: current.authEpoch,
      userId: current.session.userId,
      email: current.session.email,
    });
  }, [coordinator]);

  useEffect(() => {
    let mounted = true;

    async function hydrateInitial() {
      const supabase = getSupabaseClient();
      if (supabase) {
        const { data, error } = await supabase.auth.getSession();
        if (!mounted) return;
        if (error) {
          coordinator.dispatch({ type: 'FINISH_INITIAL_HYDRATION_EMPTY' });
          coordinator.dispatch({
            type: 'SET_SYNC_ERROR',
            error: `Authentication session error: ${error.message}`,
          });
          return;
        }
        if (data.session?.user) {
          const authSess: AuthSession = {
            userId: data.session.user.id,
            email: data.session.user.email ?? '',
            mode: 'supabase',
            accessToken: data.session.access_token,
          };
          const next = coordinator.dispatch({
            type: 'BEGIN_AUTH_SESSION',
            session: authSess,
            isHydrating: true,
          });
          await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, {
            epoch: next.authEpoch,
            userId: authSess.userId,
            email: authSess.email,
          });
          return;
        }
      }

      const savedSessionRaw = await AsyncStorage.getItem(SESSION_KEY);
      if (!mounted) return;
      if (savedSessionRaw) {
        try {
          const savedSession = JSON.parse(savedSessionRaw) as AuthSession;
          if (savedSession.mode === 'local') {
            const next = coordinator.dispatch({
              type: 'BEGIN_AUTH_SESSION',
              session: savedSession,
              isHydrating: true,
            });
            await loadLocalWorkspace(
              next.authEpoch,
              savedSession.userId,
              savedSession.email,
            );
            return;
          }
          // Never hydrate an authenticated Supabase session from local AsyncStorage
          await AsyncStorage.removeItem(SESSION_KEY);
        } catch {
          await AsyncStorage.removeItem(SESSION_KEY);
        }
      }

      coordinator.dispatch({ type: 'FINISH_INITIAL_HYDRATION_EMPTY' });
    }

    hydrateInitial();

    const supabase = getSupabaseClient();
    const sub = supabase?.auth.onAuthStateChange((event, newSession) => {
      if (!mounted) return;
      // Strictly synchronous inside Supabase auth callback; external hydration
      // is scheduled via microtask outside the callback to avoid auth deadlocks.
      coordinator.applyAuthEvent(
        event,
        newSession
          ? {
              user: { id: newSession.user.id, email: newSession.user.email },
              access_token: newSession.access_token,
            }
          : null,
        (target) => {
          if (!mounted) return;
          void runEpochGuardedHydration(coordinator, DEFAULT_DEPS, target);
        },
        () => {
          void AsyncStorage.removeItem(SESSION_KEY);
        },
      );
    });

    return () => {
      mounted = false;
      sub?.data.subscription.unsubscribe();
    };
  }, [coordinator, loadLocalWorkspace]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail.includes('@') || password.length < 6) {
        return {
          ok: false,
          error: 'Enter a valid email and a password of at least 6 characters.',
        };
      }

      const supabase = getSupabaseClient();
      if (supabase) {
        // Clear previous user immediately and bump auth epoch before async auth call
        const preAuthState = coordinator.dispatch({
          type: 'BEGIN_AUTH_SESSION',
          session: null,
          isHydrating: true,
        });
        const signInEpoch = preAuthState.authEpoch;
        coordinator.beginInteractiveAuth(signInEpoch);

        let data: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>['data'];
        let error: Awaited<ReturnType<typeof supabase.auth.signInWithPassword>>['error'];
        try {
          const res = await supabase.auth.signInWithPassword({
            email: trimmedEmail,
            password,
          });
          data = res.data;
          error = res.error;
        } finally {
          coordinator.endInteractiveAuth(signInEpoch);
        }
        if (coordinator.getState().authEpoch !== signInEpoch) {
          return { ok: false, error: 'Sign-in was superseded by another session change.' };
        }
        if (error || !data.user) {
          coordinator.dispatch({ type: 'FINISH_INITIAL_HYDRATION_EMPTY' });
          return { ok: false, error: error?.message ?? 'Sign-in failed.' };
        }

        const nextSession: AuthSession = {
          userId: data.user.id,
          email: data.user.email ?? trimmedEmail,
          mode: 'supabase',
          accessToken: data.session?.access_token,
        };
        const activeState = coordinator.dispatch({
          type: 'BEGIN_AUTH_SESSION',
          session: nextSession,
          isHydrating: true,
        });
        await AsyncStorage.removeItem(SESSION_KEY);

        const ok = await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, {
          epoch: activeState.authEpoch,
          userId: nextSession.userId,
          email: nextSession.email,
        });
        if (!ok) {
          const err = coordinator.getState().syncError ?? 'Loading workspace failed.';
          await supabase.auth.signOut();
          return { ok: false, error: err };
        }
        return { ok: true };
      }

      const localUserId = `local-${trimmedEmail.replace(/[^a-z0-9]/g, '_')}`;
      const nextSession: AuthSession = {
        userId: localUserId,
        email: trimmedEmail,
        mode: 'local',
      };
      const next = coordinator.dispatch({
        type: 'BEGIN_AUTH_SESSION',
        session: nextSession,
        isHydrating: true,
      });
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadLocalWorkspace(next.authEpoch, localUserId, trimmedEmail);
      return { ok: true };
    },
    [coordinator, loadLocalWorkspace],
  );

  const signUp = useCallback(
    async (email: string, password: string, name: string) => {
      const trimmedEmail = email.trim().toLowerCase();
      if (!trimmedEmail.includes('@') || password.length < 6) {
        return {
          ok: false,
          error: 'Enter a valid email and password (minimum 6 characters).',
        };
      }

      const supabase = getSupabaseClient();
      if (supabase) {
        const preAuthState = coordinator.dispatch({
          type: 'BEGIN_AUTH_SESSION',
          session: null,
          isHydrating: true,
        });
        const signUpEpoch = preAuthState.authEpoch;
        coordinator.beginInteractiveAuth(signUpEpoch);

        let data: Awaited<ReturnType<typeof supabase.auth.signUp>>['data'];
        let error: Awaited<ReturnType<typeof supabase.auth.signUp>>['error'];
        try {
          const res = await supabase.auth.signUp({
            email: trimmedEmail,
            password,
            options: { data: { full_name: name.trim() } },
          });
          data = res.data;
          error = res.error;
        } finally {
          coordinator.endInteractiveAuth(signUpEpoch);
        }
        if (coordinator.getState().authEpoch !== signUpEpoch) {
          return { ok: false, error: 'Sign-up was superseded by another session change.' };
        }
        if (error || !data.user) {
          coordinator.dispatch({ type: 'FINISH_INITIAL_HYDRATION_EMPTY' });
          return { ok: false, error: error?.message ?? 'Account creation failed.' };
        }
        if (!data.session) {
          coordinator.dispatch({ type: 'FINISH_INITIAL_HYDRATION_EMPTY' });
          return {
            ok: false,
            error:
              'Account created! Please confirm your email address, then sign in to load your workspace.',
          };
        }

        const nextSession: AuthSession = {
          userId: data.user.id,
          email: data.user.email ?? trimmedEmail,
          mode: 'supabase',
          accessToken: data.session.access_token,
        };
        const activeState = coordinator.dispatch({
          type: 'BEGIN_AUTH_SESSION',
          session: nextSession,
          isHydrating: true,
        });
        await AsyncStorage.removeItem(SESSION_KEY);

        const ok = await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, {
          epoch: activeState.authEpoch,
          userId: nextSession.userId,
          email: nextSession.email,
          preferredName: name.trim(),
        });
        if (!ok) {
          return {
            ok: false,
            error: coordinator.getState().syncError ?? 'Initializing workspace failed.',
          };
        }
        return { ok: true };
      }

      const localUserId = `local-${trimmedEmail.replace(/[^a-z0-9]/g, '_')}`;
      const nextSession: AuthSession = {
        userId: localUserId,
        email: trimmedEmail,
        mode: 'local',
      };
      const next = coordinator.dispatch({
        type: 'BEGIN_AUTH_SESSION',
        session: nextSession,
        isHydrating: true,
      });
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadLocalWorkspace(next.authEpoch, localUserId, trimmedEmail, name.trim());
      return { ok: true };
    },
    [coordinator, loadLocalWorkspace],
  );

  const enterLocalWorkspace = useCallback(
    async (name: string, email: string) => {
      const cleanEmail = (email.trim() || 'local@nemo.app').toLowerCase();
      const localUserId = `local-${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
      const nextSession: AuthSession = {
        userId: localUserId,
        email: cleanEmail,
        mode: 'local',
      };
      const next = coordinator.dispatch({
        type: 'BEGIN_AUTH_SESSION',
        session: nextSession,
        isHydrating: true,
      });
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadLocalWorkspace(
        next.authEpoch,
        localUserId,
        cleanEmail,
        name.trim() || 'Friend',
      );
    },
    [coordinator, loadLocalWorkspace],
  );

  const signOut = useCallback(async () => {
    coordinator.dispatch({ type: 'SIGN_OUT' });
    await AsyncStorage.removeItem(SESSION_KEY);
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
  }, [coordinator]);

  const updateOnboardingDraft = useCallback(
    (patch: Partial<OnboardingState['draft']>, step?: OnboardingStepKey) =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) =>
        buildDraftPatchUpdate(prev, patch, step),
      ),
    [coordinator],
  );

  const markOnboardingStep = useCallback(
    (
      step: OnboardingStepKey,
      status: 'completed' | 'skipped',
      nextStep: OnboardingStepKey,
    ) =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) => {
        const completedSet = new Set(prev.onboarding.completedSteps);
        const skippedSet = new Set(prev.onboarding.skippedSteps);
        if (status === 'completed') {
          completedSet.add(step);
          skippedSet.delete(step);
        } else {
          skippedSet.add(step);
          completedSet.delete(step);
        }
        return {
          profile: prev.profile,
          onboarding: {
            ...prev.onboarding,
            currentStep: nextStep,
            completedSteps: [...completedSet],
            skippedSteps: [...skippedSet],
            lastSavedAt: new Date().toISOString(),
          },
        };
      }),
    [coordinator],
  );

  const goToOnboardingStep = useCallback(
    (step: OnboardingStepKey) =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) => ({
        profile: prev.profile,
        onboarding: {
          ...prev.onboarding,
          currentStep: step,
        },
      })),
    [coordinator],
  );

  const finishOnboarding = useCallback(
    (allowIncomplete = false) =>
      executeFinishOnboarding(coordinator, DEFAULT_DEPS, allowIncomplete),
    [coordinator],
  );

  const completeRemoteOnboarding = useCallback(async () => {
    const start = coordinator.getState();
    if (!start.workspace || !start.session) return;
    const now = new Date().toISOString();
    const nextOnboarding = { ...start.workspace.onboarding, isCompleted: true, allowDashboardWithIncomplete: true, lastSavedAt: now };
    if (start.session.mode === 'supabase') {
      const supabase = getSupabaseClient();
      if (!supabase) throw new Error('Authenticated profile persistence is unavailable.');
      try {
        await markOnboardingCompletedRow(supabase, start.session.userId, now);
      } catch (error) {
        coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch: start.authEpoch, error: error instanceof Error ? error.message : 'Unable to persist onboarding completion.' });
        throw error;
      }
    } else if (start.session.mode === 'local') {
      await defaultSaveLocalWorkspace({ ...start.workspace, onboarding: nextOnboarding });
    }
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch: start.authEpoch,
      userId: start.session.userId,
      updater: (prev) => ({
        ...prev,
        onboarding: nextOnboarding,
      }),
      nextGlobalNemoState: 'happy',
    });
  }, [coordinator]);

  const reopenOnboarding = useCallback(
    () =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) => ({
        profile: prev.profile,
        onboarding: {
          ...prev.onboarding,
          isCompleted: false,
        },
      })),
    [coordinator],
  );

  const updateProfile = useCallback(
    (patch: Partial<UserProfile>) =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) => {
        const nextCountry = patch.country ?? prev.profile.country;
        const countryCfg = COUNTRIES[nextCountry];
        return {
          profile: {
            ...prev.profile,
            ...patch,
            country: nextCountry,
            currency:
              patch.currency ??
              (patch.country ? countryCfg.defaultCurrency : prev.profile.currency),
            locale:
              patch.locale ??
              (patch.country ? countryCfg.defaultLocale : prev.profile.locale),
            updatedAt: new Date().toISOString(),
          },
          onboarding: prev.onboarding,
        };
      }),
    [coordinator],
  );

  const updateConsent = useCallback(
    (consentPatch: Partial<ConsentRecord>) =>
      mutateProfileAndOnboarding(coordinator, DEFAULT_DEPS, (prev) =>
        buildConsentPatchUpdate(prev, consentPatch),
      ),
    [coordinator],
  );

  const addBankAccount = useCallback(
    (input: Omit<BankAccount, 'id' | 'userId' | 'lastReconciledAt'>) =>
      executeAddBankAccount(coordinator, DEFAULT_DEPS, input),
    [coordinator],
  );

  const deleteBankAccount = useCallback(
    (id: string) => executeDeleteBankAccount(coordinator, DEFAULT_DEPS, id),
    [coordinator],
  );

  const addIncomeSource = useCallback(
    (input: {
      name: string;
      amount: number;
      frequency: IncomeFrequency;
      category: string;
    }) => executeAddIncomeSource(coordinator, DEFAULT_DEPS, input),
    [coordinator],
  );

  const updateIncomeSource = useCallback(
    (id: string, patch: Partial<IncomeSource>) =>
      executeUpdateIncomeSource(coordinator, DEFAULT_DEPS, id, patch),
    [coordinator],
  );

  const deleteIncomeSource = useCallback(
    (id: string) => executeDeleteIncomeSource(coordinator, DEFAULT_DEPS, id),
    [coordinator],
  );

  const addTransaction = useCallback(
    (input: {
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
      provenance?: Transaction['provenance'];
    }) => executeAddTransaction(coordinator, DEFAULT_DEPS, input),
    [coordinator],
  );

  const updateTransaction = useCallback(
    (id: string, patch: Partial<Transaction>) =>
      executeUpdateTransaction(coordinator, DEFAULT_DEPS, id, patch),
    [coordinator],
  );

  const deleteTransaction = useCallback(
    (id: string) => executeDeleteTransaction(coordinator, DEFAULT_DEPS, id),
    [coordinator],
  );

  const upsertBudget = useCallback(
    (input: {
      id?: string;
      category: string;
      monthlyLimit: number;
      alertThresholdPct?: number;
    }) => executeUpsertBudget(coordinator, DEFAULT_DEPS, input),
    [coordinator],
  );

  const deleteBudget = useCallback(
    (id: string) => executeDeleteBudget(coordinator, DEFAULT_DEPS, id),
    [coordinator],
  );

  const addSavingsGoal = useCallback(
    (input: {
      title: string;
      targetAmount: number;
      currentAmount: number;
      targetDate: string;
    }) => executeAddSavingsGoal(coordinator, DEFAULT_DEPS, input),
    [coordinator],
  );

  const contributeToGoal = useCallback(
    (goalId: string, amount: number) =>
      executeContributeToGoal(coordinator, DEFAULT_DEPS, goalId, amount),
    [coordinator],
  );

  const deleteSavingsGoal = useCallback(
    (id: string) => executeDeleteSavingsGoal(coordinator, DEFAULT_DEPS, id),
    [coordinator],
  );

  const processStatementFile = useCallback(
    async (
      fileName: string,
      bytes: Uint8Array,
      onProgress?: (pct: number, msg: string) => void,
    ): Promise<StatementJob> => {
      const start = coordinator.getState();
      if (!start.workspace || !start.session) {
        throw new Error('Workspace not loaded');
      }
      if (!start.workspace.profile.consent.statementParsing) {
        throw new Error(
          'Statement parsing consent is disabled. Enable it in Profile → Privacy & Consent to process PDF statements.',
        );
      }
      const epoch = start.authEpoch;
      const userId = start.session.userId;

      let storagePath: string | undefined;
      const supabase =
        start.session.mode === 'supabase' ? getSupabaseClient() : null;
      if (supabase) {
        storagePath = `${userId}/${Date.now()}-${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: uploadErr } = await supabase.storage
          .from('bank-statements')
          .upload(storagePath, bytes, { contentType: 'application/pdf', upsert: false });
        if (uploadErr) {
          const msg = `Failed to upload PDF to private storage: ${uploadErr.message}`;
          coordinator.dispatch({ type: 'SET_SYNC_ERROR', epoch, error: msg });
          throw new Error(msg);
        }
      }

      const job = await runStatementProcessingPipeline({
        userId,
        fileName,
        bytes,
        country: start.workspace.profile.country,
        currency: start.workspace.profile.currency,
        existingTransactions: start.workspace.transactions,
        storagePath,
        onProgress: (upd) => onProgress?.(upd.progressPct, upd.message),
      });

      if (!coordinator.isEpochAndUserCurrent(epoch, userId)) {
        return job;
      }

      if (!supabase) {
        const latest = coordinator.getState().workspace;
        if (latest) {
          await defaultSaveLocalWorkspace({
            ...latest,
            statementJobs: [job, ...latest.statementJobs],
          });
        }
      }

      coordinator.dispatch({
        type: 'MUTATE_WORKSPACE',
        epoch,
        userId,
        updater: (prev) => ({
          ...prev,
          statementJobs: [job, ...prev.statementJobs],
        }),
      });
      return job;
    },
    [coordinator],
  );

  const updateStatementCandidate = useCallback(
    async (jobId: string, candidateId: string, patch: Partial<StatementCandidate>) => {
      const start = coordinator.getState();
      if (!start.workspace || !start.session) return;
      const epoch = start.authEpoch;
      const userId = start.session.userId;
      const now = new Date().toISOString();

      const apply = (prev: UserWorkspaceData): UserWorkspaceData => ({
        ...prev,
        statementJobs: prev.statementJobs.map((job) =>
          job.id === jobId
            ? {
                ...job,
                updatedAt: now,
                candidates: job.candidates.map((c) =>
                  c.id === candidateId ? { ...c, ...patch } : c,
                ),
              }
            : job,
        ),
      });

      if (start.session.mode === 'local') {
        await defaultSaveLocalWorkspace(apply(start.workspace));
      }
      coordinator.dispatch({
        type: 'MUTATE_WORKSPACE',
        epoch,
        userId,
        updater: apply,
      });
    },
    [coordinator],
  );

  const confirmStatementImport = useCallback(
    (jobId: string) => executeConfirmStatementImport(coordinator, DEFAULT_DEPS, jobId),
    [coordinator],
  );

  const sendNemoPrompt = useCallback(
    async (
      prompt: string,
      options: { clientMessageId?: string; scenarioContext?: ScenarioContextPayload } = {},
    ): Promise<AgentTurnResponse | void> => {
      const start = coordinator.getState();
      if (!start.workspace || !start.session || !prompt.trim()) return;
      const epoch = start.authEpoch;
      const userId = start.session.userId;
      const cleanPrompt = prompt.trim();
      const existingMessage = options.clientMessageId
        ? start.workspace.chatMessages.find((message) => message.id === options.clientMessageId)
        : undefined;
      const clientMessageId = options.clientMessageId ?? generateUuid();

      const userMsg: ChatMessage = {
        id: clientMessageId,
        userId,
        role: 'user',
        content: existingMessage?.content ?? cleanPrompt,
        deliveryStatus: 'pending',
        deliveryError: undefined,
        createdAt: new Date().toISOString(),
      };

      coordinator.dispatch({
        type: 'MUTATE_WORKSPACE',
        epoch,
        userId,
        updater: (prev) => ({
          ...prev,
          chatMessages: existingMessage
            ? prev.chatMessages.map((message) =>
                message.id === clientMessageId
                  ? { ...message, deliveryStatus: 'pending' as const, deliveryError: undefined }
                  : message,
              )
            : [...prev.chatMessages, userMsg],
        }),
        nextGlobalNemoState: 'thinking',
      });

      try {
        const supabase = getSupabaseClient();
        if (start.session.mode === 'supabase' && supabase) {
          try {
            await insertAiMessageRow(supabase, userMsg);
          } catch (err) {
            coordinator.dispatch({
              type: 'SET_SYNC_ERROR',
              epoch,
              error:
                err instanceof Error
                  ? `Message sync warning: ${err.message}`
                  : 'Could not sync your message to Supabase.',
            });
          }
          if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
        }

        const currentAfterUser = coordinator.getState();
        const snapshotSource = currentAfterUser.workspace ?? start.workspace;
        if (start.session.mode === 'supabase' && isAgentBackendConfigured()) {
          const currentSession = currentAfterUser.session;
          const refreshSession = async (expiredToken: string) => {
            const client = getSupabaseClient();
            if (!client || currentSession?.mode !== 'supabase') return null;
            try {
              const refreshed = await client.auth.refreshSession();
              const refreshedSession = refreshed.data.session;
              if (refreshed.error || !refreshedSession?.user || refreshedSession.user.id !== userId) return null;
              coordinator.dispatch({ type: 'TOKEN_REFRESHED', userId, accessToken: refreshedSession.access_token });
              return { accessToken: refreshedSession.access_token, userId };
            } catch {
              return null;
            }
          };
          const remote = await postAgentTurn({
            threadId: 'default',
            action: 'turn',
            clientMessageId,
            message: userMsg.content,
            mode: 'companion',
            scenarioContext: options.scenarioContext,
          }, currentSession?.accessToken ?? '', { expectedUserId: userId, refreshSession });
          if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
          const nemoMsg: ChatMessage = {
            id: remote.assistantMessageId ?? generateUuid(), userId, role: 'nemo', content: remote.replyText,
            nemoState: remote.nemoState, followUpSuggestions: remote.followUpSuggestions,
            proposal: remote.pendingProposal, groundedFacts: remote.groundedFacts, deliveryStatus: 'sent', createdAt: new Date().toISOString(),
          };
          coordinator.dispatch({
            type: 'MUTATE_WORKSPACE',
            epoch,
            userId,
            updater: (prev) => {
              const updated = prev.chatMessages.map((message) =>
                message.id === clientMessageId
                  ? { ...message, deliveryStatus: 'sent' as const, deliveryError: undefined }
                  : message,
              );
              return {
                ...prev,
                chatMessages: updated.some((message) => message.id === nemoMsg.id)
                  ? updated
                  : [...updated, nemoMsg],
              };
            },
            nextGlobalNemoState: remote.nemoState,
          });
          return remote;
        }
        const reply = await orchestrateNemoReply({
          userPrompt: userMsg.content,
          snapshot: {
            profile: snapshotSource.profile,
            accounts: snapshotSource.accounts,
            incomeSources: snapshotSource.incomeSources,
            transactions: snapshotSource.transactions,
            budgets: snapshotSource.budgets,
            savingsGoals: snapshotSource.savingsGoals,
            statementJobs: snapshotSource.statementJobs,
          },
          history: snapshotSource.chatMessages,
          remoteEndpointUrl: getEdgeFunctionUrl('nemo-chat'),
          accessToken: currentAfterUser.session?.accessToken,
        });

        if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;

        const nemoMsg: ChatMessage = {
          id: generateUuid(),
          userId,
          role: 'nemo',
          content: reply.replyText,
          nemoState: reply.nemoState,
          followUpSuggestions: reply.followUpSuggestions,
          proposal: reply.proposal,
          groundedFacts: reply.groundedFacts,
          createdAt: new Date().toISOString(),
          deliveryStatus: 'sent',
        };

        if (coordinator.getState().session?.mode === 'local') {
          const latest = coordinator.getState().workspace;
          if (latest) {
            await defaultSaveLocalWorkspace({
              ...latest,
              chatMessages: [...latest.chatMessages, nemoMsg],
            });
          }
        } else if (coordinator.getState().session?.mode === 'supabase' && supabase) {
          try {
            await insertAiMessageRow(supabase, nemoMsg);
          } catch (err) {
            coordinator.dispatch({
              type: 'SET_SYNC_ERROR',
              epoch,
              error:
                err instanceof Error
                  ? `Reply sync warning: ${err.message}`
                  : 'Could not sync Nemo reply to Supabase.',
            });
          }
          if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
        }

        coordinator.dispatch({
          type: 'MUTATE_WORKSPACE',
          epoch,
          userId,
          updater: (prev) => {
            const updated = prev.chatMessages.map((message) =>
              message.id === clientMessageId
                ? { ...message, deliveryStatus: 'sent' as const, deliveryError: undefined }
                : message,
            );
            return {
              ...prev,
              chatMessages: updated.some((message) => message.id === nemoMsg.id)
                ? updated
                : [...updated, nemoMsg],
            };
          },
          nextGlobalNemoState: reply.nemoState,
        });
      } catch (error) {
        if (coordinator.isEpochAndUserCurrent(epoch, userId)) {
          const message = error instanceof AgentTurnError ? error.message : error instanceof Error ? error.message : 'Nemo could not complete that request.';
          coordinator.dispatch({
            type: 'MUTATE_WORKSPACE',
            epoch,
            userId,
            updater: (prev) => ({
              ...prev,
              chatMessages: prev.chatMessages.map((item) =>
                item.id === clientMessageId
                  ? { ...item, deliveryStatus: error instanceof AgentTurnError && error.kind === 'timeout' ? 'processing_unknown' as const : 'failed' as const, deliveryError: message }
                  : item,
              ),
            }),
          });
        }
        throw error;
      }
    },
    [coordinator],
  );

  const confirmProposal = useCallback(
    async (messageId: string, proposal: PendingMutationProposal) => {
      const start = coordinator.getState();
      if (start.session?.mode === 'supabase' && isAgentBackendConfigured()) {
        const userId = start.session.userId;
        const epoch = start.authEpoch;
        const refreshSession = async () => {
          const before = coordinator.getState();
          if (
            before.authEpoch !== epoch ||
            before.session?.mode !== 'supabase' ||
            before.session.userId !== userId
          ) return null;
          const client = getSupabaseClient();
          if (!client) return null;
          try {
            const refreshed = await client.auth.refreshSession();
            const refreshedSession = refreshed.data.session;
            const current = coordinator.getState();
            if (
              refreshed.error ||
              !refreshedSession?.user ||
              refreshedSession.user.id !== userId ||
              current.authEpoch !== epoch ||
              current.session?.mode !== 'supabase' ||
              current.session.userId !== userId
            ) return null;
            coordinator.dispatch({ type: 'TOKEN_REFRESHED', userId, accessToken: refreshedSession.access_token });
            return { accessToken: refreshedSession.access_token, userId };
          } catch {
            return null;
          }
        };
        const expectedVersion = proposal.version ?? 1;
        const request = {
          threadId: 'default', action: 'approve_proposal' as const,
          clientMessageId: `proposal-approval:${messageId}:${expectedVersion}`,
          message: 'Confirm proposal', mode: 'companion' as const,
          approval: { messageId, proposalId: proposal.id, expectedVersion },
        };
        let response;
        try {
          response = await postAgentTurn(request, start.session.accessToken ?? '', { expectedUserId: userId, refreshSession });
        } catch (error) {
          if (!(error instanceof AgentTurnError) || (error.kind !== 'timeout' && error.kind !== 'network')) throw error;
          const outcome = await getProposalOutcome({ messageId, proposalId: proposal.id, expectedVersion }, coordinator.getState().session?.accessToken ?? start.session.accessToken ?? '', { expectedUserId: userId, refreshSession });
          if (outcome.status !== 'confirmed') throw new Error(outcome.reason ?? 'The action outcome is still being checked. Nothing was retried.');
          response = { executionOutcome: 'already_confirmed' as const, nemoState: 'happy' as const };
        }
        if (!coordinator.isEpochAndUserCurrent(epoch, userId)) {
          throw new AgentTurnError('authentication', 'Your session changed before this approval completed. Please review the proposal again.', false);
        }
        if (response.executionOutcome !== 'confirmed' && response.executionOutcome !== 'already_confirmed') {
          throw new Error('The server did not confirm this financial action. Nothing was marked as executed.');
        }
        coordinator.dispatch({ type: 'MUTATE_WORKSPACE', epoch, userId, updater: (prev) => ({ ...prev, chatMessages: prev.chatMessages.map((msg) => msg.id === messageId && msg.proposal ? { ...msg, proposal: { ...msg.proposal, status: 'confirmed' as const } } : msg) }), nextGlobalNemoState: response.nemoState });
        const refreshed = await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, {
          epoch,
          userId,
          email: start.session.email,
        });
        return { outcome: response.executionOutcome, refreshPending: !refreshed };
      }
      await executeConfirmProposal(coordinator, DEFAULT_DEPS, messageId, proposal);
      return { outcome: 'confirmed' as const, refreshPending: false };
    },
    [coordinator],
  );

  const cancelProposal = useCallback(
    async (messageId: string) => {
      const start = coordinator.getState();
      if (!start.workspace || !start.session) return;
      const epoch = start.authEpoch;
      const userId = start.session.userId;
      const now = new Date().toISOString();
      const cancelMsg: ChatMessage = {
        id: generateUuid(),
        userId,
        role: 'nemo',
        content: 'Got it — nothing was changed.',
        nemoState: 'idle',
        createdAt: now,
      };
      const targetMsg = start.workspace.chatMessages.find((m) => m.id === messageId);

      const apply = (prev: UserWorkspaceData): UserWorkspaceData => ({
        ...prev,
        chatMessages: [
          ...prev.chatMessages.map((m) =>
            m.id === messageId && m.proposal
              ? { ...m, proposal: { ...m.proposal, status: 'cancelled' as const } }
              : m,
          ),
          cancelMsg,
        ],
      });

      const supabase = getSupabaseClient();
      if (start.session.mode === 'supabase' && isAgentBackendConfigured() && targetMsg?.proposal) {
        const expectedVersion = targetMsg.proposal.version ?? 1;
        const refreshSession = async () => {
          const before = coordinator.getState();
          if (
            before.authEpoch !== epoch ||
            before.session?.mode !== 'supabase' ||
            before.session.userId !== userId
          ) return null;
          if (!supabase) return null;
          try {
            const refreshed = await supabase.auth.refreshSession();
            const refreshedSession = refreshed.data.session;
            const current = coordinator.getState();
            if (
              refreshed.error ||
              !refreshedSession?.user ||
              refreshedSession.user.id !== userId ||
              current.authEpoch !== epoch ||
              current.session?.mode !== 'supabase' ||
              current.session.userId !== userId
            ) return null;
            coordinator.dispatch({ type: 'TOKEN_REFRESHED', userId, accessToken: refreshedSession.access_token });
            return { accessToken: refreshedSession.access_token, userId };
          } catch {
            return null;
          }
        };
        let response;
        try {
          response = await postAgentTurn({
            threadId: 'default', action: 'reject_proposal',
            clientMessageId: `proposal-cancellation:${messageId}:${expectedVersion}`,
            message: 'Cancel proposal', mode: 'companion',
            approval: { messageId, proposalId: targetMsg.proposal.id, expectedVersion },
          }, start.session.accessToken ?? '', { expectedUserId: userId, refreshSession });
        } catch (error) {
          if (!(error instanceof AgentTurnError) || (error.kind !== 'timeout' && error.kind !== 'network')) throw error;
          const outcome = await getProposalOutcome({ messageId, proposalId: targetMsg.proposal.id, expectedVersion }, coordinator.getState().session?.accessToken ?? start.session.accessToken ?? '', { expectedUserId: userId, refreshSession });
          if (outcome.status === 'rejected') {
            response = { nemoState: 'idle' as const };
          } else if (outcome.status === 'confirmed') {
            if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
            coordinator.dispatch({ type: 'MUTATE_WORKSPACE', epoch, userId, updater: (prev) => ({ ...prev, chatMessages: prev.chatMessages.map((msg) => msg.id === messageId && msg.proposal ? { ...msg, proposal: { ...msg.proposal, status: 'confirmed' as const } } : msg) }) });
            await runEpochGuardedHydration(coordinator, DEFAULT_DEPS, { epoch, userId, email: start.session.email });
            return;
          } else {
            throw new Error(outcome.reason ?? 'The rejection outcome is still being checked. Nothing was retried.');
          }
        }
        if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
        coordinator.dispatch({ type: 'MUTATE_WORKSPACE', epoch, userId, updater: apply, nextGlobalNemoState: response.nemoState });
        return;
      }
      if (start.session.mode === 'local') {
        await defaultSaveLocalWorkspace(apply(start.workspace));
      } else if (start.session.mode === 'supabase' && supabase) {
        if (targetMsg?.proposal) {
          await updateAiMessageProposalRow(supabase, userId, messageId, {
            ...targetMsg.proposal,
            status: 'cancelled',
          });
        }
        await insertAiMessageRow(supabase, cancelMsg);
        if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
      }
      coordinator.dispatch({
        type: 'MUTATE_WORKSPACE',
        epoch,
        userId,
        updater: apply,
      });
    },
    [coordinator],
  );

  const clearChatHistory = useCallback(async () => {
    const start = coordinator.getState();
    if (!start.workspace || !start.session) return;
    const epoch = start.authEpoch;
    const userId = start.session.userId;
    const now = new Date().toISOString();
    const freshMsg: ChatMessage = {
      id: generateUuid(),
      userId,
      role: 'nemo',
      content:
        'Fresh conversation started. Your financial records are intact — what would you like to review?',
      nemoState: 'idle',
      followUpSuggestions: ['How much is Available-to-Spend?', 'Check my budgets'],
      createdAt: now,
    };

    const apply = (prev: UserWorkspaceData): UserWorkspaceData => ({
      ...prev,
      chatMessages: [freshMsg],
    });

    const supabase = getSupabaseClient();
    if (start.session.mode === 'local') {
      await defaultSaveLocalWorkspace(apply(start.workspace));
    } else if (start.session.mode === 'supabase' && supabase) {
      await deleteUserAiMessages(supabase, userId);
      await insertAiMessageRow(supabase, freshMsg);
      if (!coordinator.isEpochAndUserCurrent(epoch, userId)) return;
    }
    coordinator.dispatch({
      type: 'MUTATE_WORKSPACE',
      epoch,
      userId,
      updater: apply,
    });
  }, [coordinator]);

  const derived = useMemo(() => {
    if (!workspace) {
      return {
        availableToSpend: null,
        budgetStatuses: [] as BudgetStatusItem[],
        insights: [] as FinancialInsight[],
        currentPeriodLabel: '',
      };
    }

    const period = getCurrentFinancialPeriod(
      workspace.profile.financialPeriodStartDay,
      new Date(),
      workspace.profile.locale,
    );
    const snapshot = {
      profile: workspace.profile,
      accounts: workspace.accounts,
      incomeSources: workspace.incomeSources,
      transactions: workspace.transactions,
      budgets: workspace.budgets,
      savingsGoals: workspace.savingsGoals,
      statementJobs: workspace.statementJobs,
    };

    return {
      availableToSpend: computeAvailableToSpend(snapshot),
      budgetStatuses: computeBudgetStatuses(
        workspace.budgets,
        workspace.transactions,
        period.startIso,
        period.endIso,
        workspace.profile.currency,
      ),
      insights: generatePersonalizedInsights(snapshot),
      currentPeriodLabel: period.label,
    };
  }, [workspace]);

  const value: NemoContextValue = {
    isHydrating,
    session,
    workspace,
    isSupabaseMode: isSupabaseConfigured && session?.mode === 'supabase',
    syncError,
    workspaceSnapshotStatus,
    lastSuccessfulSyncAt,
    transactionDrafts,
    nemoMessageDrafts,
    saveTransactionDraft,
    restoreTransactionDraft: (draftId) => transitionTransactionDraft(draftId, 'restore'),
    submitTransactionDraft: (draftId) => transitionTransactionDraft(draftId, 'submit'),
    discardTransactionDraft: (draftId) => transitionTransactionDraft(draftId, 'discard'),
    saveNemoMessageDraft,
    restoreNemoMessageDraft: (draftId) => transitionNemoMessageDraft(draftId, 'restore'),
    submitNemoMessageDraft: (draftId) => transitionNemoMessageDraft(draftId, 'submit'),
    discardNemoMessageDraft: (draftId) => transitionNemoMessageDraft(draftId, 'discard'),
    clearSyncError,
    retrySupabaseSync,
    activeTab,
    setActiveTab,
    pendingActivityFilter,
    openActivityWithFilter,
    clearPendingActivityFilter,
    pendingNemoPrompt,
    openNemoWithPrompt,
    clearPendingNemoPrompt,
    activeScenario,
    openCareerBreakSimulation,
    closeSimulationWorkspace,
    updateScenarioAssumptions,
    globalNemoState,
    setGlobalNemoState,
    ...derived,
    signIn,
    signUp,
    enterLocalWorkspace,
    signOut,
    updateOnboardingDraft,
    markOnboardingStep,
    goToOnboardingStep,
    finishOnboarding,
    completeRemoteOnboarding,
    reopenOnboarding,
    updateProfile,
    updateConsent,
    addBankAccount,
    deleteBankAccount,
    addIncomeSource,
    updateIncomeSource,
    deleteIncomeSource,
    addTransaction,
    updateTransaction,
    deleteTransaction,
    upsertBudget,
    deleteBudget,
    addSavingsGoal,
    contributeToGoal,
    deleteSavingsGoal,
    processStatementFile,
    updateStatementCandidate,
    confirmStatementImport,
    sendNemoPrompt,
    confirmProposal,
    cancelProposal,
    clearChatHistory,
  };

  return (
    <NemoStoreContext.Provider value={value}>{children}</NemoStoreContext.Provider>
  );
}

export function useNemoStore(): NemoContextValue {
  const ctx = useContext(NemoStoreContext);
  if (!ctx) throw new Error('useNemoStore must be used inside NemoStoreProvider');
  return ctx;
}
