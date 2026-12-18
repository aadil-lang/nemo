import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import {
  addTransactionAtomicRpc,
  deleteBankAccountRow,
  deleteTransactionAtomicRpc,
  insertBankAccountRow,
} from '../src/services/supabase/repositories';
import {
  executeAddTransaction,
  executeDeleteTransaction,
  executeUpdateTransaction,
} from '../src/store/workspaceActions';
import {
  INITIAL_STORE_STATE,
  WorkspaceCoordinator,
  createInitialWorkspace,
} from '../src/store/workspaceController';
import type { BankAccount, Transaction } from '../src/types/domain';
import { generateUuid } from '../src/utils/uuid';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
const USER_A_EMAIL = process.env.NEMO_TEST_USER_A_EMAIL;
const USER_A_PASSWORD = process.env.NEMO_TEST_USER_A_PASSWORD;
const USER_B_EMAIL = process.env.NEMO_TEST_USER_B_EMAIL;
const USER_B_PASSWORD = process.env.NEMO_TEST_USER_B_PASSWORD;

const HAS_CONFIG = Boolean(
  SUPABASE_URL &&
    SUPABASE_ANON_KEY &&
    USER_A_EMAIL &&
    USER_A_PASSWORD &&
    USER_B_EMAIL &&
    USER_B_PASSWORD,
);

test(
  'Live Supabase RPC smoke test verifies add/update/delete, idempotency, conflict, ownership, and zero legacy fallback',
  {
    skip:
      !HAS_CONFIG &&
      'Gated: configure NEMO_TEST_USER_A_EMAIL/PASSWORD and NEMO_TEST_USER_B_EMAIL/PASSWORD in .env.test.local',
  },
  async () => {
    const clientA = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const clientB = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const signInA = await clientA.auth.signInWithPassword({
      email: USER_A_EMAIL!,
      password: USER_A_PASSWORD!,
    });
    assert.ok(!signInA.error && signInA.data.user, `User A sign-in failed: ${signInA.error?.message}`);
    const userAId = signInA.data.user.id;

    const signInB = await clientB.auth.signInWithPassword({
      email: USER_B_EMAIL!,
      password: USER_B_PASSWORD!,
    });
    assert.ok(!signInB.error && signInB.data.user, `User B sign-in failed: ${signInB.error?.message}`);
    const userBId = signInB.data.user.id;

    const checkingId = generateUuid();
    const createdTxIds: string[] = [];

    try {
      // 1. Create checking account with known opening balance 10000.00
      const openingAccount: BankAccount = {
        id: checkingId,
        userId: userAId,
        name: 'Live RPC Checking',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 10000,
        provenance: 'user_entered',
        lastReconciledAt: new Date().toISOString(),
      };
      const savedAccount = await insertBankAccountRow(clientA, openingAccount);
      assert.equal(savedAccount.actualBalance, 10000);

      // Seed coordinator using live clientA and tripwire legacy fallback functions
      const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
      const started = coordinator.dispatch({
        type: 'BEGIN_AUTH_SESSION',
        session: {
          userId: userAId,
          email: USER_A_EMAIL!,
          mode: 'supabase',
          accessToken: signInA.data.session?.access_token ?? 'live-tok',
        },
        isHydrating: true,
      });
      const baseWs = createInitialWorkspace(userAId, USER_A_EMAIL!, 'User A');
      coordinator.dispatch({
        type: 'HYDRATION_SUCCEEDED',
        epoch: started.authEpoch,
        userId: userAId,
        workspace: { ...baseWs, accounts: [savedAccount] },
      });

      const rpcOnlyDeps = {
        getSupabase: () => clientA,
        insertTxFn: async () => {
          throw new Error('LEGACY_FALLBACK_MUST_NOT_RUN: insertTxFn');
        },
        updateTxFn: async () => {
          throw new Error('LEGACY_FALLBACK_MUST_NOT_RUN: updateTxFn');
        },
        deleteTxFn: async () => {
          throw new Error('LEGACY_FALLBACK_MUST_NOT_RUN: deleteTxFn');
        },
        updateAccountFn: async () => {
          throw new Error('LEGACY_FALLBACK_MUST_NOT_RUN: updateAccountFn');
        },
      };

      // 2. Add expense 1250.50 linked to checking account via deployed RPC
      await executeAddTransaction(coordinator, rpcOnlyDeps, {
        kind: 'expense',
        transactionNature: 'standard',
        amount: 1250.5,
        category: 'Shopping',
        description: 'Live RPC Expense',
        occurredAt: '2026-12-16',
        accountId: checkingId,
      });

      const txAdded = coordinator.getState().workspace!.transactions[0];
      assert.ok(txAdded, 'Expected transaction to be added');
      createdTxIds.push(txAdded.id);
      assert.equal(
        coordinator.getState().workspace!.accounts[0].actualBalance,
        8749.5,
      );

      // Verify persisted DB records
      const dbAccAfterAdd = await clientA
        .from('bank_accounts')
        .select('actual_balance')
        .eq('id', checkingId)
        .single();
      assert.equal(Number(dbAccAfterAdd.data?.actual_balance), 8749.5);

      const dbTxAfterAdd = await clientA
        .from('transactions')
        .select('id, amount')
        .eq('id', txAdded.id)
        .single();
      assert.equal(Number(dbTxAfterAdd.data?.amount), 1250.5);

      // 4. Update expense 1250.50 -> 2000.00 via deployed RPC
      await executeUpdateTransaction(coordinator, rpcOnlyDeps, txAdded.id, {
        amount: 2000,
      });
      assert.equal(
        coordinator.getState().workspace!.accounts[0].actualBalance,
        8000,
      );
      const dbAccAfterUpdate = await clientA
        .from('bank_accounts')
        .select('actual_balance')
        .eq('id', checkingId)
        .single();
      assert.equal(Number(dbAccAfterUpdate.data?.actual_balance), 8000);

      // 6. Delete expense via deployed RPC -> balance restored to 10000
      await executeDeleteTransaction(coordinator, rpcOnlyDeps, txAdded.id);
      assert.equal(coordinator.getState().workspace!.transactions.length, 0);
      assert.equal(
        coordinator.getState().workspace!.accounts[0].actualBalance,
        10000,
      );
      const dbAccAfterDel = await clientA
        .from('bank_accounts')
        .select('actual_balance')
        .eq('id', checkingId)
        .single();
      assert.equal(Number(dbAccAfterDel.data?.actual_balance), 10000);

      const dbTxAfterDel = await clientA
        .from('transactions')
        .select('id')
        .eq('id', txAdded.id)
        .maybeSingle();
      assert.equal(dbTxAfterDel.data, null);

      // 8. Idempotency: identical repeated add applies financial effect only once
      const idemId = generateUuid();
      createdTxIds.push(idemId);
      const idemTx: Transaction = {
        id: idemId,
        userId: userAId,
        kind: 'expense',
        transactionNature: 'standard',
        amount: 500,
        currency: 'INR',
        category: 'Dining & Chai',
        description: 'Idempotent coffee',
        occurredAt: '2026-12-16',
        accountId: checkingId,
        provenance: 'user_entered',
        createdAt: '2026-12-16T00:00:00Z',
        updatedAt: '2026-12-16T00:00:00Z',
      };
      await addTransactionAtomicRpc(clientA, idemTx);
      await addTransactionAtomicRpc(clientA, idemTx);
      const dbAccAfterIdem = await clientA
        .from('bank_accounts')
        .select('actual_balance')
        .eq('id', checkingId)
        .single();
      assert.equal(Number(dbAccAfterIdem.data?.actual_balance), 9500);

      // 9. Conflicting payload with existing transaction ID is rejected
      await assert.rejects(
        () => addTransactionAtomicRpc(clientA, { ...idemTx, amount: 999 }),
        /conflicting payload/,
      );

      // 10. Ownership: User B cannot manipulate User A's linked account or delete User A's tx
      await assert.rejects(
        () =>
          addTransactionAtomicRpc(clientB, {
            ...idemTx,
            id: generateUuid(),
            userId: userBId,
            accountId: checkingId,
          }),
        /inaccessible|not found|Ownership/i,
      );
      const delByB = await deleteTransactionAtomicRpc(clientB, userBId, idemId);
      assert.equal(delByB.status, 'not_found_or_inaccessible');

      // 11. DB validation error (over-refund) via deployed RPC rejects without triggering fallback
      const purchaseId = generateUuid();
      createdTxIds.push(purchaseId);
      await addTransactionAtomicRpc(clientA, {
        ...idemTx,
        id: purchaseId,
        amount: 400,
      });
      await assert.rejects(
        () =>
          addTransactionAtomicRpc(clientA, {
            ...idemTx,
            id: generateUuid(),
            kind: 'income',
            transactionNature: 'refund',
            amount: 500,
            originalTransactionId: purchaseId,
          }),
        /exceed the original transaction amount/,
      );
    } finally {
      for (const txId of createdTxIds) {
        await deleteTransactionAtomicRpc(clientA, userAId, txId).catch(() => {});
      }
      await deleteBankAccountRow(clientA, userAId, checkingId).catch(() => {});
      await clientA.auth.signOut();
      await clientB.auth.signOut();
    }
  },
);
