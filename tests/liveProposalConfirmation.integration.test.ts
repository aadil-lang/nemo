import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import {
  confirmProposalAtomicRpc,
  deleteBankAccountRow,
  deleteBudgetRow,
  deleteSavingsGoalRow,
  deleteTransactionRow,
  insertAiMessageRow,
  insertBankAccountRow,
  insertSavingsGoalRow,
} from '../src/services/supabase/repositories';
import { generateUuid } from '../src/utils/uuid';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const userAEmail = process.env.NEMO_TEST_USER_A_EMAIL;
const userAPass = process.env.NEMO_TEST_USER_A_PASSWORD;
const userBEmail = process.env.NEMO_TEST_USER_B_EMAIL;
const userBPass = process.env.NEMO_TEST_USER_B_PASSWORD;

const hasLiveCreds = Boolean(
  url && anonKey && userAEmail && userAPass && userBEmail && userBPass,
);

test(
  'Live Supabase nemo_confirm_proposal_atomic verifies all 6 mutation paths, idempotency, concurrency, and RLS',
  {
    skip: !hasLiveCreds
      ? 'Gated: configure NEMO_TEST_USER_A_EMAIL/PASSWORD and NEMO_TEST_USER_B_EMAIL/PASSWORD in .env.test.local'
      : false,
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
    assert.ok(signA.data.user && !signA.error, `User A sign-in failed: ${signA.error?.message}`);
    const userAId = signA.data.user!.id;

    const signB = await clientB.auth.signInWithPassword({
      email: userBEmail!,
      password: userBPass!,
    });
    assert.ok(signB.data.user && !signB.error, `User B sign-in failed: ${signB.error?.message}`);
    const userBId = signB.data.user!.id;

    const now = new Date().toISOString();
    const accId = generateUuid();
    const seedGoalId = generateUuid();
    const createdTxIds: string[] = [];
    const createdGoalIds: string[] = [seedGoalId];
    const createdBudgetIds: string[] = [];
    const createdMsgIds: string[] = [];

    const budgetCategory = `LiveProp-${accId.slice(0, 8)}`;

    try {
      await insertBankAccountRow(clientA, {
        id: accId,
        userId: userAId,
        name: 'Live Proposal Checking',
        institution: 'TestBank',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 10000,
        provenance: 'user_entered',
        lastReconciledAt: now,
      });

      await insertSavingsGoalRow(clientA, {
        id: seedGoalId,
        userId: userAId,
        title: 'Live Proposal Goal',
        targetAmount: 50000,
        currentAmount: 10000,
        targetDate: '2027-06-01',
        currency: 'INR',
        provenance: 'user_entered',
        createdAt: now,
        updatedAt: now,
      });

      // 1. create_expense + retry idempotency
      const msgExpId = generateUuid();
      const propExpId = `live-exp-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgExpId);
      await insertAiMessageRow(clientA, {
        id: msgExpId,
        userId: userAId,
        role: 'nemo',
        content: 'Confirm expense?',
        proposal: {
          id: propExpId,
          type: 'create_expense',
          summary: 'Live ₹450 expense',
          payload: { amount: 450, category: 'Dining & Chai', description: 'Live coffee', accountId: accId },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });

      const exp1 = await confirmProposalAtomicRpc(clientA, {
        messageId: msgExpId,
        proposalId: propExpId,
        expectedVersion: 1,
      });
      assert.equal(exp1.outcome, 'confirmed');
      assert.ok(exp1.transaction);
      createdTxIds.push(exp1.transaction!.id);

      const expRetry = await confirmProposalAtomicRpc(clientA, {
        messageId: msgExpId,
        proposalId: propExpId,
        expectedVersion: 1,
      });
      assert.equal(expRetry.outcome, 'already_confirmed');
      assert.equal(expRetry.resultEntityId, exp1.resultEntityId);

      // 2. create_income
      const msgIncId = generateUuid();
      const propIncId = `live-inc-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgIncId);
      await insertAiMessageRow(clientA, {
        id: msgIncId,
        userId: userAId,
        role: 'nemo',
        content: 'Confirm income?',
        proposal: {
          id: propIncId,
          type: 'create_income',
          summary: 'Live ₹2,000 income',
          payload: { amount: 2000, category: 'Freelance', description: 'Live payout', accountId: accId },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });
      const inc1 = await confirmProposalAtomicRpc(clientA, {
        messageId: msgIncId,
        proposalId: propIncId,
        expectedVersion: 1,
      });
      assert.equal(inc1.outcome, 'confirmed');
      assert.equal(inc1.transaction?.kind, 'income');
      createdTxIds.push(inc1.transaction!.id);

      // 3. create_budget (create + update on same category)
      const msgBud1Id = generateUuid();
      const propBud1Id = `live-bud1-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgBud1Id);
      await insertAiMessageRow(clientA, {
        id: msgBud1Id,
        userId: userAId,
        role: 'nemo',
        content: 'Confirm budget?',
        proposal: {
          id: propBud1Id,
          type: 'create_budget',
          summary: 'Set budget ₹5,000',
          payload: { category: budgetCategory, monthlyLimit: 5000 },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });
      const bud1 = await confirmProposalAtomicRpc(clientA, {
        messageId: msgBud1Id,
        proposalId: propBud1Id,
        expectedVersion: 1,
      });
      assert.equal(bud1.outcome, 'confirmed');
      assert.ok(bud1.budget);
      createdBudgetIds.push(bud1.budget!.id);

      const msgBud2Id = generateUuid();
      const propBud2Id = `live-bud2-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgBud2Id);
      await insertAiMessageRow(clientA, {
        id: msgBud2Id,
        userId: userAId,
        role: 'nemo',
        content: 'Update budget?',
        proposal: {
          id: propBud2Id,
          type: 'create_budget',
          summary: 'Update budget ₹7,500',
          payload: { category: budgetCategory, monthlyLimit: 7500 },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });
      const bud2 = await confirmProposalAtomicRpc(clientA, {
        messageId: msgBud2Id,
        proposalId: propBud2Id,
        expectedVersion: 1,
      });
      assert.equal(bud2.outcome, 'confirmed');
      assert.equal(bud2.budget?.monthlyLimit, 7500);

      // 4. create_savings_goal
      const msgNewGoalId = generateUuid();
      const propNewGoalId = `live-newgoal-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgNewGoalId);
      await insertAiMessageRow(clientA, {
        id: msgNewGoalId,
        userId: userAId,
        role: 'nemo',
        content: 'Create goal?',
        proposal: {
          id: propNewGoalId,
          type: 'create_savings_goal',
          summary: 'Live Travel Goal',
          payload: { title: 'Live Travel', targetAmount: 30000, targetDate: '2027-08-01' },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });
      const newGoal = await confirmProposalAtomicRpc(clientA, {
        messageId: msgNewGoalId,
        proposalId: propNewGoalId,
        expectedVersion: 1,
      });
      assert.equal(newGoal.outcome, 'confirmed');
      assert.ok(newGoal.savingsGoal);
      createdGoalIds.push(newGoal.savingsGoal!.id);

      // 5. contribute_savings_goal WITHOUT accountId (concurrent Promise.all)
      const msgGoalDirectId = generateUuid();
      const propGoalDirectId = `live-gdirect-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgGoalDirectId);
      await insertAiMessageRow(clientA, {
        id: msgGoalDirectId,
        userId: userAId,
        role: 'nemo',
        content: 'Direct goal contrib?',
        proposal: {
          id: propGoalDirectId,
          type: 'contribute_savings_goal',
          summary: 'Add ₹1,500 to goal',
          payload: { goalId: seedGoalId, amount: 1500 },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });

      const [c1, c2] = await Promise.all([
        confirmProposalAtomicRpc(clientA, {
          messageId: msgGoalDirectId,
          proposalId: propGoalDirectId,
          expectedVersion: 1,
        }),
        confirmProposalAtomicRpc(clientA, {
          messageId: msgGoalDirectId,
          proposalId: propGoalDirectId,
          expectedVersion: 1,
        }),
      ]);
      assert.deepEqual([c1.outcome, c2.outcome].sort(), ['already_confirmed', 'confirmed']);

      // 6. contribute_savings_goal WITH accountId
      const msgGoalAccId = generateUuid();
      const propGoalAccId = `live-gacc-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgGoalAccId);
      await insertAiMessageRow(clientA, {
        id: msgGoalAccId,
        userId: userAId,
        role: 'nemo',
        content: 'Account goal contrib?',
        proposal: {
          id: propGoalAccId,
          type: 'contribute_savings_goal',
          summary: 'Transfer ₹1,000 to goal',
          payload: { goalId: seedGoalId, accountId: accId, amount: 1000 },
          status: 'pending_confirmation',
          version: 1,
        },
        createdAt: now,
      });
      const goalAccRes = await confirmProposalAtomicRpc(clientA, {
        messageId: msgGoalAccId,
        proposalId: propGoalAccId,
        expectedVersion: 1,
      });
      assert.equal(goalAccRes.outcome, 'confirmed');
      assert.ok(goalAccRes.transaction);
      createdTxIds.push(goalAccRes.transaction!.id);

      // Verify final account balance: 10000 - 450 + 2000 - 1000 = 10550
      const accRow = await clientA
        .from('bank_accounts')
        .select('actual_balance')
        .eq('id', accId)
        .single();
      assert.equal(Number(accRow.data?.actual_balance), 10550);

      // Verify final goal balance: 10000 + 1500 + 1000 = 12500
      const goalRow = await clientA
        .from('savings_goals')
        .select('current_amount')
        .eq('id', seedGoalId)
        .single();
      assert.equal(Number(goalRow.data?.current_amount), 12500);

      // 7. Security checks: User B isolation, stale version, cancelled proposal, immutability
      await assert.rejects(() =>
        confirmProposalAtomicRpc(clientB, {
          messageId: msgExpId,
          proposalId: propExpId,
          expectedVersion: 1,
        }),
      );

      const msgEditedId = generateUuid();
      const propEditedId = `live-edit-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgEditedId);
      await insertAiMessageRow(clientA, {
        id: msgEditedId,
        userId: userAId,
        role: 'nemo',
        content: 'Edited?',
        proposal: {
          id: propEditedId,
          type: 'create_expense',
          summary: 'Edited ₹700',
          payload: { amount: 700, category: 'Other', description: 'Edited' },
          status: 'pending_confirmation',
          version: 2,
        },
        createdAt: now,
      });
      await assert.rejects(() =>
        confirmProposalAtomicRpc(clientA, {
          messageId: msgEditedId,
          proposalId: propEditedId,
          expectedVersion: 1, // stale
        }),
      );

      const msgCancelId = generateUuid();
      const propCancelId = `live-cancel-${generateUuid().slice(0, 8)}`;
      createdMsgIds.push(msgCancelId);
      await insertAiMessageRow(clientA, {
        id: msgCancelId,
        userId: userAId,
        role: 'nemo',
        content: 'Cancelled?',
        proposal: {
          id: propCancelId,
          type: 'create_expense',
          summary: 'Cancelled ₹100',
          payload: { amount: 100 },
          status: 'cancelled',
          version: 1,
        },
        createdAt: now,
      });
      await assert.rejects(() =>
        confirmProposalAtomicRpc(clientA, {
          messageId: msgCancelId,
          proposalId: propCancelId,
          expectedVersion: 1,
        }),
      );

      // ai_proposal_executions isolation & immutability
      const execReadByB = await clientB
        .from('ai_proposal_executions')
        .select('proposal_id')
        .eq('proposal_id', propExpId);
      assert.equal((execReadByB.data ?? []).length, 0);

      const execDeleteByA = await clientA
        .from('ai_proposal_executions')
        .delete()
        .eq('proposal_id', propExpId)
        .select('proposal_id');
      assert.equal((execDeleteByA.data ?? []).length, 0);

      // Suppress unused warning for userBId
      assert.ok(userBId);
    } finally {
      for (const txId of createdTxIds) {
        await deleteTransactionRow(clientA, userAId, txId).catch(() => {});
      }
      for (const bId of createdBudgetIds) {
        await deleteBudgetRow(clientA, userAId, bId).catch(() => {});
      }
      for (const gId of createdGoalIds) {
        await deleteSavingsGoalRow(clientA, userAId, gId).catch(() => {});
      }
      await deleteBankAccountRow(clientA, userAId, accId).catch(() => {});
      for (const mId of createdMsgIds) {
        await clientA.from('ai_messages').delete().eq('id', mId).then(() => {}, () => {});
      }
      await clientA.auth.signOut();
      await clientB.auth.signOut();
    }
  },
);
