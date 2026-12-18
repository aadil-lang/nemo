export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'SGD' | 'AED' | 'AUD' | 'CAD';

export type CountryCode = 'IN' | 'US' | 'GB' | 'EU' | 'SG' | 'AE' | 'AU' | 'CA';

export type DataProvenance =
  | 'verified'      // Reconciled / verified bank statement or bank connection figure
  | 'user_entered'  // Entered directly by the user
  | 'imported'      // Extracted from uploaded PDF and confirmed by user
  | 'calculated'    // Deterministically computed from stored source records
  | 'estimated';    // Estimated due to partial/incomplete source data

export type NemoState =
  | 'idle'
  | 'happy'
  | 'thinking'
  | 'listening'
  | 'concerned'
  | 'celebrating';

export type NemoPresentation = 'compact' | 'onboarding' | 'full';

export type IncomeFrequency =
  | 'monthly'
  | 'biweekly'
  | 'weekly'
  | 'quarterly'
  | 'annual'
  | 'irregular';

export type TransactionKind = 'income' | 'expense';

export type TransactionNature =
  | 'standard'
  | 'refund'
  | 'internal_transfer'
  | 'savings_contribution'
  | 'credit_card_repayment';

export type OnboardingStepKey =
  | 'welcome'
  | 'financial_context_consent'
  | 'personal_details'
  | 'employment_income'
  | 'regular_expenses'
  | 'savings_debts'
  | 'goals_challenges'
  | 'statement_upload'
  | 'profile_review';

export type PrimaryTab = 'Home' | 'Activity' | 'Plan' | 'Nemo' | 'Profile';

export interface NotificationPreferences {
  budgetWarnings: boolean;
  billReminders: boolean;
  goalMilestones: boolean;
  weeklyCalmSummary: boolean;
}

export interface ConsentRecord {
  financialDataProcessing: boolean;
  aiContextRetrieval: boolean;
  statementParsing: boolean;
  consentedAt: string | null;
  consentVersion: string;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  preferredName: string;
  country: CountryCode;
  currency: CurrencyCode;
  locale: string;
  financialPeriodStartDay: number; // 1..28
  employmentType: string;
  financialLiteracyLevel: 'beginner' | 'intermediate' | 'confident';
  primaryChallenges: string[];
  monthlySavingsTarget: number;
  existingDebtTotal: number;
  monthlyDebtPayment: number;
  themePreference: 'light' | 'dark';
  reducedMotionOverride: boolean;
  notifications: NotificationPreferences;
  consent: ConsentRecord;
  createdAt: string;
  updatedAt: string;
}

export interface OnboardingState {
  currentStep: OnboardingStepKey;
  completedSteps: OnboardingStepKey[];
  skippedSteps: OnboardingStepKey[];
  isCompleted: boolean;
  allowDashboardWithIncomplete: boolean;
  lastSavedAt: string | null;
  draft: {
    preferredName: string;
    country: CountryCode;
    currency: CurrencyCode;
    employmentType: string;
    monthlyIncomeEstimate: string;
    incomeFrequency: IncomeFrequency;
    fixedRentOrHousing: string;
    fixedUtilitiesAndBills: string;
    existingSavingsBalance: string;
    existingDebtTotal: string;
    monthlyDebtPayment: string;
    primaryGoalTitle: string;
    primaryGoalTarget: string;
    challenges: string[];
    literacyLevel: 'beginner' | 'intermediate' | 'confident';
  };
}

export interface BankAccount {
  id: string;
  userId: string;
  name: string;
  institution: string;
  accountType: 'checking' | 'savings' | 'credit_card' | 'cash';
  currency: CurrencyCode;
  actualBalance: number;
  provenance: Extract<DataProvenance, 'verified' | 'user_entered' | 'imported'>;
  lastReconciledAt: string;
}

export interface IncomeSource {
  id: string;
  userId: string;
  name: string;
  amount: number;
  currency: CurrencyCode;
  frequency: IncomeFrequency;
  category: string;
  isActive: boolean;
  provenance: DataProvenance;
  createdAt: string;
  updatedAt: string;
}

export interface Transaction {
  id: string;
  userId: string;
  kind: TransactionKind;
  transactionNature?: TransactionNature;
  amount: number;
  currency: CurrencyCode;
  category: string;
  description: string;
  merchant?: string;
  occurredAt: string; // ISO YYYY-MM-DD (transaction date used for reporting period)
  postedAt?: string;  // ISO YYYY-MM-DD (optional bank settlement/posting date)
  accountId?: string;
  destinationAccountId?: string;
  savingsGoalId?: string;
  originalTransactionId?: string;
  provenance: DataProvenance;
  statementJobId?: string;
  fingerprint?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Budget {
  id: string;
  userId: string;
  category: string; // 'overall' for monthly overall budget or category key
  monthlyLimit: number;
  currency: CurrencyCode;
  alertThresholdPct: number; // e.g. 80
  provenance: DataProvenance;
  createdAt: string;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  title: string;
  targetAmount: number;
  currentAmount: number;
  targetDate: string; // YYYY-MM-DD
  currency: CurrencyCode;
  provenance: DataProvenance;
  createdAt: string;
  updatedAt: string;
}

export interface StatementCandidate {
  id: string;
  tempKey: string;
  occurredAt: string;
  description: string;
  merchant: string;
  amount: number;
  kind: TransactionKind;
  category: string;
  confidence: number; // 0..1
  reviewStatus: 'needs_review' | 'ready' | 'approved' | 'rejected' | 'duplicate_skipped';
  isPossibleDuplicate: boolean;
  duplicateReason?: string;
  rawLine: string;
}

export type StatementPipelineStage =
  | 'uploading'
  | 'validating'
  | 'extracting_text'
  | 'extracting_transactions'
  | 'classifying'
  | 'detecting_duplicates'
  | 'awaiting_review'
  | 'persisting'
  | 'completed'
  | 'failed';

export interface StatementJob {
  id: string;
  userId: string;
  fileName: string;
  fileSizeBytes: number;
  storagePath?: string;
  stage: StatementPipelineStage;
  progressPct: number;
  errorMessage?: string;
  candidates: StatementCandidate[];
  createdAt: string;
  updatedAt: string;
}

export type ProposedMutationType =
  | 'create_expense'
  | 'create_income'
  | 'create_budget'
  | 'create_savings_goal'
  | 'contribute_savings_goal';

export interface PendingMutationProposal {
  id: string;
  type: ProposedMutationType;
  summary: string;
  payload: Record<string, unknown>;
  status: 'pending_confirmation' | 'confirmed' | 'cancelled';
  version?: number;
}

export interface ChatMessage {
  id: string;
  userId: string;
  role: 'user' | 'nemo' | 'system';
  content: string;
  nemoState?: NemoState;
  followUpSuggestions?: string[];
  proposal?: PendingMutationProposal;
  groundedFacts?: Array<{ label: string; value: string; provenance: DataProvenance }>;
  deliveryStatus?: 'pending' | 'sent' | 'failed' | 'processing_unknown';
  deliveryError?: string;
  createdAt: string;
}

export interface AvailableToSpendBreakdown {
  availableToSpend: number;
  currentlyAvailableCash: number;
  unreceivedExpectedIncome: number;
  actualVerifiedBalance: number | null;
  expectedMonthlyIncome: number;
  recordedMonthlyIncome: number;
  recordedMonthlyExpenses: number;
  periodRefunds: number;
  periodSavingsContributions: number;
  netCashFlow: number;
  plannedCategoryBudgetsRemaining: number;
  monthlySavingsCommitment: number;
  monthlyDebtObligation: number;
  minorUnits: {
    availableToSpend: number;
    currentlyAvailableCash: number;
    unreceivedExpectedIncome: number;
    actualVerifiedBalance: number | null;
    expectedMonthlyIncome: number;
    recordedMonthlyIncome: number;
    recordedMonthlyExpenses: number;
    periodRefunds: number;
    periodSavingsContributions: number;
    netCashFlow: number;
    plannedCategoryBudgetsRemaining: number;
    monthlySavingsCommitment: number;
    monthlyDebtObligation: number;
  };
  formulaDescription: string;
  sufficiencyStatus: 'sufficient' | 'partial' | 'insufficient';
  provenance: Extract<DataProvenance, 'calculated' | 'estimated'>;
  missingInputs: string[];
}

export interface BudgetStatusItem {
  budget: Budget;
  spent: number;
  remaining: number;
  utilizationPct: number;
  status: 'healthy' | 'attention' | 'over_budget';
}

export interface FinancialInsight {
  id: string;
  title: string;
  body: string;
  tone: 'positive' | 'attention' | 'negative' | 'neutral';
  provenance: DataProvenance;
  actionLabel?: string;
  actionTarget?: PrimaryTab;
}
