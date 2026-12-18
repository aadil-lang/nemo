import {
  BankAccount,
  Budget,
  ChatMessage,
  CountryCode,
  CurrencyCode,
  DataProvenance,
  IncomeFrequency,
  IncomeSource,
  NemoState,
  NotificationPreferences,
  OnboardingState,
  PendingMutationProposal,
  SavingsGoal,
  Transaction,
  TransactionKind,
  TransactionNature,
  UserProfile,
} from '../../types/domain';
import { fromMinorUnits, toMinorUnits } from '../finance/money';

export interface UserProfileRow {
  id: string;
  email: string;
  full_name: string;
  preferred_name: string;
  country: string;
  currency: string;
  locale: string;
  financial_period_start_day: number;
  employment_type: string;
  financial_literacy_level: string;
  primary_challenges: unknown;
  monthly_savings_target: number | string;
  existing_debt_total: number | string;
  monthly_debt_payment: number | string;
  theme_preference: string;
  reduced_motion_override: boolean;
  notifications: unknown;
  consent_financial_processing: boolean;
  consent_ai_context: boolean;
  consent_statement_parsing: boolean;
  consent_version: string;
  consented_at: string | null;
  onboarding_state: unknown;
  created_at: string;
  updated_at: string;
}

export interface BankAccountRow {
  id: string;
  user_id: string;
  name: string;
  institution: string;
  account_type: string;
  currency: string;
  actual_balance: number | string;
  provenance: string;
  last_reconciled_at: string;
  created_at?: string;
  updated_at?: string;
}

export interface IncomeSourceRow {
  id: string;
  user_id: string;
  name: string;
  amount: number | string;
  currency: string;
  frequency: string;
  category: string;
  is_active: boolean;
  provenance: string;
  created_at: string;
  updated_at: string;
}

export interface TransactionRow {
  id: string;
  user_id: string;
  kind: string;
  transaction_nature?: string | null;
  amount: number | string;
  currency: string;
  category: string;
  description: string;
  merchant: string | null;
  occurred_at: string;
  posted_at?: string | null;
  account_id: string | null;
  destination_account_id?: string | null;
  savings_goal_id?: string | null;
  original_transaction_id?: string | null;
  provenance: string;
  statement_job_id: string | null;
  fingerprint: string | null;
  created_at: string;
  updated_at: string;
}

export interface BudgetRow {
  id: string;
  user_id: string;
  category: string;
  monthly_limit: number | string;
  currency: string;
  alert_threshold_pct: number;
  provenance: string;
  created_at: string;
  updated_at: string;
}

export interface SavingsGoalRow {
  id: string;
  user_id: string;
  title: string;
  target_amount: number | string;
  current_amount: number | string;
  target_date: string;
  currency: string;
  provenance: string;
  created_at: string;
  updated_at: string;
}

function parseMoneyField(val: number | string | null | undefined, currency: CurrencyCode): number {
  return fromMinorUnits(toMinorUnits(val, currency), currency);
}

export function createDefaultOnboardingState(preferredName = ''): OnboardingState {
  return {
    currentStep: 'welcome',
    completedSteps: [],
    skippedSteps: [],
    isCompleted: false,
    allowDashboardWithIncomplete: false,
    lastSavedAt: null,
    draft: {
      preferredName,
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
  };
}

export function rowToUserProfile(row: UserProfileRow): {
  profile: UserProfile;
  onboarding: OnboardingState;
} {
  const currency = (row.currency || 'INR') as CurrencyCode;
  const defaultNotifications: NotificationPreferences = {
    budgetWarnings: true,
    billReminders: true,
    goalMilestones: true,
    weeklyCalmSummary: true,
  };
  const rawNotif =
    row.notifications && typeof row.notifications === 'object'
      ? (row.notifications as Partial<NotificationPreferences>)
      : {};

  const fallbackOnb = createDefaultOnboardingState(row.preferred_name || row.full_name || '');
  const rawOnb =
    row.onboarding_state && typeof row.onboarding_state === 'object'
      ? (row.onboarding_state as Partial<OnboardingState>)
      : {};

  const onboarding: OnboardingState = {
    ...fallbackOnb,
    ...rawOnb,
    completedSteps: Array.isArray(rawOnb.completedSteps) ? rawOnb.completedSteps : [],
    skippedSteps: Array.isArray(rawOnb.skippedSteps) ? rawOnb.skippedSteps : [],
    draft: {
      ...fallbackOnb.draft,
      ...(rawOnb.draft ?? {}),
    },
  };

  const profile: UserProfile = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    preferredName: row.preferred_name,
    country: (row.country || 'IN') as CountryCode,
    currency,
    locale: row.locale || 'en-IN',
    financialPeriodStartDay: row.financial_period_start_day ?? 1,
    employmentType: row.employment_type ?? '',
    financialLiteracyLevel:
      (row.financial_literacy_level as UserProfile['financialLiteracyLevel']) || 'beginner',
    primaryChallenges: Array.isArray(row.primary_challenges)
      ? (row.primary_challenges as string[])
      : [],
    monthlySavingsTarget: parseMoneyField(row.monthly_savings_target, currency),
    existingDebtTotal: parseMoneyField(row.existing_debt_total, currency),
    monthlyDebtPayment: parseMoneyField(row.monthly_debt_payment, currency),
    themePreference: row.theme_preference === 'dark' ? 'dark' : 'light',
    reducedMotionOverride: Boolean(row.reduced_motion_override),
    notifications: {
      ...defaultNotifications,
      ...rawNotif,
    },
    consent: {
      financialDataProcessing: Boolean(row.consent_financial_processing),
      aiContextRetrieval: Boolean(row.consent_ai_context),
      statementParsing: Boolean(row.consent_statement_parsing),
      consentedAt: row.consented_at ?? null,
      consentVersion: row.consent_version || '1.0',
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };

  return { profile, onboarding };
}

export function userProfileToRow(
  profile: UserProfile,
  onboarding: OnboardingState,
): Omit<UserProfileRow, 'created_at'> {
  return {
    id: profile.id,
    email: profile.email,
    full_name: profile.fullName,
    preferred_name: profile.preferredName,
    country: profile.country,
    currency: profile.currency,
    locale: profile.locale,
    financial_period_start_day: profile.financialPeriodStartDay,
    employment_type: profile.employmentType,
    financial_literacy_level: profile.financialLiteracyLevel,
    primary_challenges: profile.primaryChallenges,
    monthly_savings_target: parseMoneyField(profile.monthlySavingsTarget, profile.currency),
    existing_debt_total: parseMoneyField(profile.existingDebtTotal, profile.currency),
    monthly_debt_payment: parseMoneyField(profile.monthlyDebtPayment, profile.currency),
    theme_preference: profile.themePreference,
    reduced_motion_override: profile.reducedMotionOverride,
    notifications: profile.notifications,
    consent_financial_processing: profile.consent.financialDataProcessing,
    consent_ai_context: profile.consent.aiContextRetrieval,
    consent_statement_parsing: profile.consent.statementParsing,
    consent_version: profile.consent.consentVersion,
    consented_at: profile.consent.consentedAt,
    onboarding_state: onboarding,
    updated_at: profile.updatedAt,
  };
}

export function rowToBankAccount(row: BankAccountRow): BankAccount {
  const currency = (row.currency || 'INR') as CurrencyCode;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    institution: row.institution ?? '',
    accountType: row.account_type as BankAccount['accountType'],
    currency,
    actualBalance: parseMoneyField(row.actual_balance, currency),
    provenance: row.provenance as BankAccount['provenance'],
    lastReconciledAt: row.last_reconciled_at,
  };
}

export function bankAccountToRow(account: BankAccount): Omit<BankAccountRow, 'created_at' | 'updated_at'> {
  return {
    id: account.id,
    user_id: account.userId,
    name: account.name,
    institution: account.institution,
    account_type: account.accountType,
    currency: account.currency,
    actual_balance: parseMoneyField(account.actualBalance, account.currency),
    provenance: account.provenance,
    last_reconciled_at: account.lastReconciledAt,
  };
}

export function rowToIncomeSource(row: IncomeSourceRow): IncomeSource {
  const currency = (row.currency || 'INR') as CurrencyCode;
  return {
    id: row.id,
    userId: row.user_id,
    name: row.name,
    amount: parseMoneyField(row.amount, currency),
    currency,
    frequency: row.frequency as IncomeFrequency,
    category: row.category,
    isActive: Boolean(row.is_active),
    provenance: row.provenance as IncomeSource['provenance'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function incomeSourceToRow(source: IncomeSource): IncomeSourceRow {
  return {
    id: source.id,
    user_id: source.userId,
    name: source.name,
    amount: parseMoneyField(source.amount, source.currency),
    currency: source.currency,
    frequency: source.frequency,
    category: source.category,
    is_active: source.isActive,
    provenance: source.provenance,
    created_at: source.createdAt,
    updated_at: source.updatedAt,
  };
}

export function rowToTransaction(row: TransactionRow): Transaction {
  const currency = (row.currency || 'INR') as CurrencyCode;
  return {
    id: row.id,
    userId: row.user_id,
    kind: row.kind as TransactionKind,
    transactionNature: (row.transaction_nature ?? 'standard') as TransactionNature,
    amount: parseMoneyField(row.amount, currency),
    currency,
    category: row.category,
    description: row.description,
    merchant: row.merchant ?? undefined,
    occurredAt: row.occurred_at,
    postedAt: row.posted_at ?? undefined,
    accountId: row.account_id ?? undefined,
    destinationAccountId: row.destination_account_id ?? undefined,
    savingsGoalId: row.savings_goal_id ?? undefined,
    originalTransactionId: row.original_transaction_id ?? undefined,
    provenance: row.provenance as Transaction['provenance'],
    statementJobId: row.statement_job_id ?? undefined,
    fingerprint: row.fingerprint ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function transactionToRow(
  tx: Transaction,
  options?: { includeExtendedColumns?: boolean },
): TransactionRow {
  const base: TransactionRow = {
    id: tx.id,
    user_id: tx.userId,
    kind: tx.kind,
    amount: parseMoneyField(tx.amount, tx.currency),
    currency: tx.currency,
    category: tx.category,
    description: tx.description,
    merchant: tx.merchant ?? null,
    occurred_at: tx.occurredAt,
    account_id: tx.accountId ?? null,
    provenance: tx.provenance,
    statement_job_id: tx.statementJobId ?? null,
    fingerprint: tx.fingerprint ?? null,
    created_at: tx.createdAt,
    updated_at: tx.updatedAt,
  };

  if (options?.includeExtendedColumns) {
    base.transaction_nature = tx.transactionNature ?? 'standard';
    base.posted_at = tx.postedAt ?? null;
    base.destination_account_id = tx.destinationAccountId ?? null;
    base.savings_goal_id = tx.savingsGoalId ?? null;
    base.original_transaction_id = tx.originalTransactionId ?? null;
  }

  return base;
}

export function rowToBudget(row: BudgetRow): Budget {
  const currency = (row.currency || 'INR') as CurrencyCode;
  return {
    id: row.id,
    userId: row.user_id,
    category: row.category,
    monthlyLimit: parseMoneyField(row.monthly_limit, currency),
    currency,
    alertThresholdPct: row.alert_threshold_pct,
    provenance: row.provenance as Budget['provenance'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function budgetToRow(budget: Budget): BudgetRow {
  return {
    id: budget.id,
    user_id: budget.userId,
    category: budget.category,
    monthly_limit: parseMoneyField(budget.monthlyLimit, budget.currency),
    currency: budget.currency,
    alert_threshold_pct: budget.alertThresholdPct,
    provenance: budget.provenance,
    created_at: budget.createdAt,
    updated_at: budget.updatedAt,
  };
}

export function rowToSavingsGoal(row: SavingsGoalRow): SavingsGoal {
  const currency = (row.currency || 'INR') as CurrencyCode;
  return {
    id: row.id,
    userId: row.user_id,
    title: row.title,
    targetAmount: parseMoneyField(row.target_amount, currency),
    currentAmount: parseMoneyField(row.current_amount, currency),
    targetDate: row.target_date,
    currency,
    provenance: row.provenance as SavingsGoal['provenance'],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function savingsGoalToRow(goal: SavingsGoal): SavingsGoalRow {
  return {
    id: goal.id,
    user_id: goal.userId,
    title: goal.title,
    target_amount: parseMoneyField(goal.targetAmount, goal.currency),
    current_amount: parseMoneyField(goal.currentAmount, goal.currency),
    target_date: goal.targetDate,
    currency: goal.currency,
    provenance: goal.provenance,
    created_at: goal.createdAt,
    updated_at: goal.updatedAt,
  };
}

export interface AiMessageRow {
  id: string;
  user_id: string;
  role: string;
  content: string;
  nemo_state: string | null;
  follow_up_suggestions: unknown;
  proposal: unknown;
  grounded_facts: unknown;
  created_at: string;
}

export interface AiActionAuditRow {
  id: string;
  user_id: string;
  action_type: string;
  payload: unknown;
  user_confirmed: boolean;
  confirmed_at: string | null;
  created_at: string;
}

export function rowToAiMessage(row: AiMessageRow): ChatMessage {
  const suggestions = Array.isArray(row.follow_up_suggestions)
    ? row.follow_up_suggestions.filter((s): s is string => typeof s === 'string')
    : undefined;
  const proposal =
    row.proposal && typeof row.proposal === 'object'
      ? (row.proposal as PendingMutationProposal)
      : undefined;
  const groundedFacts = Array.isArray(row.grounded_facts)
    ? (row.grounded_facts as Array<{
        label: string;
        value: string;
        provenance: DataProvenance;
      }>)
    : undefined;

  return {
    id: row.id,
    userId: row.user_id,
    role: row.role as ChatMessage['role'],
    content: row.content,
    nemoState: (row.nemo_state ?? undefined) as NemoState | undefined,
    followUpSuggestions: suggestions && suggestions.length > 0 ? suggestions : undefined,
    proposal,
    groundedFacts: groundedFacts && groundedFacts.length > 0 ? groundedFacts : undefined,
    createdAt: row.created_at,
  };
}

export function aiMessageToRow(msg: ChatMessage): AiMessageRow {
  return {
    id: msg.id,
    user_id: msg.userId,
    role: msg.role,
    content: msg.content,
    nemo_state: msg.nemoState ?? null,
    follow_up_suggestions: msg.followUpSuggestions ?? [],
    proposal: msg.proposal ?? null,
    grounded_facts: msg.groundedFacts ?? [],
    created_at: msg.createdAt,
  };
}

export function aiActionAuditToRow(input: {
  id: string;
  userId: string;
  actionType: string;
  payload: Record<string, unknown>;
  confirmedAt: string;
}): AiActionAuditRow {
  return {
    id: input.id,
    user_id: input.userId,
    action_type: input.actionType,
    payload: input.payload,
    user_confirmed: true,
    confirmed_at: input.confirmedAt,
    created_at: input.confirmedAt,
  };
}
