import { createDefaultOnboardingState } from '../services/supabase/mappers';
import {
  BankAccount,
  Budget,
  ChatMessage,
  IncomeSource,
  NemoState,
  OnboardingState,
  PrimaryTab,
  SavingsGoal,
  StatementJob,
  Transaction,
  UserProfile,
} from '../types/domain';

export interface UserWorkspaceData {
  profile: UserProfile;
  onboarding: OnboardingState;
  accounts: BankAccount[];
  incomeSources: IncomeSource[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  statementJobs: StatementJob[];
  chatMessages: ChatMessage[];
}

export interface AuthSession {
  userId: string;
  email: string;
  mode: 'supabase' | 'local';
  accessToken?: string;
}

export interface WorkspaceStoreState {
  authEpoch: number;
  isHydrating: boolean;
  session: AuthSession | null;
  workspace: UserWorkspaceData | null;
  syncError: string | null;
  workspaceSnapshotStatus?: 'unavailable' | 'synchronized' | 'cached_offline';
  lastSuccessfulSyncAt?: string | null;
  activeTab: PrimaryTab;
  globalNemoState: NemoState;
}

export const INITIAL_STORE_STATE: WorkspaceStoreState = {
  authEpoch: 0,
  isHydrating: true,
  session: null,
  workspace: null,
  syncError: null,
  workspaceSnapshotStatus: 'unavailable',
  lastSuccessfulSyncAt: null,
  activeTab: 'Home',
  globalNemoState: 'idle',
};

export function createWelcomeChatMessages(userId: string): ChatMessage[] {
  return [
    {
      id: `msg-welcome-${Date.now()}`,
      userId,
      role: 'nemo',
      content:
        "Hi! I'm Nemo. I keep all of your numbers grounded in your actual records and always ask before saving any changes. Ask me anything whenever you're ready.",
      nemoState: 'happy',
      followUpSuggestions: [
        'How does Available-to-Spend work?',
        'What should I set up first?',
      ],
      createdAt: new Date().toISOString(),
    },
  ];
}

export function createInitialWorkspace(
  userId: string,
  email: string,
  preferredName = '',
): UserWorkspaceData {
  const now = new Date().toISOString();
  const nameFromEmail = preferredName || email.split('@')[0] || 'Friend';
  return {
    profile: {
      id: userId,
      email,
      fullName: nameFromEmail,
      preferredName: nameFromEmail,
      country: 'IN',
      currency: 'INR',
      locale: 'en-IN',
      financialPeriodStartDay: 1,
      employmentType: '',
      financialLiteracyLevel: 'beginner',
      primaryChallenges: [],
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
        financialDataProcessing: false,
        aiContextRetrieval: false,
        statementParsing: false,
        consentedAt: null,
        consentVersion: '1.0',
      },
      createdAt: now,
      updatedAt: now,
    },
    onboarding: createDefaultOnboardingState(nameFromEmail),
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [],
    statementJobs: [],
    chatMessages: createWelcomeChatMessages(userId),
  };
}

export type WorkspaceAction =
  | {
      type: 'BEGIN_AUTH_SESSION';
      session: AuthSession | null;
      isHydrating: boolean;
    }
  | { type: 'FINISH_INITIAL_HYDRATION_EMPTY' }
  | { type: 'SIGN_OUT' }
  | {
      type: 'HYDRATION_SUCCEEDED';
      epoch: number;
      userId: string;
      workspace: UserWorkspaceData;
      snapshotStatus?: 'synchronized' | 'cached_offline';
      lastSuccessfulSyncAt?: string | null;
    }
  | {
      type: 'HYDRATION_FAILED';
      epoch: number;
      userId: string;
      error: string;
    }
  | {
      type: 'TOKEN_REFRESHED';
      userId: string;
      accessToken: string | undefined;
    }
  | {
      type: 'MUTATE_WORKSPACE';
      epoch: number;
      userId: string;
      updater: (prev: UserWorkspaceData) => UserWorkspaceData;
      nextGlobalNemoState?: NemoState;
    }
  | {
      type: 'SET_SYNC_ERROR';
      epoch?: number;
      error: string | null;
    }
  | { type: 'SET_ACTIVE_TAB'; tab: PrimaryTab }
  | { type: 'SET_GLOBAL_NEMO_STATE'; state: NemoState };

export function workspaceReducer(
  state: WorkspaceStoreState,
  action: WorkspaceAction,
): WorkspaceStoreState {
  switch (action.type) {
    case 'BEGIN_AUTH_SESSION':
      return {
        ...state,
        authEpoch: state.authEpoch + 1,
        session: action.session,
        workspace: null,
        syncError: null,
        workspaceSnapshotStatus: 'unavailable',
        lastSuccessfulSyncAt: null,
        isHydrating: action.isHydrating,
        globalNemoState: 'idle',
        activeTab: 'Home',
      };

    case 'FINISH_INITIAL_HYDRATION_EMPTY':
      return {
        ...state,
        isHydrating: false,
      };

    case 'SIGN_OUT':
      return {
        ...state,
        authEpoch: state.authEpoch + 1,
        session: null,
        workspace: null,
        syncError: null,
        workspaceSnapshotStatus: 'unavailable',
        lastSuccessfulSyncAt: null,
        isHydrating: false,
        globalNemoState: 'idle',
        activeTab: 'Home',
      };

    case 'HYDRATION_SUCCEEDED':
      if (
        action.epoch !== state.authEpoch ||
        state.session?.userId !== action.userId
      ) {
        return state;
      }
      return {
        ...state,
        workspace: action.workspace,
        isHydrating: false,
        syncError: null,
        workspaceSnapshotStatus: action.snapshotStatus ?? 'synchronized',
        lastSuccessfulSyncAt: action.lastSuccessfulSyncAt ?? state.lastSuccessfulSyncAt ?? null,
      };

    case 'HYDRATION_FAILED':
      if (
        action.epoch !== state.authEpoch ||
        state.session?.userId !== action.userId
      ) {
        return state;
      }
      return {
        ...state,
        isHydrating: false,
        syncError: action.error,
      };

    case 'TOKEN_REFRESHED':
      if (
        !state.session ||
        state.session.mode !== 'supabase' ||
        state.session.userId !== action.userId
      ) {
        return state;
      }
      if (state.session.accessToken === action.accessToken) {
        return state;
      }
      return {
        ...state,
        session: {
          ...state.session,
          accessToken: action.accessToken,
        },
      };

    case 'MUTATE_WORKSPACE':
      if (
        action.epoch !== state.authEpoch ||
        !state.workspace ||
        state.workspace.profile.id !== action.userId
      ) {
        return state;
      }
      return {
        ...state,
        workspace: action.updater(state.workspace),
        syncError: null,
        globalNemoState: action.nextGlobalNemoState ?? state.globalNemoState,
      };

    case 'SET_SYNC_ERROR':
      if (action.epoch !== undefined && action.epoch !== state.authEpoch) {
        return state;
      }
      return {
        ...state,
        syncError: action.error,
      };

    case 'SET_ACTIVE_TAB':
      return {
        ...state,
        activeTab: action.tab,
      };

    case 'SET_GLOBAL_NEMO_STATE':
      return {
        ...state,
        globalNemoState: action.state,
      };
  }
}

export type SupabaseAuthEventName =
  | 'INITIAL_SESSION'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | 'PASSWORD_RECOVERY'
  | string;

export interface AuthEventDecision {
  actions: WorkspaceAction[];
  scheduleHydration: {
    epoch: number;
    userId: string;
    email: string;
  } | null;
  clearLocalSessionKey: boolean;
}

/**
 * Pure synchronous decision handler for Supabase `onAuthStateChange`.
 * Never invokes async Supabase APIs directly; instructs caller whether to schedule
 * hydration outside the auth callback via microtask.
 */
export function evaluateSupabaseAuthEvent(params: {
  event: SupabaseAuthEventName;
  authSession: { user: { id: string; email?: string }; access_token?: string } | null;
  currentState: WorkspaceStoreState;
  inFlightHydrationUserId: string | null;
  isInteractiveAuthInProgress?: boolean;
}): AuthEventDecision {
  const {
    event,
    authSession,
    currentState,
    inFlightHydrationUserId,
    isInteractiveAuthInProgress = false,
  } = params;

  if (event === 'SIGNED_OUT' || !authSession?.user) {
    // Do not wipe an explicit local workspace if Supabase had no active session on INITIAL_SESSION
    if (event === 'INITIAL_SESSION' && currentState.session?.mode === 'local') {
      return { actions: [], scheduleHydration: null, clearLocalSessionKey: false };
    }
    if (!currentState.session && !currentState.workspace && !currentState.isHydrating) {
      return { actions: [], scheduleHydration: null, clearLocalSessionKey: false };
    }
    return {
      actions: [{ type: 'SIGN_OUT' }],
      scheduleHydration: null,
      clearLocalSessionKey: currentState.session?.mode === 'supabase',
    };
  }

  const incomingUserId = authSession.user.id;
  const incomingEmail = authSession.user.email ?? '';
  const accessToken = authSession.access_token;

  if (event === 'TOKEN_REFRESHED') {
    if (
      currentState.session?.mode === 'supabase' &&
      currentState.session.userId === incomingUserId
    ) {
      return {
        actions: [{ type: 'TOKEN_REFRESHED', userId: incomingUserId, accessToken }],
        scheduleHydration: null,
        clearLocalSessionKey: false,
      };
    }
    return { actions: [], scheduleHydration: null, clearLocalSessionKey: false };
  }

  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED') {
    if (isInteractiveAuthInProgress && event !== 'INITIAL_SESSION') {
      // signIn/signUp is actively awaiting Supabase auth for this epoch and will
      // establish the session + run hydration once without bumping authEpoch prematurely.
      return { actions: [], scheduleHydration: null, clearLocalSessionKey: false };
    }

    const sameSupabaseUser =
      currentState.session?.mode === 'supabase' &&
      currentState.session.userId === incomingUserId;

    const alreadyHydratedOrInFlight =
      sameSupabaseUser &&
      (currentState.workspace !== null || inFlightHydrationUserId === incomingUserId);

    if (alreadyHydratedOrInFlight) {
      return {
        actions: [{ type: 'TOKEN_REFRESHED', userId: incomingUserId, accessToken }],
        scheduleHydration: null,
        clearLocalSessionKey: false,
      };
    }

    const nextEpoch = currentState.authEpoch + 1;
    return {
      actions: [
        {
          type: 'BEGIN_AUTH_SESSION',
          session: {
            userId: incomingUserId,
            email: incomingEmail,
            mode: 'supabase',
            accessToken,
          },
          isHydrating: true,
        },
      ],
      scheduleHydration: {
        epoch: nextEpoch,
        userId: incomingUserId,
        email: incomingEmail,
      },
      clearLocalSessionKey: true,
    };
  }

  return { actions: [], scheduleHydration: null, clearLocalSessionKey: false };
}

/**
 * Pure deterministic entity merge helpers used inside MUTATE_WORKSPACE updaters.
 */
export function sortTransactionsDesc(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
}

export function mergeByIdAppend<T extends { id: string }>(
  list: T[],
  item: T,
  prepend = true,
): T[] {
  const withoutDup = list.filter((existing) => existing.id !== item.id);
  return prepend ? [item, ...withoutDup] : [...withoutDup, item];
}

export function replaceById<T extends { id: string }>(list: T[], item: T): T[] {
  let found = false;
  const next = list.map((existing) => {
    if (existing.id === item.id) {
      found = true;
      return item;
    }
    return existing;
  });
  return found ? next : [item, ...next];
}

/**
 * Imperative store coordinator usable both inside React (`NemoStoreContext`)
 * and directly in deterministic concurrency/epoch unit tests with deferred promises.
 */
export class WorkspaceCoordinator {
  private state: WorkspaceStoreState;
  private listeners = new Set<(state: WorkspaceStoreState) => void>();
  private inFlightHydrationUserId: string | null = null;
  private interactiveAuthEpoch: number | null = null;
  private serializedQueues = new Map<string, Promise<unknown>>();

  constructor(initialState: WorkspaceStoreState = INITIAL_STORE_STATE) {
    this.state = initialState;
  }

  getState(): WorkspaceStoreState {
    return this.state;
  }

  subscribe(listener: (state: WorkspaceStoreState) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  dispatch(action: WorkspaceAction): WorkspaceStoreState {
    const next = workspaceReducer(this.state, action);
    if (next !== this.state) {
      if (action.type === 'BEGIN_AUTH_SESSION' || action.type === 'SIGN_OUT') {
        this.interactiveAuthEpoch = null;
      }
      this.state = next;
      for (const listener of this.listeners) {
        listener(next);
      }
    }
    return this.state;
  }

  beginInteractiveAuth(epoch: number): void {
    if (this.state.authEpoch === epoch) {
      this.interactiveAuthEpoch = epoch;
    }
  }

  endInteractiveAuth(epoch: number): void {
    if (this.interactiveAuthEpoch === epoch) {
      this.interactiveAuthEpoch = null;
    }
  }

  setInFlightHydrationUserId(userId: string | null): void {
    this.inFlightHydrationUserId = userId;
  }

  getInFlightHydrationUserId(): string | null {
    return this.inFlightHydrationUserId;
  }

  isEpochAndUserCurrent(epoch: number, userId: string): boolean {
    return (
      this.state.authEpoch === epoch &&
      this.state.session?.userId === userId
    );
  }

  /**
   * Serializes mutations sharing a resource key (e.g., `profile` or `goal:<id>`)
   * so read-modify-write payloads sent to Supabase never clobber concurrent patches,
   * while allowing independent tables/records to execute in parallel.
   */
  enqueueKeyed<T>(key: string, task: () => Promise<T>): Promise<T> {
    const prev = this.serializedQueues.get(key) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(task);
    const tail = run.catch(() => undefined);
    this.serializedQueues.set(key, tail);
    tail.finally(() => {
      if (this.serializedQueues.get(key) === tail) {
        this.serializedQueues.delete(key);
      }
    });
    return run;
  }

  applyAuthEvent(
    event: SupabaseAuthEventName,
    authSession: { user: { id: string; email?: string }; access_token?: string } | null,
    onScheduleHydration: (target: { epoch: number; userId: string; email: string }) => void,
    onClearLocalSessionKey?: () => void,
  ): void {
    const decision = evaluateSupabaseAuthEvent({
      event,
      authSession,
      currentState: this.state,
      inFlightHydrationUserId: this.inFlightHydrationUserId,
      isInteractiveAuthInProgress:
        this.interactiveAuthEpoch !== null &&
        this.interactiveAuthEpoch === this.state.authEpoch,
    });

    for (const action of decision.actions) {
      this.dispatch(action);
    }
    if (decision.clearLocalSessionKey) {
      onClearLocalSessionKey?.();
    }
    if (decision.scheduleHydration) {
      this.inFlightHydrationUserId = decision.scheduleHydration.userId;
      const target = decision.scheduleHydration;
      queueMicrotask(() => {
        if (this.isEpochAndUserCurrent(target.epoch, target.userId)) {
          onScheduleHydration(target);
        } else if (this.inFlightHydrationUserId === target.userId) {
          this.inFlightHydrationUserId = null;
        }
      });
    }
  }
}
