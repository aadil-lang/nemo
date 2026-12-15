-- Cover foreign key transactions.statement_job_id for join/delete performance
create index if not exists idx_transactions_statement_job
  on public.transactions (statement_job_id)
  where statement_job_id is not null;
