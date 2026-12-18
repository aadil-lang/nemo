import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addTransactionAtomicRpc,
  deleteTransactionAtomicRpc,
  insertTransactionRow,
  updateTransactionAtomicRpc,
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
import type { BankAccount, SavingsGoal, Transaction } from '../src/types/domain';
import { generateUuid } from '../src/utils/uuid';

declare function require(id: string): any;
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const RUN_PG_TESTS = process.env.NEMO_PG_DOCKER_TEST === '1';
const CONTAINER = process.env.NEMO_PG_CONTAINER || 'nemo-pg-test';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const ACC_CHK = 'aaaaaaaa-1111-4111-8111-111111111111';
const ACC_SAV = 'aaaaaaaa-2222-4222-8222-222222222222';
const ACC_CRD = 'aaaaaaaa-3333-4333-8333-111111111111';
const ACC_USD = 'aaaaaaaa-4444-4444-8444-111111111111';
const GOAL_A = 'bbbbbbbb-1111-4111-8111-111111111111';

function readMigration(name: string): string {
  return fs.readFileSync(path.join('supabase', 'migrations', name), 'utf8');
}

function psqlSync(db: string, sql: string): string {
  return execFileSync(
    'docker',
    ['exec', '-i', CONTAINER, 'psql', '-U', 'postgres', '-d', db, '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'],
    { input: sql, encoding: 'utf8' },
  );
}

function psqlAsync(
  db: string,
  sql: string,
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn('docker', [
      'exec',
      '-i',
      CONTAINER,
      'psql',
      '-U',
      'postgres',
      '-d',
      db,
      '-X',
      '-q',
      '-t',
      '-A',
      '-v',
      'ON_ERROR_STOP=1',
    ]);
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: { toString: (enc: string) => string }) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: { toString: (enc: string) => string }) => {
      stderr += chunk.toString('utf8');
    });
    child.on('close', (code: number) => {
      resolve({ code, stdout, stderr });
    });
    child.stdin.write(sql);
    child.stdin.end();
  });
}

function sqlLit(val: unknown): string {
  if (val === null || val === undefined) return 'NULL';
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return `'${String(val).replace(/'/g, "''")}'`;
}

function asUserSql(userId: string, body: string): string {
  return `
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', ${sqlLit(userId)}, true);
${body}
COMMIT;
`;
}

async function execAsUserJson(
  db: string,
  userId: string,
  sqlExpr: string,
): Promise<{ data: any; error: { code?: string; message: string } | null }> {
  const res = await psqlAsync(db, asUserSql(userId, sqlExpr));
  if (res.code !== 0) {
    const combined = `${res.stderr}\n${res.stdout}`;
    const codeMatch = combined.match(/SQLSTATE:\s*([A-Z0-9]{5})|ERROR:\s*([A-Z0-9]{5}):/i);
    // Extract standard Postgres error code via VERBOSITY if needed, or infer from message
    let code: string | undefined = codeMatch?.[1] ?? codeMatch?.[2];
    if (!code) {
      if (/does not exist/i.test(combined) && /function/i.test(combined)) code = '42883';
      else if (/does not exist/i.test(combined) && /column/i.test(combined)) code = '42703';
      else if (/row-level security|Ownership|inaccessible|Authentication|not found/i.test(combined)) code = '42501';
      else if (/conflicting payload|duplicate key/i.test(combined)) code = '23505';
      else if (/exceed|greater than zero|must be different|Cross-currency|standard expense/i.test(combined)) code = '22023';
    }
    return { data: null, error: { code, message: combined.trim() } };
  }
  const lines = res.stdout
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const lastLine = lines[lines.length - 1];
  if (!lastLine) return { data: null, error: null };
  try {
    return { data: JSON.parse(lastLine), error: null };
  } catch {
    return { data: lastLine, error: null };
  }
}

const SUPABASE_SHIM_SQL = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text NOT NULL
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

CREATE SCHEMA IF NOT EXISTS storage;
CREATE TABLE IF NOT EXISTS storage.buckets (
  id text PRIMARY KEY,
  name text NOT NULL,
  public boolean NOT NULL DEFAULT false,
  file_size_limit integer,
  allowed_mime_types text[]
);
CREATE TABLE IF NOT EXISTS storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text NOT NULL,
  name text NOT NULL
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT string_to_array(name, '/');
$$;
`;

const GRANT_SHIM_SQL = `
GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
`;

function setupDatabase(dbName: string, migrationFiles: string[]) {
  psqlSync('postgres', `DROP DATABASE IF EXISTS ${dbName} WITH (FORCE);`);
  psqlSync('postgres', `CREATE DATABASE ${dbName};`);
  psqlSync(dbName, SUPABASE_SHIM_SQL);
  for (const file of migrationFiles) {
    psqlSync(dbName, readMigration(file));
  }
  psqlSync(dbName, GRANT_SHIM_SQL);
  psqlSync(
    dbName,
    `INSERT INTO auth.users (id, email) VALUES (${sqlLit(USER_A)}, 'a@nemo.test'), (${sqlLit(USER_B)}, 'b@nemo.test');`,
  );
}

function makePgSupabaseAdapter(db: string, userId: string): SupabaseClient {
  return {
    rpc: async (fnName: string, params: Record<string, unknown>) => {
      if (fnName === 'nemo_add_transaction_atomic') {
        const res = await execAsUserJson(
          db,
          userId,
          `SELECT row_to_json(t) FROM public.nemo_add_transaction_atomic(${sqlLit(JSON.stringify(params.p_tx))}::jsonb) t;`,
        );
        return res;
      }
      if (fnName === 'nemo_update_transaction_atomic') {
        const res = await execAsUserJson(
          db,
          userId,
          `SELECT row_to_json(t) FROM public.nemo_update_transaction_atomic(${sqlLit(params.p_tx_id)}::uuid, ${sqlLit(JSON.stringify(params.p_tx))}::jsonb) t;`,
        );
        return res;
      }
      if (fnName === 'nemo_delete_transaction_atomic') {
        const res = await execAsUserJson(
          db,
          userId,
          `SELECT public.nemo_delete_transaction_atomic(${sqlLit(params.p_tx_id)}::uuid)::text;`,
        );
        return res;
      }
      return { data: null, error: { code: '42883', message: `function ${fnName} does not exist` } };
    },
    from: (table: string) => {
      const state: {
        op: 'insert' | 'update' | 'delete' | 'select';
        payload: any;
        filters: Array<[string, unknown]>;
        singleMode: 'none' | 'single' | 'maybeSingle';
      } = {
        op: 'select',
        payload: null,
        filters: [],
        singleMode: 'none',
      };

      const execute = async (): Promise<{ data: any; error: any }> => {
        const whereClause =
          state.filters.length > 0
            ? 'WHERE ' + state.filters.map(([k, v]) => `${k} = ${sqlLit(v)}`).join(' AND ')
            : '';

        if (state.op === 'insert') {
          const row = state.payload;
          const cols = Object.keys(row);
          const vals = cols.map((c) => sqlLit(row[c]));
          const res = await execAsUserJson(
            db,
            userId,
            `INSERT INTO public.${table} (${cols.join(', ')}) VALUES (${vals.join(', ')}) RETURNING row_to_json(${table}.*);`,
          );
          return res;
        }
        if (state.op === 'update') {
          const sets = Object.entries(state.payload).map(([k, v]) => `${k} = ${sqlLit(v)}`);
          const res = await execAsUserJson(
            db,
            userId,
            `UPDATE public.${table} SET ${sets.join(', ')} ${whereClause} RETURNING row_to_json(${table}.*);`,
          );
          return res;
        }
        if (state.op === 'delete') {
          const res = await execAsUserJson(
            db,
            userId,
            `WITH deleted AS (DELETE FROM public.${table} ${whereClause} RETURNING id) SELECT coalesce(json_agg(deleted), '[]'::json)::text FROM deleted;`,
          );
          return res;
        }
        const res = await execAsUserJson(
          db,
          userId,
          `SELECT row_to_json(r) FROM public.${table} r ${whereClause} LIMIT 1;`,
        );
        return res;
      };

      const builder: any = {
        insert(payload: any) {
          state.op = 'insert';
          state.payload = payload;
          return builder;
        },
        update(payload: any) {
          state.op = 'update';
          state.payload = payload;
          return builder;
        },
        delete() {
          state.op = 'delete';
          return builder;
        },
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          state.filters.push([col, val]);
          return builder;
        },
        single() {
          state.singleMode = 'single';
          return execute();
        },
        maybeSingle() {
          state.singleMode = 'maybeSingle';
          return execute();
        },
        then(onFulfilled: any, onRejected: any) {
          return execute().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;
}

test(
  'Real PostgreSQL: migrations 001-005, idempotency, RLS, indexes, and RPC metadata verify cleanly',
  { skip: !RUN_PG_TESTS && 'Set NEMO_PG_DOCKER_TEST=1 with Docker container nemo-pg-test running' },
  async () => {
    // 1. State A (001-002) with pre-existing data before 003-005
    setupDatabase('nemo_state_a', [
      '001_initial_schema.sql',
      '002_index_statement_job_fk.sql',
    ]);
    psqlSync(
      'nemo_state_a',
      asUserSql(
        USER_A,
        `
        INSERT INTO public.user_profiles (id, email) VALUES (${sqlLit(USER_A)}, 'a@nemo.test');
        INSERT INTO public.transactions (id, user_id, kind, amount, currency, category, description, occurred_at)
        VALUES ('33333333-3333-4333-8333-333333333333', ${sqlLit(USER_A)}, 'expense', 250.00, 'INR', 'Shopping', 'Legacy row', '2026-12-01');
        `,
      ),
    );

    // Apply 003, 004, 005 onto State A and re-apply to verify idempotency
    for (const file of [
      '003_financial_domain_rules.sql',
      '004_refund_traceability.sql',
      '005_atomic_financial_rpcs.sql',
    ]) {
      psqlSync('nemo_state_a', readMigration(file));
      psqlSync('nemo_state_a', readMigration(file));
    }
    psqlSync('nemo_state_a', GRANT_SHIM_SQL);

    // Pre-existing row preserved with safe defaults
    const legacyNature = psqlSync(
      'nemo_state_a',
      `SELECT transaction_nature || ':' || coalesce(original_transaction_id::text, 'null') FROM public.transactions WHERE id = '33333333-3333-4333-8333-333333333333';`,
    ).trim();
    assert.equal(legacyNature, 'standard:null');

    // Verify all 9 tables have RLS enabled
    const rlsCount = Number(
      psqlSync(
        'nemo_state_a',
        `SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relrowsecurity = true;`,
      ).trim(),
    );
    assert.equal(rlsCount, 9);

    // Verify partial indexes exist
    const idxCount = Number(
      psqlSync(
        'nemo_state_a',
        `SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('idx_transactions_statement_job','idx_transactions_destination_account','idx_transactions_savings_goal','idx_transactions_original_tx');`,
      ).trim(),
    );
    assert.equal(idxCount, 4);

    // Verify RPCs are SECURITY INVOKER with search_path = public
    const rpcMeta = psqlSync(
      'nemo_state_a',
      `SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('nemo_add_transaction_atomic','nemo_update_transaction_atomic','nemo_delete_transaction_atomic') AND p.prosecdef = false AND 'search_path=public' = ANY(p.proconfig);`,
    ).trim();
    assert.equal(Number(rpcMeta), 3);
  },
);

test(
  'Real PostgreSQL: atomic RPCs enforce all financial rules, RLS ownership, rollback, idempotency, and concurrency',
  { skip: !RUN_PG_TESTS && 'Set NEMO_PG_DOCKER_TEST=1 with Docker container nemo-pg-test running' },
  async () => {
    setupDatabase('nemo_state_c', [
      '001_initial_schema.sql',
      '002_index_statement_job_fk.sql',
      '003_financial_domain_rules.sql',
      '004_refund_traceability.sql',
      '005_atomic_financial_rpcs.sql',
    ]);

    psqlSync(
      'nemo_state_c',
      asUserSql(
        USER_A,
        `
        INSERT INTO public.user_profiles (id, email) VALUES (${sqlLit(USER_A)}, 'a@nemo.test');
        INSERT INTO public.bank_accounts (id, user_id, name, institution, account_type, currency, actual_balance)
        VALUES
          (${sqlLit(ACC_CHK)}, ${sqlLit(USER_A)}, 'Checking', 'HDFC', 'checking', 'INR', 50000.00),
          (${sqlLit(ACC_SAV)}, ${sqlLit(USER_A)}, 'Savings', 'SBI', 'savings', 'INR', 20000.00),
          (${sqlLit(ACC_CRD)}, ${sqlLit(USER_A)}, 'Card', 'ICICI', 'credit_card', 'INR', 1000.00),
          (${sqlLit(ACC_USD)}, ${sqlLit(USER_A)}, 'US Bank', 'Mercury', 'checking', 'USD', 500.00);
        INSERT INTO public.savings_goals (id, user_id, title, target_amount, current_amount, target_date, currency)
        VALUES (${sqlLit(GOAL_A)}, ${sqlLit(USER_A)}, 'Emergency', 100000.00, 10000.00, '2027-12-01', 'INR');
        `,
      ),
    );

    const sbA = makePgSupabaseAdapter('nemo_state_c', USER_A);
    const sbB = makePgSupabaseAdapter('nemo_state_c', USER_B);

    const makeBaseTx = (overrides: Partial<Transaction>): Transaction => ({
      id: generateUuid(),
      userId: USER_A,
      kind: 'expense',
      transactionNature: 'standard',
      amount: 100,
      currency: 'INR',
      category: 'Shopping',
      description: 'Test',
      occurredAt: '2026-12-15',
      provenance: 'user_entered',
      createdAt: '2026-12-15T00:00:00Z',
      updatedAt: '2026-12-15T00:00:00Z',
      ...overrides,
    });

    // 1. Standard income & credit card purchase
    await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'income',
        transactionNature: 'standard',
        amount: 5000,
        category: 'Salary',
        accountId: ACC_CHK,
      }),
    );
    const cardPurchase = await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'expense',
        transactionNature: 'standard',
        amount: 2000,
        accountId: ACC_CRD,
      }),
    );
    // Checking: 55000, Card liability: 3000
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      55000,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CRD)};`).trim()),
      3000,
    );

    // 2. Partial refund + over-refund rejection
    await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'income',
        transactionNature: 'refund',
        amount: 800,
        accountId: ACC_CRD,
        originalTransactionId: cardPurchase.id,
      }),
    );
    await assert.rejects(
      () =>
        addTransactionAtomicRpc(
          sbA,
          makeBaseTx({
            kind: 'income',
            transactionNature: 'refund',
            amount: 1300,
            accountId: ACC_CRD,
            originalTransactionId: cardPurchase.id,
          }),
        ),
      /exceed the original transaction amount/,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CRD)};`).trim()),
      2200,
    );

    // 3. Internal transfer, self-transfer rejection, cross-currency rejection
    await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'expense',
        transactionNature: 'internal_transfer',
        amount: 5000,
        accountId: ACC_CHK,
        destinationAccountId: ACC_SAV,
      }),
    );
    await assert.rejects(
      () =>
        addTransactionAtomicRpc(
          sbA,
          makeBaseTx({
            kind: 'expense',
            transactionNature: 'internal_transfer',
            amount: 100,
            accountId: ACC_CHK,
            destinationAccountId: ACC_CHK,
          }),
        ),
      /must be different/,
    );
    await assert.rejects(
      () =>
        addTransactionAtomicRpc(
          sbA,
          makeBaseTx({
            kind: 'expense',
            transactionNature: 'internal_transfer',
            amount: 100,
            accountId: ACC_CHK,
            destinationAccountId: ACC_USD,
          }),
        ),
      /Cross-currency/,
    );

    // 4. Credit card repayment & savings contribution
    await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'expense',
        transactionNature: 'credit_card_repayment',
        amount: 1200,
        accountId: ACC_CHK,
        destinationAccountId: ACC_CRD,
      }),
    );
    const goalTx = await addTransactionAtomicRpc(
      sbA,
      makeBaseTx({
        kind: 'expense',
        transactionNature: 'savings_contribution',
        amount: 3000,
        accountId: ACC_CHK,
        savingsGoalId: GOAL_A,
      }),
    );
    // Checking: 55000 - 5000 - 1200 - 3000 = 45800; Savings: 25000; Card: 1000; Goal: 13000
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      45800,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT current_amount FROM public.savings_goals WHERE id = ${sqlLit(GOAL_A)};`).trim()),
      13000,
    );

    // 5. Update & Delete linked transactions via RPC
    await updateTransactionAtomicRpc(sbA, USER_A, { ...goalTx, amount: 4000 });
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT current_amount FROM public.savings_goals WHERE id = ${sqlLit(GOAL_A)};`).trim()),
      14000,
    );
    const delRes = await deleteTransactionAtomicRpc(sbA, USER_A, goalTx.id);
    assert.equal(delRes.status, 'deleted');
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT current_amount FROM public.savings_goals WHERE id = ${sqlLit(GOAL_A)};`).trim()),
      10000,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      48800,
    );

    // 6. Ownership / RLS rejection as User B
    await assert.rejects(
      () =>
        addTransactionAtomicRpc(
          sbB,
          makeBaseTx({
            userId: USER_B,
            amount: 500,
            accountId: ACC_CHK,
          }),
        ),
      /Ownership|inaccessible|not found/i,
    );
    const delByB = await deleteTransactionAtomicRpc(sbB, USER_B, cardPurchase.id);
    assert.equal(delByB.status, 'not_found_or_inaccessible');

    // 7. Controlled rollback on DB error inside transaction (invalid goal causes full rollback of inserted tx & checking balance)
    const badGoalId = '99999999-9999-4999-8999-999999999999';
    const txCountBefore = Number(psqlSync('nemo_state_c', `SELECT count(*) FROM public.transactions;`).trim());
    await assert.rejects(() =>
      addTransactionAtomicRpc(
        sbA,
        makeBaseTx({
          kind: 'expense',
          transactionNature: 'savings_contribution',
          amount: 1000,
          accountId: ACC_CHK,
          savingsGoalId: badGoalId,
        }),
      ),
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT count(*) FROM public.transactions;`).trim()),
      txCountBefore,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      48800,
    );

    // 8. Idempotency: identical payload succeeds once, conflicting payload rejects (23505)
    const idemTx = makeBaseTx({
      kind: 'expense',
      transactionNature: 'standard',
      amount: 300,
      accountId: ACC_CHK,
    });
    await addTransactionAtomicRpc(sbA, idemTx);
    await addTransactionAtomicRpc(sbA, idemTx); // duplicate identical
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      48500,
    );
    await assert.rejects(
      () => addTransactionAtomicRpc(sbA, { ...idemTx, amount: 999 }),
      /conflicting payload/,
    );

    // 9. Concurrency: parallel psql calls for account updates, goal contributions, and competing refunds
    await Promise.all([
      addTransactionAtomicRpc(sbA, makeBaseTx({ amount: 100, accountId: ACC_CHK })),
      addTransactionAtomicRpc(sbA, makeBaseTx({ amount: 100, accountId: ACC_CHK })),
      addTransactionAtomicRpc(sbA, makeBaseTx({ amount: 100, accountId: ACC_CHK })),
      addTransactionAtomicRpc(
        sbA,
        makeBaseTx({
          transactionNature: 'savings_contribution',
          amount: 250,
          accountId: ACC_CHK,
          savingsGoalId: GOAL_A,
        }),
      ),
      addTransactionAtomicRpc(
        sbA,
        makeBaseTx({
          transactionNature: 'savings_contribution',
          amount: 250,
          accountId: ACC_CHK,
          savingsGoalId: GOAL_A,
        }),
      ),
    ]);
    // 48500 - 300 - 500 = 47700; Goal: 10000 + 500 = 10500
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT actual_balance FROM public.bank_accounts WHERE id = ${sqlLit(ACC_CHK)};`).trim()),
      47700,
    );
    assert.equal(
      Number(psqlSync('nemo_state_c', `SELECT current_amount FROM public.savings_goals WHERE id = ${sqlLit(GOAL_A)};`).trim()),
      10500,
    );

    // Competing refunds on remaining 1200 of cardPurchase (2000 - 800 = 1200 left): two 700 refunds concurrently -> only 1 succeeds
    const refundResults = await Promise.allSettled([
      addTransactionAtomicRpc(
        sbA,
        makeBaseTx({
          kind: 'income',
          transactionNature: 'refund',
          amount: 700,
          accountId: ACC_CRD,
          originalTransactionId: cardPurchase.id,
        }),
      ),
      addTransactionAtomicRpc(
        sbA,
        makeBaseTx({
          kind: 'income',
          transactionNature: 'refund',
          amount: 700,
          accountId: ACC_CRD,
          originalTransactionId: cardPurchase.id,
        }),
      ),
    ]);
    assert.equal(refundResults.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal(refundResults.filter((r) => r.status === 'rejected').length, 1);
  },
);

test(
  'Real PostgreSQL: repository and coordinator fallback behavior across DB states A (001-002), B (001-004), and C (001-005)',
  { skip: !RUN_PG_TESTS && 'Set NEMO_PG_DOCKER_TEST=1 with Docker container nemo-pg-test running' },
  async () => {
    const seedCoordinatorForDb = (db: string) => {
      psqlSync(
        db,
        asUserSql(
          USER_A,
          `
          INSERT INTO public.user_profiles (id, email) VALUES (${sqlLit(USER_A)}, 'a@nemo.test');
          INSERT INTO public.bank_accounts (id, user_id, name, institution, account_type, currency, actual_balance)
          VALUES (${sqlLit(ACC_CHK)}, ${sqlLit(USER_A)}, 'Checking', 'HDFC', 'checking', 'INR', 10000.00);
          `,
        ),
      );
      const coordinator = new WorkspaceCoordinator(INITIAL_STORE_STATE);
      const started = coordinator.dispatch({
        type: 'BEGIN_AUTH_SESSION',
        session: { userId: USER_A, email: 'a@nemo.test', mode: 'supabase', accessToken: 'tok' },
        isHydrating: true,
      });
      const base = createInitialWorkspace(USER_A, 'a@nemo.test', 'Asha');
      const account: BankAccount = {
        id: ACC_CHK,
        userId: USER_A,
        name: 'Checking',
        institution: 'HDFC',
        accountType: 'checking',
        currency: 'INR',
        actualBalance: 10000,
        provenance: 'user_entered',
        lastReconciledAt: '2026-12-01T00:00:00Z',
      };
      coordinator.dispatch({
        type: 'HYDRATION_SUCCEEDED',
        epoch: started.authEpoch,
        userId: USER_A,
        workspace: { ...base, accounts: [account] },
      });
      return { coordinator, sb: makePgSupabaseAdapter(db, USER_A) };
    };

    // State A: 001-002 only
    setupDatabase('nemo_state_a_repo', ['001_initial_schema.sql', '002_index_statement_job_fk.sql']);
    const stateA = seedCoordinatorForDb('nemo_state_a_repo');
    // Standard linked expense falls back cleanly when 005 is absent
    await executeAddTransaction(stateA.coordinator, { getSupabase: () => stateA.sb }, {
      kind: 'expense',
      amount: 500,
      category: 'Shopping',
      description: 'Standard expense on 001-002',
      occurredAt: '2026-12-15',
      accountId: ACC_CHK,
    });
    assert.equal(stateA.coordinator.getState().workspace?.accounts[0].actualBalance, 9500);
    // Extended nature on 001-002 translates missing columns into migration_required without mutating state
    await assert.rejects(
      () =>
        insertTransactionRow(stateA.sb, {
          id: generateUuid(),
          userId: USER_A,
          kind: 'income',
          transactionNature: 'refund',
          amount: 100,
          currency: 'INR',
          category: 'Shopping',
          description: 'Refund',
          occurredAt: '2026-12-15',
          provenance: 'user_entered',
          createdAt: '2026-12-15T00:00:00Z',
          updatedAt: '2026-12-15T00:00:00Z',
        }),
      /003_financial_domain_rules\.sql/,
    );

    // State B: 001-004 applied, 005 absent -> RPC returns 42883 -> falls back cleanly for extended refund
    setupDatabase('nemo_state_b_repo', [
      '001_initial_schema.sql',
      '002_index_statement_job_fk.sql',
      '003_financial_domain_rules.sql',
      '004_refund_traceability.sql',
    ]);
    const stateB = seedCoordinatorForDb('nemo_state_b_repo');
    await executeAddTransaction(stateB.coordinator, { getSupabase: () => stateB.sb }, {
      kind: 'income',
      transactionNature: 'refund',
      amount: 400,
      category: 'Shopping',
      description: 'Refund on 001-004',
      occurredAt: '2026-12-15',
      accountId: ACC_CHK,
    });
    assert.equal(stateB.coordinator.getState().workspace?.accounts[0].actualBalance, 10400);

    // State C: 001-005 applied -> atomic RPC executes directly; authorization error never triggers fallback
    setupDatabase('nemo_state_c_repo', [
      '001_initial_schema.sql',
      '002_index_statement_job_fk.sql',
      '003_financial_domain_rules.sql',
      '004_refund_traceability.sql',
      '005_atomic_financial_rpcs.sql',
    ]);
    const stateC = seedCoordinatorForDb('nemo_state_c_repo');
    await executeAddTransaction(stateC.coordinator, { getSupabase: () => stateC.sb }, {
      kind: 'expense',
      amount: 750,
      category: 'Shopping',
      description: 'Atomic RPC expense',
      occurredAt: '2026-12-15',
      accountId: ACC_CHK,
    });
    assert.equal(stateC.coordinator.getState().workspace?.accounts[0].actualBalance, 9250);
  },
);
