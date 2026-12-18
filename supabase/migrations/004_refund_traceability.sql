-- Additive migration for refund-to-original-transaction traceability (Milestone 1.3).
-- Safe to apply incrementally after 003_financial_domain_rules.sql.
--
-- Existing-to-new data mapping:
--   * Existing `public.transactions` rows remain untouched and receive `original_transaction_id = null`.
--   * Amounts remain `numeric(14, 2)`, preserving exact decimal precision for all supported
--     exponent-2 currencies (INR paise, USD/EUR/GBP/SGD/AUD/CAD cents, AED fils).
--
-- Safe backfill & rollback considerations:
--   * No backfill required for existing standard rows; future refund rows may reference an
--     original expense transaction via `original_transaction_id`.
--   * Rollback: `drop index if exists idx_transactions_original_tx; alter table public.transactions drop column if exists original_transaction_id;`

alter table public.transactions
  add column if not exists original_transaction_id uuid references public.transactions(id) on delete set null;

create index if not exists idx_transactions_original_tx
  on public.transactions (original_transaction_id)
  where original_transaction_id is not null;
