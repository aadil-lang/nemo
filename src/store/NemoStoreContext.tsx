import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { orchestrateNemoReply } from '../services/ai/nemoOrchestrator';
import {
  computeAvailableToSpend,
  computeBudgetStatuses,
  generatePersonalizedInsights,
} from '../services/finance/financeEngine';
import {
  COUNTRIES,
  getCurrentFinancialPeriod,
} from '../services/globalisation/locale';
import {
  buildTransactionFingerprint,
  confirmStatementCandidates,
  runStatementProcessingPipeline,
} from '../services/statements/statementPipeline';
import { getEdgeFunctionUrl, getSupabaseClient, isSupabaseConfigured } from '../services/supabase/client';
import {
  AvailableToSpendBreakdown,
  BankAccount,
  Budget,
  BudgetStatusItem,
  ChatMessage,
  ConsentRecord,
  CountryCode,
  FinancialInsight,
  IncomeFrequency,
  IncomeSource,
  NemoState,
  OnboardingState,
  OnboardingStepKey,
  PendingMutationProposal,
  PrimaryTab,
  SavingsGoal,
  StatementCandidate,
  StatementJob,
  Transaction,
  TransactionKind,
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

const SESSION_KEY = 'nemo:active_session:v1';
const dataStorageKey = (userId: string) => `nemo:workspace:${userId}:v1`;

function createInitialWorkspace(userId: string, email: string, preferredName = ''): UserWorkspaceData {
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
    onboarding: {
      currentStep: 'welcome',
      completedSteps: [],
      skippedSteps: [],
      isCompleted: false,
      allowDashboardWithIncomplete: false,
      lastSavedAt: null,
      draft: {
        preferredName: nameFromEmail,
        country: 'IN',
        currency: 'INR',
        employmentType: 'Salaried',
        monthlyIncomeEstimate: '',
        incomeFrequency: 'monthly',
        fixedRentOrHousing: '',
        fixedUtilitiesAndBills: '',
        existingSavingsBalance: '',
        existingDebtTotal: '',
        monthlyDebtPayment: '',
        primaryGoalTitle: '',
        primaryGoalTarget: '',
        challenges: [],
        literacyLevel: 'beginner',
      },
    },
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [],
    statementJobs: [],
    chatMessages: [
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
        createdAt: now,
      },
    ],
  };
}

interface NemoContextValue {
  isHydrating: boolean;
  session: AuthSession | null;
  workspace: UserWorkspaceData | null;
  isSupabaseMode: boolean;
  activeTab: PrimaryTab;
  setActiveTab: (tab: PrimaryTab) => void;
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
  markOnboardingStep: (step: OnboardingStepKey, status: 'completed' | 'skipped', nextStep: OnboardingStepKey) => Promise<void>;
  goToOnboardingStep: (step: OnboardingStepKey) => Promise<void>;
  finishOnboarding: (allowIncomplete?: boolean) => Promise<void>;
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
    amount: number;
    category: string;
    description: string;
    occurredAt: string;
    merchant?: string;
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
  sendNemoPrompt: (prompt: string) => Promise<void>;
  confirmProposal: (messageId: string, proposal: PendingMutationProposal) => Promise<void>;
  cancelProposal: (messageId: string) => Promise<void>;
  clearChatHistory: () => Promise<void>;
}

const NemoStoreContext = createContext<NemoContextValue | null>(null);

export function NemoStoreProvider({ children }: { children: React.ReactNode }) {
  const [isHydrating, setIsHydrating] = useState(true);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [workspace, setWorkspace] = useState<UserWorkspaceData | null>(null);
  const [activeTab, setActiveTab] = useState<PrimaryTab>('Home');
  const [globalNemoState, setGlobalNemoState] = useState<NemoState>('idle');

  const persistWorkspace = useCallback(async (next: UserWorkspaceData, activeSession?: AuthSession | null) => {
    setWorkspace(next);
    await AsyncStorage.setItem(dataStorageKey(next.profile.id), JSON.stringify(next));

    const s = activeSession ?? session;
    const supabase = getSupabaseClient();
    if (supabase && s?.mode === 'supabase') {
      await supabase.from('user_profiles').upsert({
        id: next.profile.id,
        email: next.profile.email,
        full_name: next.profile.fullName,
        preferred_name: next.profile.preferredName,
        country: next.profile.country,
        currency: next.profile.currency,
        locale: next.profile.locale,
        financial_period_start_day: next.profile.financialPeriodStartDay,
        employment_type: next.profile.employmentType,
        financial_literacy_level: next.profile.financialLiteracyLevel,
        primary_challenges: next.profile.primaryChallenges,
        monthly_savings_target: next.profile.monthlySavingsTarget,
        existing_debt_total: next.profile.existingDebtTotal,
        monthly_debt_payment: next.profile.monthlyDebtPayment,
        theme_preference: next.profile.themePreference,
        reduced_motion_override: next.profile.reducedMotionOverride,
        notifications: next.profile.notifications,
        consent_financial_processing: next.profile.consent.financialDataProcessing,
        consent_ai_context: next.profile.consent.aiContextRetrieval,
        consent_statement_parsing: next.profile.consent.statementParsing,
        consented_at: next.profile.consent.consentedAt,
        onboarding_state: next.onboarding,
      });
    }
  }, [session]);

  const loadWorkspaceForUser = useCallback(async (userId: string, email: string, preferredName?: string) => {
    const raw = await AsyncStorage.getItem(dataStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw) as UserWorkspaceData;
      setWorkspace(parsed);
      return parsed;
    }
    const fresh = createInitialWorkspace(userId, email, preferredName);
    await AsyncStorage.setItem(dataStorageKey(userId), JSON.stringify(fresh));
    setWorkspace(fresh);
    return fresh;
  }, []);

  useEffect(() => {
    let mounted = true;
    async function hydrate() {
      try {
        const supabase = getSupabaseClient();
        if (supabase) {
          const { data } = await supabase.auth.getSession();
          if (data.session?.user && mounted) {
            const authSess: AuthSession = {
              userId: data.session.user.id,
              email: data.session.user.email ?? '',
              mode: 'supabase',
              accessToken: data.session.access_token,
            };
            setSession(authSess);
            await loadWorkspaceForUser(authSess.userId, authSess.email);
            return;
          }
        }

        const savedSessionRaw = await AsyncStorage.getItem(SESSION_KEY);
        if (savedSessionRaw && mounted) {
          const savedSession = JSON.parse(savedSessionRaw) as AuthSession;
          setSession(savedSession);
          await loadWorkspaceForUser(savedSession.userId, savedSession.email);
        }
      } finally {
        if (mounted) setIsHydrating(false);
      }
    }
    hydrate();
    return () => {
      mounted = false;
    };
  }, [loadWorkspaceForUser]);

  const signIn = useCallback(async (email: string, password: string) => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.includes('@') || password.length < 6) {
      return { ok: false, error: 'Enter a valid email and a password of at least 6 characters.' };
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (error || !data.user) {
        return { ok: false, error: error?.message ?? 'Sign-in failed.' };
      }
      const nextSession: AuthSession = {
        userId: data.user.id,
        email: data.user.email ?? trimmedEmail,
        mode: 'supabase',
        accessToken: data.session?.access_token,
      };
      setSession(nextSession);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadWorkspaceForUser(nextSession.userId, nextSession.email);
      return { ok: true };
    }

    // Isolated local user session scoped deterministically by normalized email
    const localUserId = `local-${trimmedEmail.replace(/[^a-z0-9]/g, '_')}`;
    const nextSession: AuthSession = {
      userId: localUserId,
      email: trimmedEmail,
      mode: 'local',
    };
    setSession(nextSession);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    await loadWorkspaceForUser(localUserId, trimmedEmail);
    return { ok: true };
  }, [loadWorkspaceForUser]);

  const signUp = useCallback(async (email: string, password: string, name: string) => {
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail.includes('@') || password.length < 6) {
      return { ok: false, error: 'Enter a valid email and password (minimum 6 characters).' };
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: { data: { full_name: name.trim() } },
      });
      if (error || !data.user) {
        return { ok: false, error: error?.message ?? 'Account creation failed.' };
      }
      const nextSession: AuthSession = {
        userId: data.user.id,
        email: data.user.email ?? trimmedEmail,
        mode: 'supabase',
        accessToken: data.session?.access_token,
      };
      setSession(nextSession);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      await loadWorkspaceForUser(nextSession.userId, nextSession.email, name.trim());
      return { ok: true };
    }

    const localUserId = `local-${trimmedEmail.replace(/[^a-z0-9]/g, '_')}`;
    const nextSession: AuthSession = {
      userId: localUserId,
      email: trimmedEmail,
      mode: 'local',
    };
    setSession(nextSession);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    await loadWorkspaceForUser(localUserId, trimmedEmail, name.trim());
    return { ok: true };
  }, [loadWorkspaceForUser]);

  const enterLocalWorkspace = useCallback(async (name: string, email: string) => {
    const cleanEmail = (email.trim() || 'local@nemo.app').toLowerCase();
    const localUserId = `local-${cleanEmail.replace(/[^a-z0-9]/g, '_')}`;
    const nextSession: AuthSession = {
      userId: localUserId,
      email: cleanEmail,
      mode: 'local',
    };
    setSession(nextSession);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
    await loadWorkspaceForUser(localUserId, cleanEmail, name.trim() || 'Friend');
  }, [loadWorkspaceForUser]);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    await AsyncStorage.removeItem(SESSION_KEY);
    setSession(null);
    setWorkspace(null);
    setActiveTab('Home');
  }, []);

  const updateOnboardingDraft = useCallback(
    async (patch: Partial<OnboardingState['draft']>, step?: OnboardingStepKey) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const nextCountry = (patch.country ?? workspace.onboarding.draft.country) as CountryCode;
      const countryCfg = COUNTRIES[nextCountry] ?? COUNTRIES.IN;
      const nextCurrency = patch.currency ?? (patch.country ? countryCfg.defaultCurrency : workspace.onboarding.draft.currency);

      const next: UserWorkspaceData = {
        ...workspace,
        profile: {
          ...workspace.profile,
          preferredName: patch.preferredName ?? workspace.profile.preferredName,
          country: nextCountry,
          currency: nextCurrency,
          locale: patch.country ? countryCfg.defaultLocale : workspace.profile.locale,
          employmentType: patch.employmentType ?? workspace.profile.employmentType,
          financialLiteracyLevel: patch.literacyLevel ?? workspace.profile.financialLiteracyLevel,
          primaryChallenges: patch.challenges ?? workspace.profile.primaryChallenges,
          updatedAt: now,
        },
        onboarding: {
          ...workspace.onboarding,
          currentStep: step ?? workspace.onboarding.currentStep,
          lastSavedAt: now,
          draft: {
            ...workspace.onboarding.draft,
            ...patch,
            country: nextCountry,
            currency: nextCurrency,
          },
        },
      };
      await persistWorkspace(next);
    },
    [workspace, persistWorkspace],
  );

  const markOnboardingStep = useCallback(
    async (step: OnboardingStepKey, status: 'completed' | 'skipped', nextStep: OnboardingStepKey) => {
      if (!workspace) return;
      const completedSet = new Set(workspace.onboarding.completedSteps);
      const skippedSet = new Set(workspace.onboarding.skippedSteps);
      if (status === 'completed') {
        completedSet.add(step);
        skippedSet.delete(step);
      } else {
        skippedSet.add(step);
        completedSet.delete(step);
      }
      const next: UserWorkspaceData = {
        ...workspace,
        onboarding: {
          ...workspace.onboarding,
          currentStep: nextStep,
          completedSteps: [...completedSet],
          skippedSteps: [...skippedSet],
          lastSavedAt: new Date().toISOString(),
        },
      };
      await persistWorkspace(next);
    },
    [workspace, persistWorkspace],
  );

  const goToOnboardingStep = useCallback(
    async (step: OnboardingStepKey) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        onboarding: {
          ...workspace.onboarding,
          currentStep: step,
        },
      });
    },
    [workspace, persistWorkspace],
  );

  const finishOnboarding = useCallback(
    async (allowIncomplete = false) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const draft = workspace.onboarding.draft;
      const userId = workspace.profile.id;
      const currency = workspace.profile.currency;

      const nextIncomeSources = [...workspace.incomeSources];
      const parsedIncome = Number(draft.monthlyIncomeEstimate);
      if (Number.isFinite(parsedIncome) && parsedIncome > 0 && nextIncomeSources.length === 0) {
        nextIncomeSources.push({
          id: `inc-onb-${Date.now()}`,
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
        });
      }

      const nextBudgets = [...workspace.budgets];
      const rentAmt = Number(draft.fixedRentOrHousing);
      if (Number.isFinite(rentAmt) && rentAmt > 0) {
        const rentCat = COUNTRIES[workspace.profile.country].expenseCategories[0];
        if (!nextBudgets.some((b) => b.category === rentCat)) {
          nextBudgets.push({
            id: `bud-rent-${Date.now()}`,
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
          COUNTRIES[workspace.profile.country].expenseCategories.find((c) => /utilit/i.test(c)) ??
          'Utilities';
        if (!nextBudgets.some((b) => b.category === utilCat)) {
          nextBudgets.push({
            id: `bud-util-${Date.now() + 1}`,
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

      const nextAccounts = [...workspace.accounts];
      const existingSav = Number(draft.existingSavingsBalance);
      if (Number.isFinite(existingSav) && existingSav > 0 && nextAccounts.length === 0) {
        nextAccounts.push({
          id: `acc-onb-${Date.now()}`,
          userId,
          name: 'Primary Savings / Checking',
          institution: 'Self-reported',
          accountType: 'savings',
          currency,
          actualBalance: existingSav,
          provenance: 'user_entered',
          lastReconciledAt: now,
        });
      }

      const nextGoals = [...workspace.savingsGoals];
      const goalTarget = Number(draft.primaryGoalTarget);
      if (draft.primaryGoalTitle.trim() && Number.isFinite(goalTarget) && goalTarget > 0 && nextGoals.length === 0) {
        const oneYearAhead = new Date();
        oneYearAhead.setFullYear(oneYearAhead.getFullYear() + 1);
        nextGoals.push({
          id: `goal-onb-${Date.now()}`,
          userId,
          title: draft.primaryGoalTitle.trim(),
          targetAmount: goalTarget,
          currentAmount: Number.isFinite(existingSav) && existingSav > 0 ? Math.min(existingSav, goalTarget) : 0,
          targetDate: oneYearAhead.toISOString().slice(0, 10),
          currency,
          provenance: 'user_entered',
          createdAt: now,
          updatedAt: now,
        });
      }

      const debtTotal = Number(draft.existingDebtTotal);
      const debtMonthly = Number(draft.monthlyDebtPayment);

      const next: UserWorkspaceData = {
        ...workspace,
        profile: {
          ...workspace.profile,
          preferredName: draft.preferredName || workspace.profile.preferredName,
          employmentType: draft.employmentType,
          financialLiteracyLevel: draft.literacyLevel,
          primaryChallenges: draft.challenges,
          existingDebtTotal: Number.isFinite(debtTotal) && debtTotal > 0 ? debtTotal : 0,
          monthlyDebtPayment: Number.isFinite(debtMonthly) && debtMonthly > 0 ? debtMonthly : 0,
          monthlySavingsTarget:
            workspace.profile.monthlySavingsTarget > 0
              ? workspace.profile.monthlySavingsTarget
              : Number.isFinite(goalTarget) && goalTarget > 0
                ? Math.round(goalTarget / 12)
                : 0,
          updatedAt: now,
        },
        onboarding: {
          ...workspace.onboarding,
          isCompleted: true,
          allowDashboardWithIncomplete: allowIncomplete,
          lastSavedAt: now,
        },
        accounts: nextAccounts,
        incomeSources: nextIncomeSources,
        budgets: nextBudgets,
        savingsGoals: nextGoals,
      };
      await persistWorkspace(next);
      setGlobalNemoState(allowIncomplete ? 'idle' : 'celebrating');
    },
    [workspace, persistWorkspace],
  );

  const reopenOnboarding = useCallback(async () => {
    if (!workspace) return;
    await persistWorkspace({
      ...workspace,
      onboarding: {
        ...workspace.onboarding,
        isCompleted: false,
      },
    });
  }, [workspace, persistWorkspace]);

  const updateProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!workspace) return;
      const nextCountry = patch.country ?? workspace.profile.country;
      const countryCfg = COUNTRIES[nextCountry];
      await persistWorkspace({
        ...workspace,
        profile: {
          ...workspace.profile,
          ...patch,
          country: nextCountry,
          currency: patch.currency ?? (patch.country ? countryCfg.defaultCurrency : workspace.profile.currency),
          locale: patch.locale ?? (patch.country ? countryCfg.defaultLocale : workspace.profile.locale),
          updatedAt: new Date().toISOString(),
        },
      });
    },
    [workspace, persistWorkspace],
  );

  const updateConsent = useCallback(
    async (consentPatch: Partial<ConsentRecord>) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const merged: ConsentRecord = {
        ...workspace.profile.consent,
        ...consentPatch,
        consentedAt: now,
      };
      await persistWorkspace({
        ...workspace,
        profile: {
          ...workspace.profile,
          consent: merged,
          updatedAt: now,
        },
      });
    },
    [workspace, persistWorkspace],
  );

  const addBankAccount = useCallback(
    async (input: Omit<BankAccount, 'id' | 'userId' | 'lastReconciledAt'>) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const item: BankAccount = {
        ...input,
        id: `acc-${Date.now()}`,
        userId: workspace.profile.id,
        lastReconciledAt: now,
      };
      await persistWorkspace({
        ...workspace,
        accounts: [item, ...workspace.accounts],
      });
    },
    [workspace, persistWorkspace],
  );

  const deleteBankAccount = useCallback(
    async (id: string) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        accounts: workspace.accounts.filter((a) => a.id !== id),
      });
    },
    [workspace, persistWorkspace],
  );

  const addIncomeSource = useCallback(
    async (input: {
      name: string;
      amount: number;
      frequency: IncomeFrequency;
      category: string;
    }) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const item: IncomeSource = {
        id: `inc-${Date.now()}`,
        userId: workspace.profile.id,
        name: input.name.trim(),
        amount: input.amount,
        currency: workspace.profile.currency,
        frequency: input.frequency,
        category: input.category,
        isActive: true,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      };
      await persistWorkspace({
        ...workspace,
        incomeSources: [item, ...workspace.incomeSources],
      });
      setGlobalNemoState('happy');
    },
    [workspace, persistWorkspace],
  );

  const updateIncomeSource = useCallback(
    async (id: string, patch: Partial<IncomeSource>) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      await persistWorkspace({
        ...workspace,
        incomeSources: workspace.incomeSources.map((s) =>
          s.id === id ? { ...s, ...patch, updatedAt: now } : s,
        ),
      });
    },
    [workspace, persistWorkspace],
  );

  const deleteIncomeSource = useCallback(
    async (id: string) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        incomeSources: workspace.incomeSources.filter((s) => s.id !== id),
      });
    },
    [workspace, persistWorkspace],
  );

  const addTransaction = useCallback(
    async (input: {
      kind: TransactionKind;
      amount: number;
      category: string;
      description: string;
      occurredAt: string;
      merchant?: string;
      provenance?: Transaction['provenance'];
    }) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const tx: Transaction = {
        id: `tx-${Date.now()}`,
        userId: workspace.profile.id,
        kind: input.kind,
        amount: input.amount,
        currency: workspace.profile.currency,
        category: input.category,
        description: input.description.trim() || input.category,
        merchant: input.merchant?.trim(),
        occurredAt: input.occurredAt,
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
      await persistWorkspace({
        ...workspace,
        transactions: [tx, ...workspace.transactions].sort((a, b) =>
          b.occurredAt.localeCompare(a.occurredAt),
        ),
      });
      setGlobalNemoState('happy');
    },
    [workspace, persistWorkspace],
  );

  const updateTransaction = useCallback(
    async (id: string, patch: Partial<Transaction>) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      await persistWorkspace({
        ...workspace,
        transactions: workspace.transactions.map((t) =>
          t.id === id ? { ...t, ...patch, updatedAt: now } : t,
        ),
      });
    },
    [workspace, persistWorkspace],
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        transactions: workspace.transactions.filter((t) => t.id !== id),
      });
    },
    [workspace, persistWorkspace],
  );

  const upsertBudget = useCallback(
    async (input: {
      id?: string;
      category: string;
      monthlyLimit: number;
      alertThresholdPct?: number;
    }) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const existing = workspace.budgets.find(
        (b) =>
          (input.id && b.id === input.id) ||
          b.category.toLowerCase() === input.category.toLowerCase(),
      );
      const nextBudgets = existing
        ? workspace.budgets.map((b) =>
            b.id === existing.id
              ? {
                  ...b,
                  category: input.category,
                  monthlyLimit: input.monthlyLimit,
                  alertThresholdPct: input.alertThresholdPct ?? b.alertThresholdPct,
                  updatedAt: now,
                }
              : b,
          )
        : [
            ...workspace.budgets,
            {
              id: `bud-${Date.now()}`,
              userId: workspace.profile.id,
              category: input.category,
              monthlyLimit: input.monthlyLimit,
              currency: workspace.profile.currency,
              alertThresholdPct: input.alertThresholdPct ?? 80,
              provenance: 'user_entered' as const,
              createdAt: now,
              updatedAt: now,
            },
          ];

      await persistWorkspace({ ...workspace, budgets: nextBudgets });
    },
    [workspace, persistWorkspace],
  );

  const deleteBudget = useCallback(
    async (id: string) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        budgets: workspace.budgets.filter((b) => b.id !== id),
      });
    },
    [workspace, persistWorkspace],
  );

  const addSavingsGoal = useCallback(
    async (input: {
      title: string;
      targetAmount: number;
      currentAmount: number;
      targetDate: string;
    }) => {
      if (!workspace) return { achievedMilestone: false };
      const now = new Date().toISOString();
      const achieved = input.currentAmount >= input.targetAmount && input.targetAmount > 0;
      const goal: SavingsGoal = {
        id: `goal-${Date.now()}`,
        userId: workspace.profile.id,
        title: input.title.trim(),
        targetAmount: input.targetAmount,
        currentAmount: input.currentAmount,
        targetDate: input.targetDate,
        currency: workspace.profile.currency,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      };
      await persistWorkspace({
        ...workspace,
        savingsGoals: [goal, ...workspace.savingsGoals],
      });
      if (achieved) setGlobalNemoState('celebrating');
      return { achievedMilestone: achieved };
    },
    [workspace, persistWorkspace],
  );

  const contributeToGoal = useCallback(
    async (goalId: string, amount: number) => {
      if (!workspace || amount <= 0) return { achievedMilestone: false };
      let achieved = false;
      const now = new Date().toISOString();
      const nextGoals = workspace.savingsGoals.map((g) => {
        if (g.id !== goalId) return g;
        const prevPct = g.targetAmount > 0 ? g.currentAmount / g.targetAmount : 0;
        const nextAmt = g.currentAmount + amount;
        const nextPct = g.targetAmount > 0 ? nextAmt / g.targetAmount : 0;
        if ((prevPct < 1 && nextPct >= 1) || (prevPct < 0.5 && nextPct >= 0.5)) {
          achieved = true;
        }
        return { ...g, currentAmount: nextAmt, updatedAt: now };
      });
      await persistWorkspace({ ...workspace, savingsGoals: nextGoals });
      if (achieved) setGlobalNemoState('celebrating');
      return { achievedMilestone: achieved };
    },
    [workspace, persistWorkspace],
  );

  const deleteSavingsGoal = useCallback(
    async (id: string) => {
      if (!workspace) return;
      await persistWorkspace({
        ...workspace,
        savingsGoals: workspace.savingsGoals.filter((g) => g.id !== id),
      });
    },
    [workspace, persistWorkspace],
  );

  const processStatementFile = useCallback(
    async (
      fileName: string,
      bytes: Uint8Array,
      onProgress?: (pct: number, msg: string) => void,
    ): Promise<StatementJob> => {
      if (!workspace) {
        throw new Error('Workspace not loaded');
      }
      if (!workspace.profile.consent.statementParsing) {
        throw new Error(
          'Statement parsing consent is disabled. Enable it in Profile → Privacy & Consent to process PDF statements.',
        );
      }

      let storagePath: string | undefined;
      const supabase = getSupabaseClient();
      if (supabase && session?.mode === 'supabase') {
        storagePath = `${workspace.profile.id}/${Date.now()}-${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        await supabase.storage
          .from('bank-statements')
          .upload(storagePath, bytes, { contentType: 'application/pdf', upsert: false });
      }

      const job = await runStatementProcessingPipeline({
        userId: workspace.profile.id,
        fileName,
        bytes,
        country: workspace.profile.country,
        currency: workspace.profile.currency,
        existingTransactions: workspace.transactions,
        storagePath,
        onProgress: (upd) => onProgress?.(upd.progressPct, upd.message),
      });

      await persistWorkspace({
        ...workspace,
        statementJobs: [job, ...workspace.statementJobs],
      });
      return job;
    },
    [workspace, session, persistWorkspace],
  );

  const updateStatementCandidate = useCallback(
    async (jobId: string, candidateId: string, patch: Partial<StatementCandidate>) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const nextJobs = workspace.statementJobs.map((job) => {
        if (job.id !== jobId) return job;
        return {
          ...job,
          updatedAt: now,
          candidates: job.candidates.map((c) =>
            c.id === candidateId ? { ...c, ...patch } : c,
          ),
        };
      });
      await persistWorkspace({ ...workspace, statementJobs: nextJobs });
    },
    [workspace, persistWorkspace],
  );

  const confirmStatementImport = useCallback(
    async (jobId: string): Promise<number> => {
      if (!workspace) return 0;
      const job = workspace.statementJobs.find((j) => j.id === jobId);
      if (!job) return 0;

      const confirmedTxs = confirmStatementCandidates({
        userId: workspace.profile.id,
        job,
        currency: workspace.profile.currency,
      });

      const now = new Date().toISOString();
      const nextJobs = workspace.statementJobs.map((j) =>
        j.id === jobId
          ? { ...j, stage: 'completed' as const, progressPct: 100, updatedAt: now }
          : j,
      );

      await persistWorkspace({
        ...workspace,
        transactions: [...confirmedTxs, ...workspace.transactions].sort((a, b) =>
          b.occurredAt.localeCompare(a.occurredAt),
        ),
        statementJobs: nextJobs,
      });

      if (confirmedTxs.length > 0) setGlobalNemoState('happy');
      return confirmedTxs.length;
    },
    [workspace, persistWorkspace],
  );

  const sendNemoPrompt = useCallback(
    async (prompt: string) => {
      if (!workspace || !prompt.trim()) return;
      const userId = workspace.profile.id;
      const userMsg: ChatMessage = {
        id: `msg-u-${Date.now()}`,
        userId,
        role: 'user',
        content: prompt.trim(),
        createdAt: new Date().toISOString(),
      };

      const withUser = {
        ...workspace,
        chatMessages: [...workspace.chatMessages, userMsg],
      };
      setWorkspace(withUser);
      setGlobalNemoState('thinking');

      const reply = await orchestrateNemoReply({
        userPrompt: prompt.trim(),
        snapshot: {
          profile: workspace.profile,
          accounts: workspace.accounts,
          incomeSources: workspace.incomeSources,
          transactions: workspace.transactions,
          budgets: workspace.budgets,
          savingsGoals: workspace.savingsGoals,
          statementJobs: workspace.statementJobs,
        },
        history: withUser.chatMessages,
        remoteEndpointUrl: getEdgeFunctionUrl('nemo-chat'),
        accessToken: session?.accessToken,
      });

      const nemoMsg: ChatMessage = {
        id: `msg-n-${Date.now() + 1}`,
        userId,
        role: 'nemo',
        content: reply.replyText,
        nemoState: reply.nemoState,
        followUpSuggestions: reply.followUpSuggestions,
        proposal: reply.proposal,
        groundedFacts: reply.groundedFacts,
        createdAt: new Date().toISOString(),
      };

      setGlobalNemoState(reply.nemoState);
      await persistWorkspace({
        ...withUser,
        chatMessages: [...withUser.chatMessages, nemoMsg],
      });
    },
    [workspace, session, persistWorkspace],
  );

  const confirmProposal = useCallback(
    async (messageId: string, proposal: PendingMutationProposal) => {
      if (!workspace || proposal.status !== 'pending_confirmation') return;

      const now = new Date().toISOString();
      const next = { ...workspace };

      if (proposal.type === 'create_expense' || proposal.type === 'create_income') {
        const kind: TransactionKind = proposal.type === 'create_income' ? 'income' : 'expense';
        const amount = Number(proposal.payload.amount ?? 0);
        const category = String(proposal.payload.category ?? 'Other');
        const description = String(proposal.payload.description ?? category);
        const occurredAt = String(proposal.payload.occurredAt ?? now.slice(0, 10));

        if (amount > 0) {
          const tx: Transaction = {
            id: `tx-ai-${Date.now()}`,
            userId: workspace.profile.id,
            kind,
            amount,
            currency: workspace.profile.currency,
            category,
            description,
            occurredAt,
            provenance: 'user_entered',
            fingerprint: buildTransactionFingerprint(occurredAt, amount, kind, description),
            createdAt: now,
            updatedAt: now,
          };
          next.transactions = [tx, ...workspace.transactions].sort((a, b) =>
            b.occurredAt.localeCompare(a.occurredAt),
          );
        }
      } else if (proposal.type === 'contribute_savings_goal') {
        const goalId = String(proposal.payload.goalId ?? '');
        const amount = Number(proposal.payload.amount ?? 0);
        if (goalId && amount > 0) {
          next.savingsGoals = workspace.savingsGoals.map((g) =>
            g.id === goalId ? { ...g, currentAmount: g.currentAmount + amount, updatedAt: now } : g,
          );
        }
      }

      next.chatMessages = workspace.chatMessages.map((m) =>
        m.id === messageId && m.proposal
          ? { ...m, proposal: { ...m.proposal, status: 'confirmed' as const } }
          : m,
      );
      next.chatMessages = [
        ...next.chatMessages,
        {
          id: `msg-sys-${Date.now()}`,
          userId: workspace.profile.id,
          role: 'nemo',
          content: `Confirmed and saved: ${proposal.summary}. Your dashboard and budgets are updated.`,
          nemoState: 'happy',
          createdAt: now,
        },
      ];

      setGlobalNemoState('happy');
      await persistWorkspace(next);
    },
    [workspace, persistWorkspace],
  );

  const cancelProposal = useCallback(
    async (messageId: string) => {
      if (!workspace) return;
      const now = new Date().toISOString();
      const nextMessages = workspace.chatMessages.map((m) =>
        m.id === messageId && m.proposal
          ? { ...m.proposal && m, proposal: { ...m.proposal, status: 'cancelled' as const } }
          : m,
      );
      await persistWorkspace({
        ...workspace,
        chatMessages: [
          ...nextMessages,
          {
            id: `msg-cancel-${Date.now()}`,
            userId: workspace.profile.id,
            role: 'nemo',
            content: 'Got it — nothing was changed.',
            nemoState: 'idle',
            createdAt: now,
          },
        ],
      });
    },
    [workspace, persistWorkspace],
  );

  const clearChatHistory = useCallback(async () => {
    if (!workspace) return;
    const now = new Date().toISOString();
    await persistWorkspace({
      ...workspace,
      chatMessages: [
        {
          id: `msg-fresh-${Date.now()}`,
          userId: workspace.profile.id,
          role: 'nemo',
          content: 'Fresh conversation started. Your financial records are intact — what would you like to review?',
          nemoState: 'idle',
          followUpSuggestions: ['How much is Available-to-Spend?', 'Check my budgets'],
          createdAt: now,
        },
      ],
    });
  }, [workspace, persistWorkspace]);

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
    activeTab,
    setActiveTab,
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

  return <NemoStoreContext.Provider value={value}>{children}</NemoStoreContext.Provider>;
}

export function useNemoStore(): NemoContextValue {
  const ctx = useContext(NemoStoreContext);
  if (!ctx) throw new Error('useNemoStore must be used inside NemoStoreProvider');
  return ctx;
}
