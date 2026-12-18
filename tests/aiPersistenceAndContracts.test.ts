import test from 'node:test';
import assert from 'node:assert/strict';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  createVersionedProposal,
  reviseProposalVersion,
  validateProposalApproval,
} from '../src/services/ai/agentContracts';
import {
  aiActionAuditToRow,
  aiMessageToRow,
  rowToAiMessage,
} from '../src/services/supabase/mappers';
import {
  fetchAuthenticatedWorkspace,
  insertAiMessageRow,
} from '../src/services/supabase/repositories';
import {
  executeConfirmProposal,
  runEpochGuardedHydration,
  WorkspaceDeps,
} from '../src/store/workspaceActions';
import { WorkspaceCoordinator } from '../src/store/workspaceController';
import type { ChatMessage, PendingMutationProposal } from '../src/types/domain';

const USER_A = '00000000-0000-4000-8000-00000000000a';
const USER_B = '00000000-0000-4000-8000-00000000000b';

test('ai_messages and ai_action_audit mappers preserve fields cleanly', () => {
  const msg: ChatMessage = {
    id: '11111111-1111-4111-8111-111111111111',
    userId: USER_A,
    role: 'nemo',
    content: 'Prepared expense for review.',
    nemoState: 'thinking',
    followUpSuggestions: ['Check budgets'],
    proposal: {
      id: 'prop-1',
      type: 'create_expense',
      summary: 'Add ₹450 expense',
      payload: { amount: 450, category: 'Dining & Chai' },
      status: 'pending_confirmation',
    },
    groundedFacts: [{ label: 'Available', value: '₹5,000', provenance: 'calculated' }],
    createdAt: '2026-12-17T00:00:00.000Z',
  };

  const row = aiMessageToRow(msg);
  assert.equal(row.user_id, USER_A);
  assert.equal(row.nemo_state, 'thinking');

  const roundTrip = rowToAiMessage(row);
  assert.deepEqual(roundTrip, msg);

  const auditRow = aiActionAuditToRow({
    id: '22222222-2222-4222-8222-222222222222',
    userId: USER_A,
    actionType: 'create_expense',
    payload: { amount: 450 },
    confirmedAt: '2026-12-17T00:01:00.000Z',
  });
  assert.equal(auditRow.user_confirmed, true);
  assert.equal(auditRow.user_id, USER_A);
});

test('insertAiMessageRow uses ignoreDuplicates upsert and fetchAuthenticatedWorkspace reverses latest 50 messages', async () => {
  let capturedUpsertOpts: Record<string, unknown> | undefined;
  let capturedLimit: number | undefined;
  let capturedAscending: boolean | undefined;

  const mockRows = [
    {
      id: 'm2',
      user_id: USER_A,
      role: 'nemo',
      content: 'Second',
      nemo_state: 'happy',
      follow_up_suggestions: [],
      proposal: null,
      grounded_facts: [],
      created_at: '2026-12-17T00:02:00.000Z',
    },
    {
      id: 'm1',
      user_id: USER_A,
      role: 'user',
      content: 'First',
      nemo_state: null,
      follow_up_suggestions: [],
      proposal: null,
      grounded_facts: [],
      created_at: '2026-12-17T00:01:00.000Z',
    },
  ];

  const fakeSupabase = {
    from: (table: string) => {
      if (table === 'ai_messages') {
        return {
          upsert: (_row: unknown, opts: Record<string, unknown>) => {
            capturedUpsertOpts = opts;
            return {
              select: () => ({
                maybeSingle: async () => ({ data: mockRows[1], error: null }),
              }),
            };
          },
          select: () => ({
            eq: () => ({
              order: (_col: string, opts: { ascending: boolean }) => {
                capturedAscending = opts.ascending;
                return {
                  limit: async (n: number) => {
                    capturedLimit = n;
                    return { data: mockRows, error: null };
                  },
                };
              },
            }),
          }),
        };
      }
      if (table === 'user_profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: USER_A,
                  email: 'a@example.com',
                  full_name: 'User A',
                  preferred_name: 'A',
                  country: 'IN',
                  currency: 'INR',
                  locale: 'en-IN',
                  financial_period_start_day: 1,
                  employment_type: 'Salaried',
                  financial_literacy_level: 'beginner',
                  primary_challenges: [],
                  monthly_savings_target: 0,
                  existing_debt_total: 0,
                  monthly_debt_payment: 0,
                  theme_preference: 'light',
                  reduced_motion_override: false,
                  notifications: {},
                  consent_financial_data: true,
                  consent_ai_context: true,
                  consent_statement_parsing: true,
                  consent_version: '1.0',
                  consented_at: null,
                  onboarding_state: null,
                  created_at: '2026-12-17T00:00:00.000Z',
                  updated_at: '2026-12-17T00:00:00.000Z',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            order: async () => ({ data: [], error: null }),
            order2: null,
          }),
        }),
      };
    },
  };

  // Patch transactions chain with double .order()
  const origFrom = fakeSupabase.from;
  fakeSupabase.from = (table: string) => {
    if (table === 'transactions') {
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      } as never;
    }
    return origFrom(table);
  };

  await insertAiMessageRow(fakeSupabase as unknown as SupabaseClient, {
    id: 'm1',
    userId: USER_A,
    role: 'user',
    content: 'First',
    createdAt: '2026-12-17T00:01:00.000Z',
  });
  assert.deepEqual(capturedUpsertOpts, { onConflict: 'id', ignoreDuplicates: true });

  const ws = await fetchAuthenticatedWorkspace(
    fakeSupabase as unknown as SupabaseClient,
    USER_A,
    'a@example.com',
  );
  assert.equal(capturedAscending, false);
  assert.equal(capturedLimit, 50);
  // Reversed to chronological order: m1 then m2
  assert.deepEqual(
    (ws.chatMessages ?? []).map((m) => m.id),
    ['m1', 'm2'],
  );
});

test('proposal ownership, version invalidation on edit, and duplicate execution guards', () => {
  const base: PendingMutationProposal = {
    id: 'prop-1',
    type: 'create_expense',
    summary: 'Add ₹450 coffee',
    payload: { amount: 450 },
    status: 'pending_confirmation',
  };

  const v1 = createVersionedProposal(base, USER_A, 'msg-1', 1);

  // Cross-user approval rejected
  const crossUser = validateProposalApproval({
    proposal: v1,
    authenticatedUserId: USER_B,
    expectedVersion: 1,
  });
  assert.equal(crossUser.ok, false);

  // Editing invalidates version 1 -> bumps to version 2
  const v2 = reviseProposalVersion(v1, {
    summary: 'Add ₹550 coffee',
    payload: { amount: 550 },
  });
  assert.equal(v2.version, 2);
  assert.equal(v2.status, 'pending_confirmation');

  const staleApproval = validateProposalApproval({
    proposal: v2,
    authenticatedUserId: USER_A,
    expectedVersion: 1,
  });
  assert.equal(staleApproval.ok, false);

  // Exact owner + version succeeds
  const validApproval = validateProposalApproval({
    proposal: v2,
    authenticatedUserId: USER_A,
    expectedVersion: 2,
  });
  assert.equal(validApproval.ok, true);

  // Already executed proposal cannot be executed twice
  const alreadyDone = validateProposalApproval({
    proposal: { ...v2, status: 'confirmed', executedAt: '2026-12-17T00:05:00.000Z' },
    authenticatedUserId: USER_A,
    expectedVersion: 2,
  });
  assert.equal(alreadyDone.ok, false);
});

test('runEpochGuardedHydration discards stale chatMessages when user switches mid-flight', async () => {
  const coordinator = new WorkspaceCoordinator();
  coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_A, email: 'a@example.com', mode: 'supabase', accessToken: 'tok-a' },
    isHydrating: true,
  });

  let resolveFetch!: (val: never) => void;
  const pendingFetch = new Promise<never>((res) => {
    resolveFetch = res;
  });

  const deps: WorkspaceDeps = {
    getSupabase: () => ({}) as SupabaseClient,
    fetchWorkspaceFn: () => pendingFetch,
  };

  const hydrationPromise = runEpochGuardedHydration(coordinator, deps, {
    epoch: 1,
    userId: USER_A,
    email: 'a@example.com',
  });

  // User B signs in before User A hydration resolves
  coordinator.dispatch({
    type: 'BEGIN_AUTH_SESSION',
    session: { userId: USER_B, email: 'b@example.com', mode: 'supabase', accessToken: 'tok-b' },
    isHydrating: true,
  });

  resolveFetch({
    profile: { id: USER_A } as never,
    onboarding: {} as never,
    accounts: [],
    incomeSources: [],
    transactions: [],
    budgets: [],
    savingsGoals: [],
    chatMessages: [
      { id: 'secret-a', userId: USER_A, role: 'user', content: 'User A secret', createdAt: '' },
    ],
  } as never);

  const applied = await hydrationPromise;
  assert.equal(applied, false);
  assert.equal(coordinator.getState().workspace, null);
  assert.equal(coordinator.getState().session?.userId, USER_B);
});

test('executeConfirmProposal works offline/local and marks proposal confirmed', async () => {
  const now = '2026-12-17T00:00:00.000Z';
  const coordinator = new WorkspaceCoordinator({
    authEpoch: 1,
    isHydrating: false,
    session: { userId: USER_A, email: 'a@example.com', mode: 'local' },
    workspace: {
      profile: {
        id: USER_A,
        email: 'a@example.com',
        fullName: 'A',
        preferredName: 'A',
        country: 'IN',
        currency: 'INR',
        locale: 'en-IN',
        financialPeriodStartDay: 1,
        employmentType: 'Salaried',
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
          financialDataProcessing: true,
          aiContextRetrieval: true,
          statementParsing: true,
          consentedAt: now,
          consentVersion: '1.0',
        },
        createdAt: now,
        updatedAt: now,
      },
      onboarding: {
        currentStep: 'profile_review',
        completedSteps: [],
        skippedSteps: [],
        isCompleted: true,
        allowDashboardWithIncomplete: false,
        lastSavedAt: now,
        draft: {
          preferredName: 'A',
          country: 'IN',
          currency: 'INR',
          employmentType: 'Salaried',
          monthlyIncomeEstimate: '50000',
          incomeFrequency: 'monthly',
          fixedRentOrHousing: '0',
          fixedUtilitiesAndBills: '0',
          existingSavingsBalance: '0',
          existingDebtTotal: '0',
          monthlyDebtPayment: '0',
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
          id: 'msg-p1',
          userId: USER_A,
          role: 'nemo',
          content: 'Confirm?',
          proposal: {
            id: 'prop-1',
            type: 'create_expense',
            summary: 'Add ₹300 lunch',
            payload: { amount: 300, category: 'Dining & Chai', description: 'Lunch' },
            status: 'pending_confirmation',
          },
          createdAt: now,
        },
      ],
    },
    syncError: null,
    activeTab: 'Nemo',
    globalNemoState: 'idle',
  });

  const deps: WorkspaceDeps = {
    getSupabase: () => null,
    saveLocalWorkspace: async () => {},
  };

  await executeConfirmProposal(
    coordinator,
    deps,
    'msg-p1',
    coordinator.getState().workspace!.chatMessages[0].proposal!,
  );

  const ws = coordinator.getState().workspace!;
  assert.equal(ws.transactions.length, 1);
  assert.equal(ws.transactions[0].amount, 300);
  assert.equal(ws.chatMessages[0].proposal?.status, 'confirmed');
});

test('executeConfirmProposal in Supabase mode routes exclusively through atomic RPC and handles already_confirmed / failure', async () => {
  const now = '2026-12-17T00:00:00.000Z';
  const makeCoord = () =>
    new WorkspaceCoordinator({
      authEpoch: 1,
      isHydrating: false,
      session: { userId: USER_A, email: 'a@example.com', mode: 'supabase', accessToken: 'tok-a' },
      workspace: {
        profile: {
          id: USER_A,
          email: 'a@example.com',
          fullName: 'A',
          preferredName: 'A',
          country: 'IN',
          currency: 'INR',
          locale: 'en-IN',
          financialPeriodStartDay: 1,
          employmentType: 'Salaried',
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
            financialDataProcessing: true,
            aiContextRetrieval: true,
            statementParsing: true,
            consentedAt: now,
            consentVersion: '1.0',
          },
          createdAt: now,
          updatedAt: now,
        },
        onboarding: {
          currentStep: 'profile_review',
          completedSteps: [],
          skippedSteps: [],
          isCompleted: true,
          allowDashboardWithIncomplete: false,
          lastSavedAt: now,
          draft: {
            preferredName: 'A',
            country: 'IN',
            currency: 'INR',
            employmentType: 'Salaried',
            monthlyIncomeEstimate: '50000',
            incomeFrequency: 'monthly',
            fixedRentOrHousing: '0',
            fixedUtilitiesAndBills: '0',
            existingSavingsBalance: '0',
            existingDebtTotal: '0',
            monthlyDebtPayment: '0',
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
            id: 'msg-p1',
            userId: USER_A,
            role: 'nemo',
            content: 'Confirm?',
            proposal: {
              id: 'prop-1',
              type: 'create_expense',
              summary: 'Add ₹300 lunch',
              payload: { amount: 300, category: 'Dining & Chai', description: 'Lunch' },
              status: 'pending_confirmation',
              version: 2,
            },
            createdAt: now,
          },
        ],
      },
      syncError: null,
      activeTab: 'Nemo',
      globalNemoState: 'idle',
    });

  // Failure from RPC leaves proposal pending_confirmation and sets syncError
  const failCoord = makeCoord();
  await assert.rejects(() =>
    executeConfirmProposal(
      failCoord,
      {
        getSupabase: () => ({}) as SupabaseClient,
        confirmProposalAtomicFn: async () => {
          throw new Error('Stale proposal version');
        },
      },
      'msg-p1',
      failCoord.getState().workspace!.chatMessages[0].proposal!,
    ),
  );
  assert.equal(
    failCoord.getState().workspace!.chatMessages[0].proposal?.status,
    'pending_confirmation',
  );
  assert.equal(failCoord.getState().workspace!.transactions.length, 0);
  assert.ok(failCoord.getState().syncError?.includes('Stale proposal version'));

  // already_confirmed reconciles state idempotently without duplicating chat confirmation message
  const idempCoord = makeCoord();
  let capturedVersion: number | undefined;
  await executeConfirmProposal(
    idempCoord,
    {
      getSupabase: () => ({}) as SupabaseClient,
      confirmProposalAtomicFn: async (_sb, params) => {
        capturedVersion = params.expectedVersion;
        return {
          outcome: 'already_confirmed',
          proposalId: params.proposalId,
          proposalVersion: 2,
          actionType: 'create_expense',
          transaction: {
            id: 'tx-det-1',
            userId: USER_A,
            kind: 'expense',
            transactionNature: 'standard',
            amount: 300,
            currency: 'INR',
            category: 'Dining & Chai',
            description: 'Lunch',
            occurredAt: '2026-12-17',
            provenance: 'user_entered',
            createdAt: now,
            updatedAt: now,
          },
        };
      },
    },
    'msg-p1',
    idempCoord.getState().workspace!.chatMessages[0].proposal!,
  );
  assert.equal(capturedVersion, 2);
  assert.equal(idempCoord.getState().workspace!.transactions.length, 1);
  assert.equal(idempCoord.getState().workspace!.chatMessages[0].proposal?.status, 'confirmed');
  assert.equal(idempCoord.getState().workspace!.chatMessages.length, 1);
});
