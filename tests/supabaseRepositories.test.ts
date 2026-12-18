import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  bankAccountToRow,
  budgetToRow,
  createDefaultOnboardingState,
  incomeSourceToRow,
  rowToBankAccount,
  rowToBudget,
  rowToIncomeSource,
  rowToSavingsGoal,
  rowToTransaction,
  rowToUserProfile,
  savingsGoalToRow,
  transactionToRow,
  userProfileToRow,
} from '../src/services/supabase/mappers';
import {
  SupabasePersistenceError,
  deleteBankAccountRow,
  deleteBudgetRow,
  deleteIncomeSourceRow,
  deleteSavingsGoalRow,
  deleteTransactionRow,
  fetchAuthenticatedWorkspace,
  insertBankAccountRow,
  insertIncomeSourceRow,
  insertSavingsGoalRow,
  insertTransactionRow,
  insertTransactionsBatch,
  markOnboardingCompletedRow,
  updateIncomeSourceRow,
  updateSavingsGoalRow,
  updateTransactionRow,
  upsertBudgetRow,
  upsertUserProfileRow,
} from '../src/services/supabase/repositories';
import type {
  BankAccount,
  Budget,
  IncomeSource,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '../src/types/domain';
import { generateUuid, isValidUuid } from '../src/utils/uuid';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

/**
 * In-memory RLS-enforcing Supabase query builder double.
 * Enforces `to authenticated` ownership (`user_id === currentAuthUid` / `id === currentAuthUid`)
 * to test repository mapping, CRUD, error propagation, and session isolation deterministically.
 */
function createRlsFakeSupabase(options?: { failOnTable?: string }) {
  const db: Record<string, Array<Record<string, unknown>>> = {
    user_profiles: [],
    bank_accounts: [],
    income_sources: [],
    transactions: [],
    budgets: [],
    savings_goals: [],
  };
  let activeUid: string | null = USER_A;

  const client = {
    setAuthUser(uid: string | null) {
      activeUid = uid;
    },
    from(table: string) {
      const filters: Array<{ col: string; val: unknown }> = [];
      let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
      let payload: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
      let onConflictCols: string[] = [];
      let returnRows = false;
      let expectSingle: 'single' | 'maybeSingle' | null = null;

      const exec = async (): Promise<{
        data: unknown;
        error: { message: string; code?: string } | null;
      }> => {
        if (options?.failOnTable === table) {
          return { data: null, error: { message: `Simulated network failure on ${table}`, code: '500' } };
        }
        if (!activeUid) {
          return { data: null, error: { message: 'JWT missing or expired', code: '401' } };
        }

        const ownerCol = table === 'user_profiles' ? 'id' : 'user_id';
        const rows = db[table] ?? [];

        const matchesFilters = (r: Record<string, unknown>) =>
          r[ownerCol] === activeUid &&
          filters.every((f) => r[f.col] === f.val);

        if (op === 'select') {
          const out = rows.filter(matchesFilters).map((r) => ({ ...r }));
          if (expectSingle === 'maybeSingle') return { data: out[0] ?? null, error: null };
          if (expectSingle === 'single') {
            return out[0]
              ? { data: out[0], error: null }
              : { data: null, error: { message: 'Row not found', code: 'PGRST116' } };
          }
          return { data: out, error: null };
        }

        if (op === 'insert') {
          const list = Array.isArray(payload) ? payload : [payload!];
          for (const item of list) {
            if (item[ownerCol] !== activeUid) {
              return { data: null, error: { message: 'new row violates row-level security policy', code: '42501' } };
            }
          }
          const stored = list.map((item) => ({
            ...item,
            created_at: item.created_at ?? new Date().toISOString(),
            updated_at: item.updated_at ?? new Date().toISOString(),
          }));
          db[table].push(...stored);
          if (!returnRows) return { data: null, error: null };
          return expectSingle === 'single'
            ? { data: { ...stored[0] }, error: null }
            : { data: stored.map((s) => ({ ...s })), error: null };
        }

        if (op === 'upsert') {
          const item = payload as Record<string, unknown>;
          if (item[ownerCol] !== activeUid) {
            return { data: null, error: { message: 'new row violates row-level security policy', code: '42501' } };
          }
          const idx = rows.findIndex((r) =>
            onConflictCols.every((c) => r[c] === item[c]),
          );
          if (idx >= 0) {
            rows[idx] = { ...rows[idx], ...item };
          } else {
            rows.push({
              created_at: new Date().toISOString(),
              ...item,
            });
          }
          const saved = idx >= 0 ? rows[idx] : rows[rows.length - 1];
          return returnRows
            ? { data: { ...saved }, error: null }
            : { data: null, error: null };
        }

        if (op === 'update') {
          const patch = payload as Record<string, unknown>;
          const updated: Record<string, unknown>[] = [];
          for (let i = 0; i < rows.length; i++) {
            if (matchesFilters(rows[i])) {
              rows[i] = { ...rows[i], ...patch };
              updated.push({ ...rows[i] });
            }
          }
          if (expectSingle === 'single' && updated.length === 0) {
            return { data: null, error: { message: 'Row not found or RLS denied', code: 'PGRST116' } };
          }
          return returnRows
            ? { data: expectSingle === 'single' ? updated[0] : updated, error: null }
            : { data: null, error: null };
        }

        if (op === 'delete') {
          const deleted = rows.filter(matchesFilters).map((r) => ({ ...r }));
          db[table] = rows.filter((r) => !matchesFilters(r));
          return returnRows
            ? { data: deleted, error: null }
            : { data: null, error: null };
        }

        return { data: null, error: null };
      };

      const builder = {
        select() {
          returnRows = true;
          return builder;
        },
        insert(data: Record<string, unknown> | Array<Record<string, unknown>>) {
          op = 'insert';
          payload = data;
          return builder;
        },
        upsert(data: Record<string, unknown>, opts?: { onConflict?: string }) {
          op = 'upsert';
          payload = data;
          onConflictCols = (opts?.onConflict ?? 'id').split(',').map((s) => s.trim());
          return builder;
        },
        update(data: Record<string, unknown>) {
          op = 'update';
          payload = data;
          return builder;
        },
        delete() {
          op = 'delete';
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ col, val });
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        maybeSingle() {
          expectSingle = 'maybeSingle';
          return exec();
        },
        single() {
          expectSingle = 'single';
          return exec();
        },
        then<TResult1 = unknown, TResult2 = never>(
          onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null,
          onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
        ) {
          return exec().then(onfulfilled, onrejected);
        },
      };

      return builder;
    },
  };

  return {
    db,
    client: client as unknown as SupabaseClient & { setAuthUser: (uid: string | null) => void },
  };
}

test('UUID generator produces valid RFC-4122 UUIDs compatible with Postgres uuid columns', () => {
  const id = generateUuid();
  assert.equal(isValidUuid(id), true);
  assert.equal(isValidUuid('tx-12345'), false);
});

test('Domain <-> Supabase row mappers map exact real table columns without loss', () => {
  const profile: UserProfile = {
    id: USER_A,
    email: 'a@example.com',
    fullName: 'Asha',
    preferredName: 'Asha',
    country: 'IN',
    currency: 'INR',
    locale: 'en-IN',
    financialPeriodStartDay: 5,
    employmentType: 'Salaried',
    financialLiteracyLevel: 'intermediate',
    primaryChallenges: ['Budgets'],
    monthlySavingsTarget: 12500.5,
    existingDebtTotal: 50000,
    monthlyDebtPayment: 4200.25,
    themePreference: 'light',
    reducedMotionOverride: true,
    notifications: {
      budgetWarnings: true,
      billReminders: false,
      goalMilestones: true,
      weeklyCalmSummary: false,
    },
    consent: {
      financialDataProcessing: true,
      aiContextRetrieval: true,
      statementParsing: false,
      consentedAt: '2026-12-01T00:00:00Z',
      consentVersion: '1.0',
    },
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  const onb = createDefaultOnboardingState('Asha');
  const profRow = userProfileToRow(profile, onb);
  assert.equal(profRow.financial_period_start_day, 5);
  assert.equal(profRow.monthly_savings_target, 12500.5);
  const roundProfile = rowToUserProfile({ ...profRow, created_at: profile.createdAt });
  assert.deepEqual(roundProfile.profile.notifications, profile.notifications);
  assert.equal(roundProfile.profile.monthlyDebtPayment, 4200.25);

  const account: BankAccount = {
    id: generateUuid(),
    userId: USER_A,
    name: 'HDFC Savings',
    institution: 'HDFC',
    accountType: 'savings',
    currency: 'INR',
    actualBalance: 98765.43,
    provenance: 'user_entered',
    lastReconciledAt: '2026-12-10T00:00:00Z',
  };
  const accRow = bankAccountToRow(account);
  assert.equal(accRow.actual_balance, 98765.43);
  assert.equal(rowToBankAccount(accRow).actualBalance, 98765.43);

  const inc: IncomeSource = {
    id: generateUuid(),
    userId: USER_A,
    name: 'Salary',
    amount: 75000,
    currency: 'INR',
    frequency: 'monthly',
    category: 'Salary',
    isActive: true,
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  assert.equal(rowToIncomeSource(incomeSourceToRow(inc)).amount, 75000);

  const tx: Transaction = {
    id: generateUuid(),
    userId: USER_A,
    kind: 'expense',
    transactionNature: 'standard',
    amount: 349.75,
    currency: 'INR',
    category: 'Dining & Chai',
    description: 'Coffee',
    occurredAt: '2026-12-12',
    provenance: 'user_entered',
    createdAt: '2026-12-12T00:00:00Z',
    updatedAt: '2026-12-12T00:00:00Z',
  };
  const txRow001 = transactionToRow(tx);
  assert.equal('transaction_nature' in txRow001, false);
  assert.equal(rowToTransaction(txRow001).transactionNature, 'standard');

  const budget: Budget = {
    id: generateUuid(),
    userId: USER_A,
    category: 'Groceries & Kirana',
    monthlyLimit: 15000,
    currency: 'INR',
    alertThresholdPct: 80,
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  assert.equal(rowToBudget(budgetToRow(budget)).monthlyLimit, 15000);

  const goal: SavingsGoal = {
    id: generateUuid(),
    userId: USER_A,
    title: 'Emergency',
    targetAmount: 100000,
    currentAmount: 25000,
    targetDate: '2027-06-01',
    currency: 'INR',
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  };
  assert.equal(rowToSavingsGoal(savingsGoalToRow(goal)).currentAmount, 25000);
});

test('Scoped Supabase repositories enforce CRUD, user isolation across account switches, and visible errors', async () => {
  const { client } = createRlsFakeSupabase();

  // 1. User A hydrates initial workspace and creates records across all tables
  const wsA = await fetchAuthenticatedWorkspace(client, USER_A, 'a@example.com', 'User A');
  assert.equal(wsA.profile.id, USER_A);

  await upsertUserProfileRow(client, { ...wsA.profile, monthlySavingsTarget: 5000 }, wsA.onboarding);

  const accA = await insertBankAccountRow(client, {
    id: generateUuid(),
    userId: USER_A,
    name: 'Checking',
    institution: 'SBI',
    accountType: 'checking',
    currency: 'INR',
    actualBalance: 25000,
    provenance: 'user_entered',
    lastReconciledAt: '2026-12-10T00:00:00Z',
  });

  const incA = await insertIncomeSourceRow(client, {
    id: generateUuid(),
    userId: USER_A,
    name: 'Salary',
    amount: 60000,
    currency: 'INR',
    frequency: 'monthly',
    category: 'Salary',
    isActive: true,
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });
  await updateIncomeSourceRow(client, USER_A, { ...incA, amount: 65000 });

  const txA = await insertTransactionRow(client, {
    id: generateUuid(),
    userId: USER_A,
    kind: 'expense',
    transactionNature: 'standard',
    amount: 1200,
    currency: 'INR',
    category: 'Groceries & Kirana',
    description: 'Market',
    occurredAt: '2026-12-12',
    provenance: 'user_entered',
    createdAt: '2026-12-12T00:00:00Z',
    updatedAt: '2026-12-12T00:00:00Z',
  });
  await updateTransactionRow(client, USER_A, { ...txA, amount: 1350 });

  const budA = await upsertBudgetRow(client, {
    id: generateUuid(),
    userId: USER_A,
    category: 'Groceries & Kirana',
    monthlyLimit: 10000,
    currency: 'INR',
    alertThresholdPct: 80,
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });

  const goalA = await insertSavingsGoalRow(client, {
    id: generateUuid(),
    userId: USER_A,
    title: 'Buffer',
    targetAmount: 50000,
    currentAmount: 10000,
    targetDate: '2027-06-01',
    currency: 'INR',
    provenance: 'user_entered',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  });
  await updateSavingsGoalRow(client, USER_A, { ...goalA, currentAmount: 15000 });

  // 2. Switch auth context to User B: User B sees zero of User A's records and cannot mutate them
  client.setAuthUser(USER_B);
  const wsB = await fetchAuthenticatedWorkspace(client, USER_B, 'b@example.com', 'User B');
  assert.equal(wsB.accounts.length, 0);
  assert.equal(wsB.incomeSources.length, 0);
  assert.equal(wsB.transactions.length, 0);
  assert.equal(wsB.budgets.length, 0);
  assert.equal(wsB.savingsGoals.length, 0);

  await assert.rejects(
    () => updateTransactionRow(client, USER_B, { ...txA, amount: 99999 }),
    (e) => e instanceof SupabasePersistenceError,
  );
  const delForeignTx = await deleteTransactionRow(client, USER_B, txA.id);
  assert.equal(delForeignTx.status, 'not_found_or_inaccessible');
  const delForeignBud = await deleteBudgetRow(client, USER_B, budA.id);
  assert.equal(delForeignBud.status, 'not_found_or_inaccessible');
  const delForeignAcc = await deleteBankAccountRow(client, USER_B, accA.id);
  assert.equal(delForeignAcc.status, 'not_found_or_inaccessible');
  const delForeignInc = await deleteIncomeSourceRow(client, USER_B, incA.id);
  assert.equal(delForeignInc.status, 'not_found_or_inaccessible');
  const delForeignGoal = await deleteSavingsGoalRow(client, USER_B, goalA.id);
  assert.equal(delForeignGoal.status, 'not_found_or_inaccessible');

  // 3. Switch back to User A: User A's data is untouched and own delete succeeds
  client.setAuthUser(USER_A);
  const reloadedA = await fetchAuthenticatedWorkspace(client, USER_A, 'a@example.com');
  assert.equal(reloadedA.transactions[0].amount, 1350);
  assert.equal(reloadedA.incomeSources[0].amount, 65000);
  assert.equal(reloadedA.savingsGoals[0].currentAmount, 15000);
  assert.equal(reloadedA.budgets[0].monthlyLimit, 10000);

  const missingDelete = await deleteTransactionRow(client, USER_A, generateUuid());
  assert.equal(missingDelete.status, 'not_found_or_inaccessible');

  // When DB returns explicit 42501 RLS violation, status is 'rls_denied'
  const rlsDeniedClient = {
    from: () => ({
      delete: () => ({
        eq: () => ({
          eq: () => ({
            select: async () => ({
              data: null,
              error: { message: 'new row violates row-level security policy', code: '42501' },
            }),
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  const explicitDenied = await deleteTransactionRow(rlsDeniedClient, USER_A, txA.id);
  assert.equal(explicitDenied.status, 'rls_denied');

  const ownDelete = await deleteTransactionRow(client, USER_A, txA.id);
  assert.equal(ownDelete.status, 'deleted');
  assert.equal(ownDelete.deletedId, txA.id);

  // 4. Verify failure propagation & migration-003 batch error translation
  const failing = createRlsFakeSupabase({ failOnTable: 'transactions' });
  await assert.rejects(
    () => fetchAuthenticatedWorkspace(failing.client, USER_A, 'a@example.com'),
    (e) => e instanceof SupabasePersistenceError && e.entity === 'transactions',
  );

  const missing003Client = {
    from: () => ({
      insert: () => ({
        select: async () => ({
          data: null,
          error: { message: 'column transaction_nature does not exist', code: 'PGRST204' },
        }),
      }),
    }),
  } as unknown as SupabaseClient;

  await assert.rejects(
    () =>
      insertTransactionsBatch(missing003Client, [
        {
          id: generateUuid(),
          userId: USER_A,
          kind: 'income',
          transactionNature: 'refund',
          amount: 100,
          currency: 'INR',
          category: 'Shopping',
          description: 'Refund',
          occurredAt: '2026-12-12',
          provenance: 'user_entered',
          createdAt: '2026-12-12T00:00:00Z',
          updatedAt: '2026-12-12T00:00:00Z',
        },
      ]),
    (e) =>
      e instanceof SupabasePersistenceError &&
      e.kind === 'migration_required' &&
      e.message.includes('003_financial_domain_rules.sql'),
  );
});

test('markOnboardingCompletedRow persists only completion fields and remains RLS-scoped', async () => {
  const { client, db } = createRlsFakeSupabase();
  const workspace = await fetchAuthenticatedWorkspace(client, USER_A, 'a@example.com', 'User A');
  const originalOnboarding = {
    ...workspace.onboarding,
    conversational: { stage: 'review', pendingClarification: 'income' },
  };
  await upsertUserProfileRow(client, workspace.profile, originalOnboarding);

  const completedAt = '2026-12-18T12:00:00.000Z';
  await markOnboardingCompletedRow(client, USER_A, completedAt);
  const stored = db.user_profiles[0].onboarding_state as Record<string, unknown>;
  assert.equal(stored.isCompleted, true);
  assert.equal(stored.allowDashboardWithIncomplete, true);
  assert.equal(stored.lastSavedAt, completedAt);
  assert.deepEqual(stored.conversational, originalOnboarding.conversational);

  client.setAuthUser(USER_B);
  await assert.rejects(
    () => markOnboardingCompletedRow(client, USER_A, completedAt),
    (error) => error instanceof SupabasePersistenceError && error.kind === 'not_found',
  );
});
