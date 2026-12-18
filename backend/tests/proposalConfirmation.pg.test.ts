import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Pool, PoolClient } from 'pg';

const PG_URL = process.env.NEMO_BACKEND_PG_URL;

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const ACC_A = 'aaaaaaaa-1111-4111-8111-111111111111';
const GOAL_A = 'bbbbbbbb-1111-4111-8111-111111111111';

function readMigration(filename: string): string {
  // Works whether CWD is repo root or backend/
  const direct = path.join(process.cwd(), 'supabase', 'migrations', filename);
  if (fs.existsSync(direct)) return fs.readFileSync(direct, 'utf8');
  return fs.readFileSync(path.join(process.cwd(), '..', 'supabase', 'migrations', filename), 'utf8');
}

async function withAuthUser<T>(
  pool: Pool,
  userId: string,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL ROLE authenticated`);
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
    const res = await fn(client);
    await client.query('COMMIT');
    return res;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

test(
  'nemo_confirm_proposal_atomic enforces atomicity, idempotency, concurrency, and RLS on PostgreSQL 16',
  {
    skip: !PG_URL
      ? 'Set NEMO_BACKEND_PG_URL to a disposable PostgreSQL 16 URL to run atomic proposal DB tests'
      : false,
  },
  async () => {
    const pool = new Pool({ connectionString: PG_URL, max: 6 });

    try {
      // Bootstrap Supabase auth/storage shims & apply migrations 001..006
      await pool.query(`
        CREATE SCHEMA IF NOT EXISTS auth;
        CREATE SCHEMA IF NOT EXISTS storage;
        CREATE TABLE IF NOT EXISTS auth.users (id uuid primary key, email text);
        CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
          SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
        $$;
        CREATE TABLE IF NOT EXISTS storage.buckets (
          id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]
        );
        CREATE TABLE IF NOT EXISTS storage.objects (
          id uuid primary key default gen_random_uuid(), bucket_id text, name text
        );
        CREATE OR REPLACE FUNCTION storage.foldername(name text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
          SELECT string_to_array(name, '/');
        $$;
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            CREATE ROLE authenticated NOLOGIN;
          END IF;
        END $$;
        GRANT USAGE ON SCHEMA public, auth, storage TO authenticated;
      `);

      for (const mig of [
        '001_initial_schema.sql',
        '002_index_statement_job_fk.sql',
        '003_financial_domain_rules.sql',
        '004_refund_traceability.sql',
        '005_atomic_financial_rpcs.sql',
        '006_atomic_proposal_confirmation.sql',
      ]) {
        await pool.query(readMigration(mig));
      }

      await pool.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;`);

      // Seed User A & User B + User A account & goal
      await pool.query(
        `INSERT INTO auth.users (id, email) VALUES ($1, 'a@test.local'), ($2, 'b@test.local') ON CONFLICT (id) DO NOTHING`,
        [USER_A, USER_B],
      );
      await pool.query(
        `INSERT INTO public.user_profiles (id, email, full_name, preferred_name, currency)
         VALUES ($1, 'a@test.local', 'User A', 'A', 'INR'), ($2, 'b@test.local', 'User B', 'B', 'INR')
         ON CONFLICT (id) DO NOTHING`,
        [USER_A, USER_B],
      );
      await pool.query(
        `INSERT INTO public.bank_accounts (id, user_id, name, institution, account_type, currency, actual_balance, provenance)
         VALUES ($1, $2, 'HDFC', 'HDFC', 'checking', 'INR', 10000, 'user_entered')
         ON CONFLICT (id) DO NOTHING`,
        [ACC_A, USER_A],
      );
      await pool.query(
        `INSERT INTO public.savings_goals (id, user_id, title, target_amount, current_amount, target_date, currency, provenance)
         VALUES ($1, $2, 'Emergency Fund', 50000, 10000, '2027-06-01', 'INR', 'user_entered')
         ON CONFLICT (id) DO NOTHING`,
        [GOAL_A, USER_A],
      );

      // 1. Happy path + Idempotency for create_expense
      const msgExpId = '33333333-1111-4111-8111-111111111111';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Confirm expense?', $3::jsonb)`,
          [
            msgExpId,
            USER_A,
            JSON.stringify({
              id: 'prop-exp-1',
              type: 'create_expense',
              summary: 'Add ₹450 lunch',
              payload: { amount: 450, category: 'Dining & Chai', description: 'Lunch', accountId: ACC_A },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );

      const firstRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgExpId, 'prop-exp-1', 1],
        ),
      );
      assert.equal(firstRes.rows[0].res.outcome, 'confirmed');
      const firstEntityId = firstRes.rows[0].res.resultEntityId;

      // Retry (e.g., simulated lost response) must return already_confirmed without duplicating tx
      const retryRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgExpId, 'prop-exp-1', 1],
        ),
      );
      assert.equal(retryRes.rows[0].res.outcome, 'already_confirmed');
      assert.equal(retryRes.rows[0].res.resultEntityId, firstEntityId);

      const balAfterExp = await pool.query<{ actual_balance: string }>(
        `SELECT actual_balance FROM public.bank_accounts WHERE id = $1`,
        [ACC_A],
      );
      assert.equal(Number(balAfterExp.rows[0].actual_balance), 9550);

      // 1b. create_income: verify transaction classification, account balance, execution, audit, and retry idempotency
      const msgIncId = '33333333-1111-4111-8111-111111111112';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Confirm income?', $3::jsonb)`,
          [
            msgIncId,
            USER_A,
            JSON.stringify({
              id: 'prop-inc-1',
              type: 'create_income',
              summary: 'Record ₹2,500 freelance payout',
              payload: { amount: 2500, category: 'Freelance', description: 'Freelance payout', accountId: ACC_A },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );

      const incRes1 = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgIncId, 'prop-inc-1', 1],
        ),
      );
      assert.equal(incRes1.rows[0].res.outcome, 'confirmed');
      const incEntityId = incRes1.rows[0].res.resultEntityId as string;

      const persistedInc = await pool.query<{ kind: string; transaction_nature: string; amount: string }>(
        `SELECT kind, transaction_nature, amount FROM public.transactions WHERE id = $1`,
        [incEntityId],
      );
      assert.equal(persistedInc.rows[0].kind, 'income');
      assert.equal(persistedInc.rows[0].transaction_nature, 'standard');
      assert.equal(Number(persistedInc.rows[0].amount), 2500);

      // Retry must not duplicate income or double-credit account
      const incResRetry = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgIncId, 'prop-inc-1', 1],
        ),
      );
      assert.equal(incResRetry.rows[0].res.outcome, 'already_confirmed');
      assert.equal(incResRetry.rows[0].res.resultEntityId, incEntityId);

      const balAfterInc = await pool.query<{ actual_balance: string }>(
        `SELECT actual_balance FROM public.bank_accounts WHERE id = $1`,
        [ACC_A],
      );
      assert.equal(Number(balAfterInc.rows[0].actual_balance), 12050); // 9550 + 2500

      const auditCount = await pool.query<{ cnt: string }>(
        `SELECT count(*) AS cnt FROM public.ai_action_audit WHERE user_id = $1`,
        [USER_A],
      );
      assert.equal(Number(auditCount.rows[0].cnt), 2);

      // 2. Concurrent confirmation requests on contribute_savings_goal
      const msgGoalContribId = '33333333-2222-4222-8222-222222222222';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Contribute to goal?', $3::jsonb)`,
          [
            msgGoalContribId,
            USER_A,
            JSON.stringify({
              id: 'prop-goal-contrib-1',
              type: 'contribute_savings_goal',
              summary: 'Add ₹2,000 to Emergency Fund',
              payload: { goalId: GOAL_A, amount: 2000 },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );

      const [c1, c2] = await Promise.all([
        withAuthUser(pool, USER_A, (c) =>
          c.query<{ res: Record<string, unknown> }>(
            `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
            [msgGoalContribId, 'prop-goal-contrib-1', 1],
          ),
        ),
        withAuthUser(pool, USER_A, (c) =>
          c.query<{ res: Record<string, unknown> }>(
            `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
            [msgGoalContribId, 'prop-goal-contrib-1', 1],
          ),
        ),
      ]);
      const outcomes = [c1.rows[0].res.outcome, c2.rows[0].res.outcome].sort();
      assert.deepEqual(outcomes, ['already_confirmed', 'confirmed']);

      const goalAfterConcurrent = await pool.query<{ current_amount: string }>(
        `SELECT current_amount FROM public.savings_goals WHERE id = $1`,
        [GOAL_A],
      );
      assert.equal(Number(goalAfterConcurrent.rows[0].current_amount), 12000); // Incremented ONCE, not twice

      // Retry on direct contribute_savings_goal (without accountId) does not increment again
      const goalRetry = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgGoalContribId, 'prop-goal-contrib-1', 1],
        ),
      );
      assert.equal(goalRetry.rows[0].res.outcome, 'already_confirmed');
      const goalAfterRetry = await pool.query<{ current_amount: string }>(
        `SELECT current_amount FROM public.savings_goals WHERE id = $1`,
        [GOAL_A],
      );
      assert.equal(Number(goalAfterRetry.rows[0].current_amount), 12000);

      // 2b. contribute_savings_goal WITH accountId: deducts account, creates savings_contribution tx, increments goal
      const msgGoalWithAccId = '33333333-2222-4222-8222-222222222223';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Transfer to goal?', $3::jsonb)`,
          [
            msgGoalWithAccId,
            USER_A,
            JSON.stringify({
              id: 'prop-goal-contrib-acc-1',
              type: 'contribute_savings_goal',
              summary: 'Transfer ₹1,000 from HDFC to Emergency Fund',
              payload: { goalId: GOAL_A, accountId: ACC_A, amount: 1000 },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );
      const goalAccRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgGoalWithAccId, 'prop-goal-contrib-acc-1', 1],
        ),
      );
      assert.equal(goalAccRes.rows[0].res.outcome, 'confirmed');
      const balAfterGoalAcc = await pool.query<{ actual_balance: string }>(
        `SELECT actual_balance FROM public.bank_accounts WHERE id = $1`,
        [ACC_A],
      );
      assert.equal(Number(balAfterGoalAcc.rows[0].actual_balance), 11050); // 12050 - 1000
      const goalAfterAcc = await pool.query<{ current_amount: string }>(
        `SELECT current_amount FROM public.savings_goals WHERE id = $1`,
        [GOAL_A],
      );
      assert.equal(Number(goalAfterAcc.rows[0].current_amount), 13000); // 12000 + 1000

      // 3. Budget create + update behaviour on same (user_id, category) + User B isolation
      const msgBudgetId = '33333333-3333-4333-8333-333333333333';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Create budget?', $3::jsonb)`,
          [
            msgBudgetId,
            USER_A,
            JSON.stringify({
              id: 'prop-bud-1',
              type: 'create_budget',
              summary: 'Set Groceries budget ₹6,000',
              payload: { category: 'Groceries', monthlyLimit: 6000 },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );
      const budRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgBudgetId, 'prop-bud-1', 1],
        ),
      );
      assert.equal(budRes.rows[0].res.outcome, 'confirmed');

      // Seed User B's Groceries budget to ensure User A's update never touches User B
      await pool.query(
        `INSERT INTO public.budgets (id, user_id, category, monthly_limit, currency, provenance)
         VALUES ('cccccccc-1111-4111-8111-111111111111', $1, 'Groceries', 4000, 'INR', 'user_entered')`,
        [USER_B],
      );

      // Update existing (USER_A, 'Groceries') budget to ₹7,500 via second proposal
      const msgBudgetUpdId = '33333333-3333-4333-8333-333333333334';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Update budget?', $3::jsonb)`,
          [
            msgBudgetUpdId,
            USER_A,
            JSON.stringify({
              id: 'prop-bud-2',
              type: 'create_budget',
              summary: 'Update Groceries budget ₹7,500',
              payload: { category: 'Groceries', monthlyLimit: 7500 },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );
      const budUpdRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgBudgetUpdId, 'prop-bud-2', 1],
        ),
      );
      assert.equal(budUpdRes.rows[0].res.outcome, 'confirmed');

      // Retry does not duplicate budget
      const budUpdRetry = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgBudgetUpdId, 'prop-bud-2', 1],
        ),
      );
      assert.equal(budUpdRetry.rows[0].res.outcome, 'already_confirmed');

      const budgetsA = await pool.query<{ monthly_limit: string }>(
        `SELECT monthly_limit FROM public.budgets WHERE user_id = $1 AND category = 'Groceries'`,
        [USER_A],
      );
      assert.equal(budgetsA.rows.length, 1);
      assert.equal(Number(budgetsA.rows[0].monthly_limit), 7500);

      const budgetsB = await pool.query<{ monthly_limit: string }>(
        `SELECT monthly_limit FROM public.budgets WHERE user_id = $1 AND category = 'Groceries'`,
        [USER_B],
      );
      assert.equal(Number(budgetsB.rows[0].monthly_limit), 4000);

      const msgNewGoalId = '33333333-4444-4444-8444-444444444444';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Create goal?', $3::jsonb)`,
          [
            msgNewGoalId,
            USER_A,
            JSON.stringify({
              id: 'prop-new-goal-1',
              type: 'create_savings_goal',
              summary: 'Create Laptop goal',
              payload: { title: 'Laptop', targetAmount: 80000, targetDate: '2027-12-01' },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );
      const newGoalRes = await withAuthUser(pool, USER_A, (c) =>
        c.query<{ res: Record<string, unknown> }>(
          `SELECT public.nemo_confirm_proposal_atomic($1, $2, $3) AS res`,
          [msgNewGoalId, 'prop-new-goal-1', 1],
        ),
      );
      assert.equal(newGoalRes.rows[0].res.outcome, 'confirmed');

      // 4. Validation & Security failures: wrong owner, stale version, wrong proposalId, cancelled, unsupported
      await assert.rejects(() =>
        withAuthUser(pool, USER_B, (c) =>
          c.query(`SELECT public.nemo_confirm_proposal_atomic($1, $2, $3)`, [
            msgExpId,
            'prop-exp-1',
            1,
          ]),
        ),
      );

      const msgEditedId = '33333333-5555-4555-8555-555555555555';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Edited proposal', $3::jsonb)`,
          [
            msgEditedId,
            USER_A,
            JSON.stringify({
              id: 'prop-edited-1',
              type: 'create_expense',
              summary: 'Add ₹600 dinner',
              payload: { amount: 600, category: 'Dining & Chai', description: 'Dinner' },
              status: 'pending_confirmation',
              version: 2,
            }),
          ],
        ),
      );

      // Stale version (1 instead of 2) rejected
      await assert.rejects(() =>
        withAuthUser(pool, USER_A, (c) =>
          c.query(`SELECT public.nemo_confirm_proposal_atomic($1, $2, $3)`, [
            msgEditedId,
            'prop-edited-1',
            1,
          ]),
        ),
      );

      // Wrong proposal ID rejected
      await assert.rejects(() =>
        withAuthUser(pool, USER_A, (c) =>
          c.query(`SELECT public.nemo_confirm_proposal_atomic($1, $2, $3)`, [
            msgEditedId,
            'wrong-id',
            2,
          ]),
        ),
      );

      // Cancelled proposal rejected
      const msgCancelledId = '33333333-6666-4666-8666-666666666666';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Cancelled', $3::jsonb)`,
          [
            msgCancelledId,
            USER_A,
            JSON.stringify({
              id: 'prop-cancel-1',
              type: 'create_expense',
              summary: 'Add ₹100',
              payload: { amount: 100 },
              status: 'cancelled',
              version: 1,
            }),
          ],
        ),
      );
      await assert.rejects(() =>
        withAuthUser(pool, USER_A, (c) =>
          c.query(`SELECT public.nemo_confirm_proposal_atomic($1, $2, $3)`, [
            msgCancelledId,
            'prop-cancel-1',
            1,
          ]),
        ),
      );

      // 5. Rollback atomicity when audit insertion fails
      const msgRollbackId = '33333333-7777-4777-8777-777777777777';
      await withAuthUser(pool, USER_A, (c) =>
        c.query(
          `INSERT INTO public.ai_messages (id, user_id, role, content, proposal)
           VALUES ($1, $2, 'nemo', 'Rollback test', $3::jsonb)`,
          [
            msgRollbackId,
            USER_A,
            JSON.stringify({
              id: 'prop-rollback-1',
              type: 'create_expense',
              summary: 'Add ₹999',
              payload: { amount: 999, category: 'Other', description: 'Rollback check', accountId: ACC_A },
              status: 'pending_confirmation',
              version: 1,
            }),
          ],
        ),
      );

      await pool.query(`
        CREATE OR REPLACE FUNCTION public._test_fail_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Simulated audit insert failure';
        END $$;
        CREATE TRIGGER trg_fail_audit BEFORE INSERT ON public.ai_action_audit
          FOR EACH ROW EXECUTE FUNCTION public._test_fail_audit();
      `);

      await assert.rejects(() =>
        withAuthUser(pool, USER_A, (c) =>
          c.query(`SELECT public.nemo_confirm_proposal_atomic($1, $2, $3)`, [
            msgRollbackId,
            'prop-rollback-1',
            1,
          ]),
        ),
      );

      await pool.query(`
        DROP TRIGGER trg_fail_audit ON public.ai_action_audit;
        DROP FUNCTION public._test_fail_audit();
      `);

      // Balance must still be 11050 (999 rolled back) and proposal still pending_confirmation
      const balAfterRollback = await pool.query<{ actual_balance: string }>(
        `SELECT actual_balance FROM public.bank_accounts WHERE id = $1`,
        [ACC_A],
      );
      assert.equal(Number(balAfterRollback.rows[0].actual_balance), 11050);

      const msgAfterRollback = await pool.query<{ status: string }>(
        `SELECT proposal->>'status' AS status FROM public.ai_messages WHERE id = $1`,
        [msgRollbackId],
      );
      assert.equal(msgAfterRollback.rows[0].status, 'pending_confirmation');
    } finally {
      await pool.end();
    }
  },
);
