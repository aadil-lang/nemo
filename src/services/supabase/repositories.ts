import { SupabaseClient } from '@supabase/supabase-js';
import {
  BankAccount,
  Budget,
  ChatMessage,
  IncomeSource,
  OnboardingState,
  PendingMutationProposal,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '../../types/domain';
import {
  AiMessageRow,
  BankAccountRow,
  BudgetRow,
  IncomeSourceRow,
  SavingsGoalRow,
  TransactionRow,
  UserProfileRow,
  aiActionAuditToRow,
  aiMessageToRow,
  bankAccountToRow,
  budgetToRow,
  createDefaultOnboardingState,
  incomeSourceToRow,
  rowToAiMessage,
  rowToBankAccount,
  rowToBudget,
  rowToIncomeSource,
  rowToSavingsGoal,
  rowToTransaction,
  rowToUserProfile,
  savingsGoalToRow,
  transactionToRow,
  userProfileToRow,
} from './mappers';

export type PersistenceErrorKind =
  | 'rls_denied'
  | 'not_found'
  | 'migration_required'
  | 'database_error';

export class SupabasePersistenceError extends Error {
  readonly code?: string;
  readonly entity: string;
  readonly kind: PersistenceErrorKind;

  constructor(
    entity: string,
    message: string,
    code?: string,
    kind: PersistenceErrorKind = 'database_error',
  ) {
    super(message);
    this.name = 'SupabasePersistenceError';
    this.entity = entity;
    this.code = code;
    this.kind = kind;
  }
}

export interface DeleteResult {
  status: 'deleted' | 'rls_denied' | 'not_found_or_inaccessible';
  deletedId: string | null;
}

export interface HydratedSupabaseWorkspace {
  profile: UserProfile;
  onboarding: OnboardingState;
  accounts: BankAccount[];
  incomeSources: IncomeSource[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  chatMessages?: ChatMessage[];
}

function buildInitialProfile(
  userId: string,
  email: string,
  preferredName = '',
): { profile: UserProfile; onboarding: OnboardingState } {
  const now = new Date().toISOString();
  const displayName = preferredName || email.split('@')[0] || 'Friend';
  return {
    profile: {
      id: userId,
      email,
      fullName: displayName,
      preferredName: displayName,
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
    onboarding: createDefaultOnboardingState(displayName),
  };
}

function assertNoError(
  entity: string,
  error: { message: string; code?: string } | null,
): void {
  if (error) {
    const kind: PersistenceErrorKind =
      error.code === '42501'
        ? 'rls_denied'
        : error.code === 'PGRST116'
          ? 'not_found'
          : 'database_error';
    throw new SupabasePersistenceError(entity, error.message, error.code, kind);
  }
}

function isMissingMigration003Error(error: { code?: string } | null): boolean {
  return Boolean(error && (error.code === 'PGRST204' || error.code === '42703'));
}

function isMissingAtomicRpcError(error: { code?: string } | null): boolean {
  return Boolean(error && (error.code === 'PGRST202' || error.code === '42883'));
}

async function executeScopedDelete(
  supabase: SupabaseClient,
  table: string,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  const { data, error } = await supabase
    .from(table)
    .delete()
    .eq('id', id)
    .eq('user_id', userId)
    .select('id');

  if (error) {
    if (error.code === '42501') {
      return { status: 'rls_denied', deletedId: null };
    }
    assertNoError(table, error);
  }

  const rows = Array.isArray(data) ? (data as Array<{ id?: string }>) : [];
  if (rows.length > 0) {
    return { status: 'deleted', deletedId: rows[0].id ?? id };
  }

  // Zero rows deleted with user_id filter: perform a read-only probe (never a second DELETE)
  // to distinguish true database errors / explicit RLS denials from missing/invisible records.
  const probe = await supabase
    .from(table)
    .select('id, user_id')
    .eq('id', id)
    .maybeSingle();

  if (probe.error) {
    if (probe.error.code === '42501') {
      return { status: 'rls_denied', deletedId: null };
    }
    assertNoError(table, probe.error);
  }

  if (probe.data && (probe.data as { user_id?: string }).user_id !== userId) {
    return { status: 'rls_denied', deletedId: null };
  }

  // Under PostgreSQL RLS, 0 rows from both DELETE and SELECT probe cannot
  // distinguish between a nonexistent ID and a row hidden by another user's policy.
  return { status: 'not_found_or_inaccessible', deletedId: null };
}

export async function fetchAuthenticatedWorkspace(
  supabase: SupabaseClient,
  userId: string,
  email: string,
  fallbackName = '',
): Promise<HydratedSupabaseWorkspace> {
  const [
    profileRes,
    accountsRes,
    incomeRes,
    txRes,
    budgetsRes,
    goalsRes,
    messagesRes,
  ] = await Promise.all([
    supabase.from('user_profiles').select('*').eq('id', userId).maybeSingle(),
    supabase
      .from('bank_accounts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('income_sources')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('transactions')
      .select('*')
      .eq('user_id', userId)
      .order('occurred_at', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('budgets')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    supabase
      .from('savings_goals')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('ai_messages')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);

  assertNoError('user_profiles', profileRes.error);
  assertNoError('bank_accounts', accountsRes.error);
  assertNoError('income_sources', incomeRes.error);
  assertNoError('transactions', txRes.error);
  assertNoError('budgets', budgetsRes.error);
  assertNoError('savings_goals', goalsRes.error);
  assertNoError('ai_messages', messagesRes.error);

  let profile: UserProfile;
  let onboarding: OnboardingState;

  if (profileRes.data) {
    const mapped = rowToUserProfile(profileRes.data as UserProfileRow);
    profile = mapped.profile;
    onboarding = mapped.onboarding;
  } else {
    const initial = buildInitialProfile(userId, email, fallbackName);
    const { data: inserted, error: insertErr } = await supabase
      .from('user_profiles')
      .insert({
        ...userProfileToRow(initial.profile, initial.onboarding),
        created_at: initial.profile.createdAt,
      })
      .select('*')
      .single();

    assertNoError('user_profiles', insertErr);
    const mapped = rowToUserProfile(inserted as UserProfileRow);
    profile = mapped.profile;
    onboarding = mapped.onboarding;
  }

  // Fetch latest 50 descending and reverse for chronological display
  const chronologicalMessages = ((messagesRes.data ?? []) as AiMessageRow[])
    .reverse()
    .map(rowToAiMessage);

  return {
    profile,
    onboarding,
    accounts: ((accountsRes.data ?? []) as BankAccountRow[]).map(rowToBankAccount),
    incomeSources: ((incomeRes.data ?? []) as IncomeSourceRow[]).map(rowToIncomeSource),
    transactions: ((txRes.data ?? []) as TransactionRow[]).map(rowToTransaction),
    budgets: ((budgetsRes.data ?? []) as BudgetRow[]).map(rowToBudget),
    savingsGoals: ((goalsRes.data ?? []) as SavingsGoalRow[]).map(rowToSavingsGoal),
    chatMessages: chronologicalMessages,
  };
}

export async function insertAiMessageRow(
  supabase: SupabaseClient,
  msg: ChatMessage,
): Promise<ChatMessage> {
  const row = aiMessageToRow(msg);
  const { data, error } = await supabase
    .from('ai_messages')
    .upsert(row, { onConflict: 'id', ignoreDuplicates: true })
    .select('*')
    .maybeSingle();

  assertNoError('ai_messages', error);
  return data ? rowToAiMessage(data as AiMessageRow) : msg;
}

export async function updateAiMessageProposalRow(
  supabase: SupabaseClient,
  userId: string,
  messageId: string,
  proposal: PendingMutationProposal,
): Promise<void> {
  const { error } = await supabase
    .from('ai_messages')
    .update({ proposal })
    .eq('id', messageId)
    .eq('user_id', userId);

  assertNoError('ai_messages', error);
}

export async function deleteUserAiMessages(
  supabase: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await supabase
    .from('ai_messages')
    .delete()
    .eq('user_id', userId);

  assertNoError('ai_messages', error);
}

export async function insertAiActionAuditRow(
  supabase: SupabaseClient,
  input: {
    id: string;
    userId: string;
    actionType: string;
    payload: Record<string, unknown>;
    confirmedAt: string;
  },
): Promise<void> {
  const row = aiActionAuditToRow(input);
  const { error } = await supabase
    .from('ai_action_audit')
    .upsert(row, { onConflict: 'id', ignoreDuplicates: true });

  assertNoError('ai_action_audit', error);
}

export interface ConfirmProposalRpcResult {
  outcome: 'confirmed' | 'already_confirmed';
  proposalId: string;
  proposalVersion: number;
  actionType: string;
  resultEntityId?: string;
  auditId?: string;
  transaction?: Transaction;
  budget?: Budget;
  savingsGoal?: SavingsGoal;
}

export async function confirmProposalAtomicRpc(
  supabase: SupabaseClient,
  params: {
    messageId: string;
    proposalId: string;
    expectedVersion?: number;
  },
): Promise<ConfirmProposalRpcResult> {
  const { data, error } = await supabase.rpc('nemo_confirm_proposal_atomic', {
    p_message_id: params.messageId,
    p_proposal_id: params.proposalId,
    p_expected_version: params.expectedVersion ?? 1,
  });

  if (error) {
    assertNoError('ai_messages', error);
  }

  const raw = (data ?? {}) as {
    outcome?: string;
    proposalId?: string;
    proposalVersion?: number;
    actionType?: string;
    resultEntityId?: string;
    auditId?: string;
    result?: {
      transaction?: TransactionRow;
      budget?: BudgetRow;
      savingsGoal?: SavingsGoalRow;
    };
  };

  return {
    outcome: raw.outcome === 'already_confirmed' ? 'already_confirmed' : 'confirmed',
    proposalId: raw.proposalId ?? params.proposalId,
    proposalVersion: Number(raw.proposalVersion ?? params.expectedVersion ?? 1),
    actionType: raw.actionType ?? '',
    resultEntityId: raw.resultEntityId,
    auditId: raw.auditId,
    transaction: raw.result?.transaction ? rowToTransaction(raw.result.transaction) : undefined,
    budget: raw.result?.budget ? rowToBudget(raw.result.budget) : undefined,
    savingsGoal: raw.result?.savingsGoal ? rowToSavingsGoal(raw.result.savingsGoal) : undefined,
  };
}

export async function upsertUserProfileRow(
  supabase: SupabaseClient,
  profile: UserProfile,
  onboarding: OnboardingState,
): Promise<void> {
  const row = userProfileToRow(profile, onboarding);
  const { error } = await supabase
    .from('user_profiles')
    .upsert(row, { onConflict: 'id' });
  assertNoError('user_profiles', error);
}

export async function markOnboardingCompletedRow(
  supabase: SupabaseClient,
  userId: string,
  completedAt: string,
): Promise<void> {
  const { data, error: lookupError } = await supabase
    .from('user_profiles')
    .select('onboarding_state')
    .eq('id', userId)
    .maybeSingle();
  assertNoError('user_profiles', lookupError);
  if (!data) throw new SupabasePersistenceError('user_profiles', 'Authenticated profile was not found.', 'PGRST116', 'not_found');
  const current = data.onboarding_state && typeof data.onboarding_state === 'object' && !Array.isArray(data.onboarding_state)
    ? data.onboarding_state as Record<string, unknown>
    : {};
  const next = {
    ...current,
    isCompleted: true,
    allowDashboardWithIncomplete: true,
    lastSavedAt: completedAt,
  };
  const { error } = await supabase
    .from('user_profiles')
    .update({ onboarding_state: next, updated_at: completedAt })
    .eq('id', userId);
  assertNoError('user_profiles', error);
}

export async function insertBankAccountRow(
  supabase: SupabaseClient,
  account: BankAccount,
): Promise<BankAccount> {
  const { data, error } = await supabase
    .from('bank_accounts')
    .insert(bankAccountToRow(account))
    .select('*')
    .single();
  assertNoError('bank_accounts', error);
  return rowToBankAccount(data as BankAccountRow);
}

export async function updateBankAccountRow(
  supabase: SupabaseClient,
  userId: string,
  account: BankAccount,
): Promise<BankAccount> {
  const row = bankAccountToRow(account);
  const { data, error } = await supabase
    .from('bank_accounts')
    .update({
      name: row.name,
      institution: row.institution,
      account_type: row.account_type,
      currency: row.currency,
      actual_balance: row.actual_balance,
      provenance: row.provenance,
      last_reconciled_at: row.last_reconciled_at,
      updated_at: new Date().toISOString(),
    })
    .eq('id', account.id)
    .eq('user_id', userId)
    .select('*')
    .single();
  assertNoError('bank_accounts', error);
  return rowToBankAccount(data as BankAccountRow);
}

export async function deleteBankAccountRow(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return executeScopedDelete(supabase, 'bank_accounts', userId, id);
}

export async function insertIncomeSourceRow(
  supabase: SupabaseClient,
  source: IncomeSource,
): Promise<IncomeSource> {
  const { data, error } = await supabase
    .from('income_sources')
    .insert(incomeSourceToRow(source))
    .select('*')
    .single();
  assertNoError('income_sources', error);
  return rowToIncomeSource(data as IncomeSourceRow);
}

export async function updateIncomeSourceRow(
  supabase: SupabaseClient,
  userId: string,
  source: IncomeSource,
): Promise<IncomeSource> {
  const row = incomeSourceToRow(source);
  const { data, error } = await supabase
    .from('income_sources')
    .update({
      name: row.name,
      amount: row.amount,
      currency: row.currency,
      frequency: row.frequency,
      category: row.category,
      is_active: row.is_active,
      provenance: row.provenance,
      updated_at: row.updated_at,
    })
    .eq('id', source.id)
    .eq('user_id', userId)
    .select('*')
    .single();
  assertNoError('income_sources', error);
  return rowToIncomeSource(data as IncomeSourceRow);
}

export async function deleteIncomeSourceRow(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return executeScopedDelete(supabase, 'income_sources', userId, id);
}

function usesExtendedTransactionColumns(tx: Transaction): boolean {
  return (
    (tx.transactionNature !== undefined && tx.transactionNature !== 'standard') ||
    Boolean(tx.postedAt) ||
    Boolean(tx.destinationAccountId) ||
    Boolean(tx.savingsGoalId) ||
    Boolean(tx.originalTransactionId)
  );
}

export async function insertTransactionRow(
  supabase: SupabaseClient,
  tx: Transaction,
): Promise<Transaction> {
  const extended = usesExtendedTransactionColumns(tx);
  const { data, error } = await supabase
    .from('transactions')
    .insert(transactionToRow(tx, { includeExtendedColumns: extended }))
    .select('*')
    .single();

  if (extended && isMissingMigration003Error(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Extended transaction fields require deploying additive migration 003_financial_domain_rules.sql.',
      error?.code,
      'migration_required',
    );
  }
  assertNoError('transactions', error);
  return rowToTransaction(data as TransactionRow);
}

export async function insertTransactionsBatch(
  supabase: SupabaseClient,
  txs: Transaction[],
): Promise<Transaction[]> {
  if (txs.length === 0) return [];
  const extended = txs.some(usesExtendedTransactionColumns);
  const rows = txs.map((tx) => transactionToRow(tx, { includeExtendedColumns: extended }));
  const { data, error } = await supabase
    .from('transactions')
    .insert(rows)
    .select('*');

  if (extended && isMissingMigration003Error(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Extended transaction fields require deploying additive migration 003_financial_domain_rules.sql.',
      error?.code,
      'migration_required',
    );
  }
  assertNoError('transactions', error);
  return ((data ?? []) as TransactionRow[]).map(rowToTransaction);
}

export async function updateTransactionRow(
  supabase: SupabaseClient,
  userId: string,
  tx: Transaction,
): Promise<Transaction> {
  const extended = usesExtendedTransactionColumns(tx);
  const row = transactionToRow(tx, { includeExtendedColumns: extended });
  const updatePayload: Partial<TransactionRow> = {
    kind: row.kind,
    amount: row.amount,
    currency: row.currency,
    category: row.category,
    description: row.description,
    merchant: row.merchant,
    occurred_at: row.occurred_at,
    account_id: row.account_id,
    provenance: row.provenance,
    fingerprint: row.fingerprint,
    updated_at: row.updated_at,
  };
  if (extended) {
    updatePayload.transaction_nature = row.transaction_nature;
    updatePayload.posted_at = row.posted_at;
    updatePayload.destination_account_id = row.destination_account_id;
    updatePayload.savings_goal_id = row.savings_goal_id;
    updatePayload.original_transaction_id = row.original_transaction_id;
  }

  const { data, error } = await supabase
    .from('transactions')
    .update(updatePayload)
    .eq('id', tx.id)
    .eq('user_id', userId)
    .select('*')
    .single();

  if (extended && isMissingMigration003Error(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Extended transaction fields require deploying additive migration 003_financial_domain_rules.sql.',
      error?.code,
      'migration_required',
    );
  }
  assertNoError('transactions', error);
  return rowToTransaction(data as TransactionRow);
}

export async function deleteTransactionRow(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return executeScopedDelete(supabase, 'transactions', userId, id);
}

export async function addTransactionAtomicRpc(
  supabase: SupabaseClient,
  tx: Transaction,
): Promise<Transaction> {
  const payload = transactionToRow(tx, { includeExtendedColumns: true });
  const { data, error } = await supabase.rpc('nemo_add_transaction_atomic', {
    p_tx: payload,
  });
  if (isMissingAtomicRpcError(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Atomic financial RPCs require deploying 005_atomic_financial_rpcs.sql.',
      error?.code,
      'migration_required',
    );
  }
  assertNoError('transactions', error);
  return rowToTransaction(data as TransactionRow);
}

export async function updateTransactionAtomicRpc(
  supabase: SupabaseClient,
  _userId: string,
  tx: Transaction,
): Promise<Transaction> {
  const payload = transactionToRow(tx, { includeExtendedColumns: true });
  const { data, error } = await supabase.rpc('nemo_update_transaction_atomic', {
    p_tx_id: tx.id,
    p_tx: payload,
  });
  if (isMissingAtomicRpcError(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Atomic financial RPCs require deploying 005_atomic_financial_rpcs.sql.',
      error?.code,
      'migration_required',
    );
  }
  assertNoError('transactions', error);
  return rowToTransaction(data as TransactionRow);
}

export async function deleteTransactionAtomicRpc(
  supabase: SupabaseClient,
  _userId: string,
  id: string,
): Promise<DeleteResult> {
  const { data, error } = await supabase.rpc('nemo_delete_transaction_atomic', {
    p_tx_id: id,
  });
  if (isMissingAtomicRpcError(error)) {
    throw new SupabasePersistenceError(
      'transactions',
      'Atomic financial RPCs require deploying 005_atomic_financial_rpcs.sql.',
      error?.code,
      'migration_required',
    );
  }
  if (error) {
    if (error.code === '42501') {
      return { status: 'rls_denied', deletedId: null };
    }
    assertNoError('transactions', error);
  }
  const result = (data ?? {}) as Partial<DeleteResult>;
  return {
    status: result.status ?? 'not_found_or_inaccessible',
    deletedId: result.deletedId ?? null,
  };
}

export async function upsertBudgetRow(
  supabase: SupabaseClient,
  budget: Budget,
): Promise<Budget> {
  const row = budgetToRow(budget);
  const { data, error } = await supabase
    .from('budgets')
    .upsert(row, { onConflict: 'user_id,category' })
    .select('*')
    .single();
  assertNoError('budgets', error);
  return rowToBudget(data as BudgetRow);
}

export async function deleteBudgetRow(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return executeScopedDelete(supabase, 'budgets', userId, id);
}

export async function insertSavingsGoalRow(
  supabase: SupabaseClient,
  goal: SavingsGoal,
): Promise<SavingsGoal> {
  const { data, error } = await supabase
    .from('savings_goals')
    .insert(savingsGoalToRow(goal))
    .select('*')
    .single();
  assertNoError('savings_goals', error);
  return rowToSavingsGoal(data as SavingsGoalRow);
}

export async function updateSavingsGoalRow(
  supabase: SupabaseClient,
  userId: string,
  goal: SavingsGoal,
): Promise<SavingsGoal> {
  const row = savingsGoalToRow(goal);
  const { data, error } = await supabase
    .from('savings_goals')
    .update({
      title: row.title,
      target_amount: row.target_amount,
      current_amount: row.current_amount,
      target_date: row.target_date,
      currency: row.currency,
      provenance: row.provenance,
      updated_at: row.updated_at,
    })
    .eq('id', goal.id)
    .eq('user_id', userId)
    .select('*')
    .single();
  assertNoError('savings_goals', error);
  return rowToSavingsGoal(data as SavingsGoalRow);
}

export async function deleteSavingsGoalRow(
  supabase: SupabaseClient,
  userId: string,
  id: string,
): Promise<DeleteResult> {
  return executeScopedDelete(supabase, 'savings_goals', userId, id);
}
