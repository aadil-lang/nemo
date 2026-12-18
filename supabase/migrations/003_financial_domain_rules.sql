-- Additive migration for financial domain rules (Milestone 1).
-- Safe to apply incrementally: all new columns have safe defaults or are nullable,
-- preserving compatibility with existing `public.transactions` records.
--
-- Data migration implications:
--   * Existing `public.transactions` rows automatically receive `transaction_nature = 'standard'`.
--   * Existing rows retain `posted_at = null` (reporting period uses `occurred_at`).
--   * No existing amounts (`numeric(14, 2)`) are altered; exact decimal storage is preserved.

alter table public.transactions
  add column if not exists transaction_nature text not null default 'standard'
    check (transaction_nature in (
      'standard',
      'refund',
      'internal_transfer',
      'savings_contribution',
      'credit_card_repayment'
    )),
  add column if not exists posted_at date,
  add column if not exists destination_account_id uuid references public.bank_accounts(id) on delete set null,
  add column if not exists savings_goal_id uuid references public.savings_goals(id) on delete set null;

create index if not exists idx_transactions_destination_account
  on public.transactions (destination_account_id)
  where destination_account_id is not null;

create index if not exists idx_transactions_savings_goal
  on public.transactions (savings_goal_id)
  where savings_goal_id is not null;
