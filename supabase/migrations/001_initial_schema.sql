-- NEMO Personal Finance Companion — Initial Supabase PostgreSQL Schema
-- Enforces strict user-level data isolation via Row-Level Security (RLS)
-- following Supabase Postgres best practices (`to authenticated`, `(select auth.uid())`, indexed FKs).

create extension if not exists "pgcrypto";

-- 1. User Profiles & Consent
create table if not exists public.user_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  preferred_name text not null default '',
  country text not null default 'IN',
  currency text not null default 'INR',
  locale text not null default 'en-IN',
  financial_period_start_day integer not null default 1 check (financial_period_start_day between 1 and 28),
  employment_type text not null default '',
  financial_literacy_level text not null default 'beginner' check (financial_literacy_level in ('beginner', 'intermediate', 'confident')),
  primary_challenges jsonb not null default '[]'::jsonb,
  monthly_savings_target numeric(14, 2) not null default 0 check (monthly_savings_target >= 0),
  existing_debt_total numeric(14, 2) not null default 0 check (existing_debt_total >= 0),
  monthly_debt_payment numeric(14, 2) not null default 0 check (monthly_debt_payment >= 0),
  theme_preference text not null default 'light' check (theme_preference in ('light', 'dark')),
  reduced_motion_override boolean not null default false,
  notifications jsonb not null default '{"budgetWarnings":true,"billReminders":true,"goalMilestones":true,"weeklyCalmSummary":true}'::jsonb,
  consent_financial_processing boolean not null default false,
  consent_ai_context boolean not null default false,
  consent_statement_parsing boolean not null default false,
  consent_version text not null default '1.0',
  consented_at timestamptz,
  onboarding_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_profiles enable row level security;

create policy "user_profiles_select_own" on public.user_profiles
  for select to authenticated
  using ((select auth.uid()) = id);

create policy "user_profiles_insert_own" on public.user_profiles
  for insert to authenticated
  with check ((select auth.uid()) = id);

create policy "user_profiles_update_own" on public.user_profiles
  for update to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- 2. Bank Accounts (Actual / Reconciled Balances)
create table if not exists public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  institution text not null default '',
  account_type text not null check (account_type in ('checking', 'savings', 'credit_card', 'cash')),
  currency text not null default 'INR',
  actual_balance numeric(14, 2) not null default 0,
  provenance text not null default 'user_entered' check (provenance in ('verified', 'user_entered', 'imported')),
  last_reconciled_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_bank_accounts_user on public.bank_accounts (user_id);

alter table public.bank_accounts enable row level security;

create policy "bank_accounts_select_own" on public.bank_accounts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "bank_accounts_insert_own" on public.bank_accounts
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "bank_accounts_update_own" on public.bank_accounts
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "bank_accounts_delete_own" on public.bank_accounts
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 3. Income Sources
create table if not exists public.income_sources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  amount numeric(14, 2) not null check (amount >= 0),
  currency text not null default 'INR',
  frequency text not null check (frequency in ('monthly', 'biweekly', 'weekly', 'quarterly', 'annual', 'irregular')),
  category text not null default 'Salary',
  is_active boolean not null default true,
  provenance text not null default 'user_entered' check (provenance in ('verified', 'user_entered', 'imported', 'calculated', 'estimated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_income_sources_user on public.income_sources (user_id);

alter table public.income_sources enable row level security;

create policy "income_sources_select_own" on public.income_sources
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "income_sources_insert_own" on public.income_sources
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "income_sources_update_own" on public.income_sources
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "income_sources_delete_own" on public.income_sources
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 4. Bank Statement Processing Jobs
create table if not exists public.statement_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  file_size_bytes integer not null check (file_size_bytes > 0),
  storage_path text,
  stage text not null check (stage in (
    'uploading', 'validating', 'extracting_text', 'extracting_transactions',
    'classifying', 'detecting_duplicates', 'awaiting_review', 'persisting', 'completed', 'failed'
  )),
  progress_pct integer not null default 0 check (progress_pct between 0 and 100),
  error_message text,
  candidates jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_statement_jobs_user on public.statement_jobs (user_id, created_at desc);

alter table public.statement_jobs enable row level security;

create policy "statement_jobs_select_own" on public.statement_jobs
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "statement_jobs_insert_own" on public.statement_jobs
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "statement_jobs_update_own" on public.statement_jobs
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "statement_jobs_delete_own" on public.statement_jobs
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Transactions (Income & Expenses)
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('income', 'expense')),
  amount numeric(14, 2) not null check (amount > 0),
  currency text not null default 'INR',
  category text not null,
  description text not null,
  merchant text,
  occurred_at date not null,
  account_id uuid references public.bank_accounts(id) on delete set null,
  provenance text not null default 'user_entered' check (provenance in ('verified', 'user_entered', 'imported', 'calculated', 'estimated')),
  statement_job_id uuid references public.statement_jobs(id) on delete set null,
  fingerprint text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_transactions_user_date on public.transactions (user_id, occurred_at desc);
create index if not exists idx_transactions_fingerprint on public.transactions (user_id, fingerprint);
create index if not exists idx_transactions_account on public.transactions (account_id) where account_id is not null;

alter table public.transactions enable row level security;

create policy "transactions_select_own" on public.transactions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "transactions_insert_own" on public.transactions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "transactions_update_own" on public.transactions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "transactions_delete_own" on public.transactions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 6. Budgets
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null,
  monthly_limit numeric(14, 2) not null check (monthly_limit > 0),
  currency text not null default 'INR',
  alert_threshold_pct integer not null default 80 check (alert_threshold_pct between 1 and 100),
  provenance text not null default 'user_entered' check (provenance in ('verified', 'user_entered', 'imported', 'calculated', 'estimated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, category)
);

create index if not exists idx_budgets_user on public.budgets (user_id);

alter table public.budgets enable row level security;

create policy "budgets_select_own" on public.budgets
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "budgets_insert_own" on public.budgets
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "budgets_update_own" on public.budgets
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "budgets_delete_own" on public.budgets
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 7. Savings Goals
create table if not exists public.savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  target_amount numeric(14, 2) not null check (target_amount > 0),
  current_amount numeric(14, 2) not null default 0 check (current_amount >= 0),
  target_date date not null,
  currency text not null default 'INR',
  provenance text not null default 'user_entered' check (provenance in ('verified', 'user_entered', 'imported', 'calculated', 'estimated')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_savings_goals_user on public.savings_goals (user_id);

alter table public.savings_goals enable row level security;

create policy "savings_goals_select_own" on public.savings_goals
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "savings_goals_insert_own" on public.savings_goals
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "savings_goals_update_own" on public.savings_goals
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "savings_goals_delete_own" on public.savings_goals
  for delete to authenticated using ((select auth.uid()) = user_id);

-- 8. AI Companion Conversations & Mutation Audit Trail
create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user', 'nemo', 'system')),
  content text not null,
  nemo_state text,
  follow_up_suggestions jsonb not null default '[]'::jsonb,
  proposal jsonb,
  grounded_facts jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_messages_user_created on public.ai_messages (user_id, created_at asc);

alter table public.ai_messages enable row level security;

create policy "ai_messages_select_own" on public.ai_messages
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "ai_messages_insert_own" on public.ai_messages
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "ai_messages_update_own" on public.ai_messages
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "ai_messages_delete_own" on public.ai_messages
  for delete to authenticated using ((select auth.uid()) = user_id);

create table if not exists public.ai_action_audit (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action_type text not null,
  payload jsonb not null,
  user_confirmed boolean not null default false,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_action_audit_user on public.ai_action_audit (user_id, created_at desc);

alter table public.ai_action_audit enable row level security;

create policy "ai_action_audit_select_own" on public.ai_action_audit
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "ai_action_audit_insert_own" on public.ai_action_audit
  for insert to authenticated with check ((select auth.uid()) = user_id and user_confirmed = true);

-- 9. Private Storage Bucket for Bank Statements
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('bank-statements', 'bank-statements', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;

create policy "bank_statements_user_folder_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'bank-statements'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "bank_statements_user_folder_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'bank-statements'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "bank_statements_user_folder_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'bank-statements'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  )
  with check (
    bucket_id = 'bank-statements'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );

create policy "bank_statements_user_folder_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'bank-statements'
    and (select auth.uid())::text = (storage.foldername(name))[1]
  );
