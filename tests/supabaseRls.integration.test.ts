import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import {
  deleteBankAccountRow,
  deleteBudgetRow,
  deleteIncomeSourceRow,
  deleteSavingsGoalRow,
  deleteTransactionRow,
  fetchAuthenticatedWorkspace,
  insertAiActionAuditRow,
  insertAiMessageRow,
  insertBankAccountRow,
  insertIncomeSourceRow,
  insertSavingsGoalRow,
  insertTransactionRow,
  updateAiMessageProposalRow,
  updateIncomeSourceRow,
  updateSavingsGoalRow,
  updateTransactionRow,
  upsertBudgetRow,
  upsertUserProfileRow,
} from '../src/services/supabase/repositories';
import { generateUuid } from '../src/utils/uuid';

/**
 * Live Two-User Supabase RLS Integration Test (All 6 Core Tables)
 *
 * Reads credentials from process.env (automatically loaded from `.env` + `.env.test.local`
 * via `npm run test:rls`):
 *   EXPO_PUBLIC_SUPABASE_URL
 *   EXPO_PUBLIC_SUPABASE_ANON_KEY
 *   NEMO_TEST_USER_A_EMAIL / NEMO_TEST_USER_A_PASSWORD
 *   NEMO_TEST_USER_B_EMAIL / NEMO_TEST_USER_B_PASSWORD
 *
 * Never uses service_role keys and never prints credentials.
 */
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const userAEmail = process.env.NEMO_TEST_USER_A_EMAIL;
const userAPass = process.env.NEMO_TEST_USER_A_PASSWORD;
const userBEmail = process.env.NEMO_TEST_USER_B_EMAIL;
const userBPass = process.env.NEMO_TEST_USER_B_PASSWORD;

const hasLiveRlsEnv = Boolean(
  url && anonKey && userAEmail && userAPass && userBEmail && userBPass,
);

test(
  'Live Supabase RLS isolates profiles, accounts, income, transactions, budgets, and goals across two users',
  {
    skip: hasLiveRlsEnv
      ? false
      : 'Gated: fill in NEMO_TEST_USER_A_EMAIL/PASSWORD and NEMO_TEST_USER_B_EMAIL/PASSWORD in .env.test.local',
  },
  async () => {
    const clientA = createClient(url!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB = createClient(url!, anonKey!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const signA = await clientA.auth.signInWithPassword({
      email: userAEmail!,
      password: userAPass!,
    });
    assert.ok(
      signA.data.user && !signA.error,
      `User A sign-in failed: ${signA.error?.message ?? 'no user returned'}`,
    );
    const userAId = signA.data.user!.id;

    const signB = await clientB.auth.signInWithPassword({
      email: userBEmail!,
      password: userBPass!,
    });
    assert.ok(
      signB.data.user && !signB.error,
      `User B sign-in failed: ${signB.error?.message ?? 'no user returned'}`,
    );
    const userBId = signB.data.user!.id;
    assert.notEqual(userAId, userBId, 'Test users A and B must be distinct accounts');

    const now = new Date().toISOString();
    const accIdA = generateUuid();
    const incIdA = generateUuid();
    const txIdA = generateUuid();
    const goalIdA = generateUuid();
    const budIdA = generateUuid();
    const budCatA = `RLS-Test-${budIdA.slice(0, 8)}`;

    const accIdB = generateUuid();
    const incIdB = generateUuid();
    const txIdB = generateUuid();
    const goalIdB = generateUuid();
    const budIdB = generateUuid();
    const budCatB = `RLS-Test-${budIdB.slice(0, 8)}`;
    const msgIdA = generateUuid();
    const msgIdB = generateUuid();
    const auditIdA = generateUuid();

    try {
      // 1. Hydrate both profiles and create isolated records for User A & User B across all 6 tables
      const initA = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!, 'RLS User A');
      const initB = await fetchAuthenticatedWorkspace(clientB, userBId, userBEmail!, 'RLS User B');

      await upsertUserProfileRow(
        clientA,
        { ...initA.profile, preferredName: 'RLS-Probe-A', updatedAt: now },
        initA.onboarding,
      );
      await upsertUserProfileRow(
        clientB,
        { ...initB.profile, preferredName: 'RLS-Probe-B', updatedAt: now },
        initB.onboarding,
      );

      // Consent is part of the owner-scoped profile row, not a second store.
      await upsertUserProfileRow(
        clientA,
        {
          ...initA.profile,
          consent: { ...initA.profile.consent, aiContextRetrieval: true, consentedAt: now },
          updatedAt: now,
        },
        initA.onboarding,
      );
      const consentA = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!);
      assert.equal(consentA.profile.consent.aiContextRetrieval, true);
      const consentB = await fetchAuthenticatedWorkspace(clientB, userBId, userBEmail!);
      assert.equal(consentB.profile.consent.aiContextRetrieval, false);
      const forgedConsentByB = await clientB
        .from('user_profiles')
        .update({ consent_ai_context: true })
        .eq('id', userAId)
        .select('id');
      assert.equal((forgedConsentByB.data ?? []).length, 0);

      await upsertUserProfileRow(
        clientA,
        {
          ...consentA.profile,
          consent: { ...consentA.profile.consent, aiContextRetrieval: false, consentedAt: now },
          updatedAt: now,
        },
        consentA.onboarding,
      );
      const withdrawnA = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!);
      assert.equal(withdrawnA.profile.consent.aiContextRetrieval, false);

      const accA = await insertBankAccountRow(clientA, {
        id: accIdA,
        userId: userAId,
        name: 'RLS Account A',
        institution: 'Test Bank',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 1000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      });
      const accB = await insertBankAccountRow(clientB, {
        id: accIdB,
        userId: userBId,
        name: 'RLS Account B',
        institution: 'Test Bank',
        accountType: 'savings',
        currency: 'INR',
        actualBalance: 2000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      });

      const incA = await insertIncomeSourceRow(clientA, {
        id: incIdA,
        userId: userAId,
        name: 'RLS Income A',
        amount: 50000,
        currency: 'INR',
        frequency: 'monthly',
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });
      const incB = await insertIncomeSourceRow(clientB, {
        id: incIdB,
        userId: userBId,
        name: 'RLS Income B',
        amount: 60000,
        currency: 'INR',
        frequency: 'monthly',
        category: 'Salary',
        isActive: true,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });

      const txA = await insertTransactionRow(clientA, {
        id: txIdA,
        userId: userAId,
        kind: 'expense',
        transactionNature: 'standard',
        amount: 250.5,
        currency: 'INR',
        category: 'Groceries & Kirana',
        description: 'RLS isolation probe A',
        occurredAt: '2026-12-15',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });
      const txB = await insertTransactionRow(clientB, {
        id: txIdB,
        userId: userBId,
        kind: 'expense',
        transactionNature: 'standard',
        amount: 499,
        currency: 'INR',
        category: 'Shopping',
        description: 'RLS isolation probe B',
        occurredAt: '2026-12-15',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });

      const budA = await upsertBudgetRow(clientA, {
        id: budIdA,
        userId: userAId,
        category: budCatA,
        monthlyLimit: 5000,
        currency: 'INR',
        alertThresholdPct: 80,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });
      const budB = await upsertBudgetRow(clientB, {
        id: budIdB,
        userId: userBId,
        category: budCatB,
        monthlyLimit: 8000,
        currency: 'INR',
        alertThresholdPct: 80,
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });

      const goalA = await insertSavingsGoalRow(clientA, {
        id: goalIdA,
        userId: userAId,
        title: 'RLS Goal A',
        targetAmount: 10000,
        currentAmount: 1000,
        targetDate: '2027-06-01',
        currency: 'INR',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });
      const goalB = await insertSavingsGoalRow(clientB, {
        id: goalIdB,
        userId: userBId,
        title: 'RLS Goal B',
        targetAmount: 20000,
        currentAmount: 2000,
        targetDate: '2027-06-01',
        currency: 'INR',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });

      // 2. Verify bidirectional read isolation across all 6 tables
      const wsA = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!);
      assert.equal(wsA.profile.id, userAId);
      assert.ok(wsA.accounts.some((a) => a.id === accA.id));
      assert.equal(wsA.accounts.some((a) => a.id === accB.id), false);
      assert.ok(wsA.incomeSources.some((i) => i.id === incA.id));
      assert.equal(wsA.incomeSources.some((i) => i.id === incB.id), false);
      assert.ok(wsA.transactions.some((t) => t.id === txA.id));
      assert.equal(wsA.transactions.some((t) => t.id === txB.id), false);
      assert.ok(wsA.budgets.some((b) => b.id === budA.id));
      assert.equal(wsA.budgets.some((b) => b.id === budB.id), false);
      assert.ok(wsA.savingsGoals.some((g) => g.id === goalA.id));
      assert.equal(wsA.savingsGoals.some((g) => g.id === goalB.id), false);

      const wsB = await fetchAuthenticatedWorkspace(clientB, userBId, userBEmail!);
      assert.equal(wsB.profile.id, userBId);
      assert.ok(wsB.accounts.some((a) => a.id === accB.id));
      assert.equal(wsB.accounts.some((a) => a.id === accA.id), false);
      assert.ok(wsB.incomeSources.some((i) => i.id === incB.id));
      assert.equal(wsB.incomeSources.some((i) => i.id === incA.id), false);
      assert.ok(wsB.transactions.some((t) => t.id === txB.id));
      assert.equal(wsB.transactions.some((t) => t.id === txA.id), false);
      assert.ok(wsB.budgets.some((b) => b.id === budB.id));
      assert.equal(wsB.budgets.some((b) => b.id === budA.id), false);
      assert.ok(wsB.savingsGoals.some((g) => g.id === goalB.id));
      assert.equal(wsB.savingsGoals.some((g) => g.id === goalA.id), false);

      // 3. Verify User B cannot read/update/delete User A's records (and vice versa)
      const directProfileReadByB = await clientB
        .from('user_profiles')
        .select('id')
        .eq('id', userAId)
        .maybeSingle();
      assert.equal(directProfileReadByB.data, null);

      await assert.rejects(() =>
        updateTransactionRow(clientB, userBId, { ...txA, amount: 1 }),
      );
      await assert.rejects(() =>
        updateIncomeSourceRow(clientB, userBId, { ...incA, amount: 1 }),
      );
      await assert.rejects(() =>
        updateSavingsGoalRow(clientB, userBId, { ...goalA, currentAmount: 1 }),
      );

      assert.equal((await deleteTransactionRow(clientB, userBId, txA.id)).status, 'not_found_or_inaccessible');
      assert.equal((await deleteBankAccountRow(clientB, userBId, accA.id)).status, 'not_found_or_inaccessible');
      assert.equal((await deleteIncomeSourceRow(clientB, userBId, incA.id)).status, 'not_found_or_inaccessible');
      assert.equal((await deleteBudgetRow(clientB, userBId, budA.id)).status, 'not_found_or_inaccessible');
      assert.equal((await deleteSavingsGoalRow(clientB, userBId, goalA.id)).status, 'not_found_or_inaccessible');

      await assert.rejects(() =>
        updateTransactionRow(clientA, userAId, { ...txB, amount: 1 }),
      );
      assert.equal((await deleteTransactionRow(clientA, userAId, txB.id)).status, 'not_found_or_inaccessible');

      // 4. Verify both owners' records remain intact
      const wsAAfter = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!);
      assert.equal(wsAAfter.transactions.find((t) => t.id === txA.id)?.amount, 250.5);
      const wsBAfter = await fetchAuthenticatedWorkspace(clientB, userBId, userBEmail!);
      assert.equal(wsBAfter.transactions.find((t) => t.id === txB.id)?.amount, 499);

      // 5. Verify ai_messages RLS isolation & forged user_id rejection
      await insertAiMessageRow(clientA, {
        id: msgIdA,
        userId: userAId,
        role: 'nemo',
        content: 'RLS message A',
        nemoState: 'idle',
        proposal: {
          id: 'prop-rls-a',
          type: 'create_expense',
          summary: 'RLS probe',
          payload: { amount: 100 },
          status: 'pending_confirmation',
        },
        createdAt: now,
      });
      await insertAiMessageRow(clientB, {
        id: msgIdB,
        userId: userBId,
        role: 'user',
        content: 'RLS message B',
        createdAt: now,
      });

      const wsAiA = await fetchAuthenticatedWorkspace(clientA, userAId, userAEmail!);
      assert.ok((wsAiA.chatMessages ?? []).some((m) => m.id === msgIdA));
      assert.equal((wsAiA.chatMessages ?? []).some((m) => m.id === msgIdB), false);

      // User B cannot read, update, delete, or forge User A's ai_messages
      const msgReadByB = await clientB.from('ai_messages').select('id').eq('id', msgIdA).maybeSingle();
      assert.equal(msgReadByB.data, null);

      const msgUpdateByB = await clientB
        .from('ai_messages')
        .update({ content: 'Tampered' })
        .eq('id', msgIdA)
        .select('id');
      assert.equal((msgUpdateByB.data ?? []).length, 0);

      const msgDeleteByB = await clientB
        .from('ai_messages')
        .delete()
        .eq('id', msgIdA)
        .select('id');
      assert.equal((msgDeleteByB.data ?? []).length, 0);

      const forgedMsgInsert = await clientB.from('ai_messages').insert({
        id: generateUuid(),
        user_id: userAId,
        role: 'user',
        content: 'Forged',
      });
      assert.ok(forgedMsgInsert.error);

      // 6. Verify ai_action_audit RLS, user_confirmed=true gate, and immutability
      const unconfirmedAudit = await clientA.from('ai_action_audit').insert({
        id: generateUuid(),
        user_id: userAId,
        action_type: 'create_expense',
        payload: { amount: 100 },
        user_confirmed: false,
      });
      assert.ok(unconfirmedAudit.error);

      await insertAiActionAuditRow(clientA, {
        id: auditIdA,
        userId: userAId,
        actionType: 'create_expense',
        payload: { amount: 100, probe: 'rls' },
        confirmedAt: now,
      });

      const auditReadByA = await clientA
        .from('ai_action_audit')
        .select('id, user_confirmed')
        .eq('id', auditIdA)
        .maybeSingle();
      assert.equal(auditReadByA.data?.id, auditIdA);
      assert.equal(auditReadByA.data?.user_confirmed, true);

      // User B cannot read or forge User A's audit records
      const auditReadByB = await clientB
        .from('ai_action_audit')
        .select('id')
        .eq('id', auditIdA)
        .maybeSingle();
      assert.equal(auditReadByB.data, null);

      const forgedAuditInsert = await clientB.from('ai_action_audit').insert({
        id: generateUuid(),
        user_id: userAId,
        action_type: 'create_expense',
        payload: { forged: true },
        user_confirmed: true,
        confirmed_at: now,
      });
      assert.ok(forgedAuditInsert.error);

      // Immutability: neither User A nor User B can update or delete ai_action_audit
      const auditUpdateByA = await clientA
        .from('ai_action_audit')
        .update({ action_type: 'tampered' })
        .eq('id', auditIdA)
        .select('id');
      assert.equal((auditUpdateByA.data ?? []).length, 0);

      const auditDeleteByA = await clientA
        .from('ai_action_audit')
        .delete()
        .eq('id', auditIdA)
        .select('id');
      assert.equal((auditDeleteByA.data ?? []).length, 0);

      const auditDeleteByB = await clientB
        .from('ai_action_audit')
        .delete()
        .eq('id', auditIdA)
        .select('id');
      assert.equal((auditDeleteByB.data ?? []).length, 0);

      // Verify User A's message and audit record remain intact
      await updateAiMessageProposalRow(clientA, userAId, msgIdA, {
        id: 'prop-rls-a',
        type: 'create_expense',
        summary: 'RLS probe',
        payload: { amount: 100 },
        status: 'confirmed',
      });
    } finally {
      await clientA.from('ai_messages').delete().eq('id', msgIdA).then(() => {}, () => {});
      await clientB.from('ai_messages').delete().eq('id', msgIdB).then(() => {}, () => {});
      await deleteTransactionRow(clientA, userAId, txIdA).catch(() => {});
      await deleteIncomeSourceRow(clientA, userAId, incIdA).catch(() => {});
      await deleteBankAccountRow(clientA, userAId, accIdA).catch(() => {});
      await deleteBudgetRow(clientA, userAId, budIdA).catch(() => {});
      await deleteSavingsGoalRow(clientA, userAId, goalIdA).catch(() => {});

      await deleteTransactionRow(clientB, userBId, txIdB).catch(() => {});
      await deleteIncomeSourceRow(clientB, userBId, incIdB).catch(() => {});
      await deleteBankAccountRow(clientB, userBId, accIdB).catch(() => {});
      await deleteBudgetRow(clientB, userBId, budIdB).catch(() => {});
      await deleteSavingsGoalRow(clientB, userBId, goalIdB).catch(() => {});

      await clientA.auth.signOut();
      await clientB.auth.signOut();
    }
  },
);
