-- Additive migration for atomic linked financial operations (Milestone 1.3B).
-- Prerequisites: 001_initial_schema.sql, 003_financial_domain_rules.sql, 004_refund_traceability.sql.
--
-- Security & Concurrency:
--   * SECURITY INVOKER + explicit auth.uid() checks enforce caller RLS policies.
--   * Row-level FOR UPDATE locks on transactions, bank_accounts, and savings_goals
--     prevent concurrent balance/goal lost updates.
--   * Duplicate add requests with the same (id, user_id) return idempotently.
--   * All writes execute inside a single PostgreSQL transaction (automatic rollback on any error).
--
-- Rollback:
--   drop function if exists public.nemo_delete_transaction_atomic(uuid);
--   drop function if exists public.nemo_update_transaction_atomic(uuid, jsonb);
--   drop function if exists public.nemo_add_transaction_atomic(jsonb);

create or replace function public._nemo_lock_linked_resources(
  p_user_id uuid,
  p_account_ids uuid[],
  p_goal_ids uuid[]
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_clean_accounts uuid[];
  v_clean_goals uuid[];
  v_locked_count integer;
begin
  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_clean_accounts
  from unnest(p_account_ids) as x
  where x is not null;

  if cardinality(v_clean_accounts) > 0 then
    select count(*)
    into v_locked_count
    from (
      select id
      from public.bank_accounts
      where user_id = p_user_id and id = any(v_clean_accounts)
      order by id asc
      for update
    ) s;

    if v_locked_count <> cardinality(v_clean_accounts) then
      raise exception 'Linked account not found or inaccessible under RLS.' using errcode = '42501';
    end if;
  end if;

  select coalesce(array_agg(distinct x order by x), array[]::uuid[])
  into v_clean_goals
  from unnest(p_goal_ids) as x
  where x is not null;

  if cardinality(v_clean_goals) > 0 then
    select count(*)
    into v_locked_count
    from (
      select id
      from public.savings_goals
      where user_id = p_user_id and id = any(v_clean_goals)
      order by id asc
      for update
    ) g;

    if v_locked_count <> cardinality(v_clean_goals) then
      raise exception 'Linked savings goal not found or inaccessible under RLS.' using errcode = '42501';
    end if;
  end if;
end;
$$;

create or replace function public._nemo_apply_tx_effects(
  p_user_id uuid,
  p_kind text,
  p_nature text,
  p_amount numeric,
  p_tx_currency text,
  p_account_id uuid,
  p_destination_account_id uuid,
  p_savings_goal_id uuid,
  p_direction integer
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_src_acc public.bank_accounts%rowtype;
  v_dst_acc public.bank_accounts%rowtype;
  v_goal public.savings_goals%rowtype;
  v_src_delta numeric(14, 2) := 0;
  v_dst_delta numeric(14, 2) := 0;
begin
  if p_account_id is not null then
    select * into v_src_acc
    from public.bank_accounts
    where id = p_account_id and user_id = p_user_id
    for update;

    if not found then
      raise exception 'Source account not found or inaccessible under RLS.' using errcode = '42501';
    end if;

    if v_src_acc.currency <> p_tx_currency then
      raise exception 'Cross-currency account transaction (% vs %) is not supported.', p_tx_currency, v_src_acc.currency using errcode = '22023';
    end if;

    if p_nature = 'standard' then
      if p_kind = 'expense' then
        v_src_delta := case when v_src_acc.account_type = 'credit_card' then p_amount else -p_amount end;
      else
        v_src_delta := case when v_src_acc.account_type = 'credit_card' then -p_amount else p_amount end;
      end if;
    elsif p_nature = 'refund' then
      v_src_delta := case when v_src_acc.account_type = 'credit_card' then -p_amount else p_amount end;
    elsif p_nature in ('internal_transfer', 'credit_card_repayment', 'savings_contribution') then
      v_src_delta := case when v_src_acc.account_type = 'credit_card' then p_amount else -p_amount end;
    end if;

    update public.bank_accounts
    set actual_balance = actual_balance + (p_direction * v_src_delta),
        last_reconciled_at = now(),
        updated_at = now()
    where id = v_src_acc.id and user_id = p_user_id;
  end if;

  if p_destination_account_id is not null then
    select * into v_dst_acc
    from public.bank_accounts
    where id = p_destination_account_id and user_id = p_user_id
    for update;

    if not found then
      raise exception 'Destination account not found or inaccessible under RLS.' using errcode = '42501';
    end if;

    if v_dst_acc.currency <> p_tx_currency then
      raise exception 'Cross-currency transfer (% vs %) is not supported.', p_tx_currency, v_dst_acc.currency using errcode = '22023';
    end if;

    if p_nature in ('internal_transfer', 'savings_contribution') then
      v_dst_delta := case when v_dst_acc.account_type = 'credit_card' then -p_amount else p_amount end;
    elsif p_nature = 'credit_card_repayment' then
      v_dst_delta := -p_amount;
    end if;

    if v_dst_delta <> 0 then
      update public.bank_accounts
      set actual_balance = actual_balance + (p_direction * v_dst_delta),
          last_reconciled_at = now(),
          updated_at = now()
      where id = v_dst_acc.id and user_id = p_user_id;
    end if;
  end if;

  if p_nature = 'savings_contribution' and p_savings_goal_id is not null then
    select * into v_goal
    from public.savings_goals
    where id = p_savings_goal_id and user_id = p_user_id
    for update;

    if not found then
      raise exception 'Savings goal not found or inaccessible under RLS.' using errcode = '42501';
    end if;

    update public.savings_goals
    set current_amount = greatest(0, current_amount + (p_direction * p_amount)),
        updated_at = now()
    where id = v_goal.id and user_id = p_user_id;
  end if;
end;
$$;

create or replace function public._nemo_validate_tx_rules(
  p_user_id uuid,
  p_tx_id uuid,
  p_nature text,
  p_amount numeric,
  p_account_id uuid,
  p_destination_account_id uuid,
  p_original_tx_id uuid
) returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_orig public.transactions%rowtype;
  v_prior_refunds numeric(14, 2);
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Transaction amount must be greater than zero.' using errcode = '22023';
  end if;

  if p_nature in ('internal_transfer', 'credit_card_repayment')
     and p_account_id is not null
     and p_destination_account_id is not null
     and p_account_id = p_destination_account_id then
    raise exception 'Source and destination accounts must be different.' using errcode = '22023';
  end if;

  if p_nature = 'refund' and p_original_tx_id is not null then
    select * into v_orig
    from public.transactions
    where id = p_original_tx_id and user_id = p_user_id
    for update;

    if not found then
      raise exception 'Original transaction not found or inaccessible.' using errcode = '42501';
    end if;

    if v_orig.kind <> 'expense' or v_orig.transaction_nature <> 'standard' then
      raise exception 'Refunds can only be linked to a standard expense transaction.' using errcode = '22023';
    end if;

    select coalesce(sum(amount), 0) into v_prior_refunds
    from public.transactions
    where user_id = p_user_id
      and id <> p_tx_id
      and transaction_nature = 'refund'
      and original_transaction_id = p_original_tx_id;

    if (v_prior_refunds + p_amount) > v_orig.amount then
      raise exception 'Refund total cannot exceed the original transaction amount.' using errcode = '22023';
    end if;
  end if;
end;
$$;

create or replace function public.nemo_add_transaction_atomic(p_tx jsonb)
returns public.transactions
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tx_id uuid := coalesce((p_tx->>'id')::uuid, gen_random_uuid());
  v_existing public.transactions%rowtype;
  v_inserted public.transactions%rowtype;
  v_kind text := p_tx->>'kind';
  v_nature text := coalesce(p_tx->>'transaction_nature', 'standard');
  v_amount numeric(14, 2) := (p_tx->>'amount')::numeric(14, 2);
  v_currency text := coalesce(p_tx->>'currency', 'INR');
  v_account_id uuid := nullif(p_tx->>'account_id', '')::uuid;
  v_dst_id uuid := nullif(p_tx->>'destination_account_id', '')::uuid;
  v_goal_id uuid := nullif(p_tx->>'savings_goal_id', '')::uuid;
  v_orig_id uuid := nullif(p_tx->>'original_transaction_id', '')::uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if (p_tx ? 'user_id') and (p_tx->>'user_id')::uuid <> v_user_id then
    raise exception 'Ownership validation failed.' using errcode = '42501';
  end if;

  -- Idempotent duplicate request check (rejects conflicting payloads for same ID)
  select * into v_existing
  from public.transactions
  where id = v_tx_id and user_id = v_user_id;
  if found then
    if v_existing.kind is distinct from v_kind
       or v_existing.transaction_nature is distinct from v_nature
       or v_existing.amount is distinct from v_amount
       or v_existing.currency is distinct from v_currency
       or v_existing.occurred_at is distinct from (p_tx->>'occurred_at')::date
       or v_existing.account_id is distinct from v_account_id
       or v_existing.destination_account_id is distinct from v_dst_id
       or v_existing.savings_goal_id is distinct from v_goal_id then
      raise exception 'Transaction ID already exists with conflicting payload.' using errcode = '23505';
    end if;
    return v_existing;
  end if;

  perform public._nemo_validate_tx_rules(
    v_user_id, v_tx_id, v_nature, v_amount, v_account_id, v_dst_id, v_orig_id
  );

  -- Acquire FOR UPDATE locks in deterministic order BEFORE inserting into transactions
  -- to prevent KEY SHARE -> FOR UPDATE lock-upgrade deadlocks under concurrency.
  perform public._nemo_lock_linked_resources(
    v_user_id,
    array[v_account_id, v_dst_id],
    case when v_nature = 'savings_contribution' then array[v_goal_id] else array[]::uuid[] end
  );

  insert into public.transactions (
    id, user_id, kind, transaction_nature, amount, currency,
    category, description, merchant, occurred_at, posted_at,
    account_id, destination_account_id, savings_goal_id, original_transaction_id,
    provenance, statement_job_id, fingerprint, created_at, updated_at
  ) values (
    v_tx_id,
    v_user_id,
    v_kind,
    v_nature,
    v_amount,
    v_currency,
    p_tx->>'category',
    p_tx->>'description',
    nullif(p_tx->>'merchant', ''),
    (p_tx->>'occurred_at')::date,
    nullif(p_tx->>'posted_at', '')::date,
    v_account_id,
    v_dst_id,
    v_goal_id,
    v_orig_id,
    coalesce(p_tx->>'provenance', 'user_entered'),
    nullif(p_tx->>'statement_job_id', '')::uuid,
    nullif(p_tx->>'fingerprint', ''),
    coalesce((p_tx->>'created_at')::timestamptz, now()),
    coalesce((p_tx->>'updated_at')::timestamptz, now())
  )
  returning * into v_inserted;

  perform public._nemo_apply_tx_effects(
    v_user_id, v_kind, v_nature, v_amount, v_currency,
    v_account_id, v_dst_id, v_goal_id, 1
  );

  return v_inserted;
end;
$$;

create or replace function public.nemo_update_transaction_atomic(p_tx_id uuid, p_tx jsonb)
returns public.transactions
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_old public.transactions%rowtype;
  v_updated public.transactions%rowtype;
  v_kind text;
  v_nature text;
  v_amount numeric(14, 2);
  v_currency text;
  v_account_id uuid;
  v_dst_id uuid;
  v_goal_id uuid;
  v_orig_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into v_old
  from public.transactions
  where id = p_tx_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Transaction not found or inaccessible.' using errcode = '42501';
  end if;

  v_kind := coalesce(p_tx->>'kind', v_old.kind);
  v_nature := coalesce(p_tx->>'transaction_nature', v_old.transaction_nature);
  v_amount := coalesce((p_tx->>'amount')::numeric(14, 2), v_old.amount);
  v_currency := coalesce(p_tx->>'currency', v_old.currency);
  v_account_id := case when p_tx ? 'account_id' then nullif(p_tx->>'account_id', '')::uuid else v_old.account_id end;
  v_dst_id := case when p_tx ? 'destination_account_id' then nullif(p_tx->>'destination_account_id', '')::uuid else v_old.destination_account_id end;
  v_goal_id := case when p_tx ? 'savings_goal_id' then nullif(p_tx->>'savings_goal_id', '')::uuid else v_old.savings_goal_id end;
  v_orig_id := case when p_tx ? 'original_transaction_id' then nullif(p_tx->>'original_transaction_id', '')::uuid else v_old.original_transaction_id end;

  perform public._nemo_lock_linked_resources(
    v_user_id,
    array[v_old.account_id, v_old.destination_account_id, v_account_id, v_dst_id],
    array[v_old.savings_goal_id, v_goal_id]
  );

  perform public._nemo_apply_tx_effects(
    v_user_id, v_old.kind, v_old.transaction_nature, v_old.amount, v_old.currency,
    v_old.account_id, v_old.destination_account_id, v_old.savings_goal_id, -1
  );

  perform public._nemo_validate_tx_rules(
    v_user_id, p_tx_id, v_nature, v_amount, v_account_id, v_dst_id, v_orig_id
  );

  update public.transactions
  set kind = v_kind,
      transaction_nature = v_nature,
      amount = v_amount,
      currency = v_currency,
      category = coalesce(p_tx->>'category', v_old.category),
      description = coalesce(p_tx->>'description', v_old.description),
      merchant = case when p_tx ? 'merchant' then nullif(p_tx->>'merchant', '') else v_old.merchant end,
      occurred_at = coalesce((p_tx->>'occurred_at')::date, v_old.occurred_at),
      posted_at = case when p_tx ? 'posted_at' then nullif(p_tx->>'posted_at', '')::date else v_old.posted_at end,
      account_id = v_account_id,
      destination_account_id = v_dst_id,
      savings_goal_id = v_goal_id,
      original_transaction_id = v_orig_id,
      provenance = coalesce(p_tx->>'provenance', v_old.provenance),
      fingerprint = case when p_tx ? 'fingerprint' then nullif(p_tx->>'fingerprint', '') else v_old.fingerprint end,
      updated_at = now()
  where id = p_tx_id and user_id = v_user_id
  returning * into v_updated;

  perform public._nemo_apply_tx_effects(
    v_user_id, v_kind, v_nature, v_amount, v_currency,
    v_account_id, v_dst_id, v_goal_id, 1
  );

  return v_updated;
end;
$$;

create or replace function public.nemo_delete_transaction_atomic(p_tx_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_old public.transactions%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select * into v_old
  from public.transactions
  where id = p_tx_id and user_id = v_user_id
  for update;

  if not found then
    return jsonb_build_object('status', 'not_found_or_inaccessible', 'deletedId', null);
  end if;

  perform public._nemo_lock_linked_resources(
    v_user_id,
    array[v_old.account_id, v_old.destination_account_id],
    case when v_old.transaction_nature = 'savings_contribution' then array[v_old.savings_goal_id] else array[]::uuid[] end
  );

  perform public._nemo_apply_tx_effects(
    v_user_id, v_old.kind, v_old.transaction_nature, v_old.amount, v_old.currency,
    v_old.account_id, v_old.destination_account_id, v_old.savings_goal_id, -1
  );

  delete from public.transactions
  where id = p_tx_id and user_id = v_user_id;

  return jsonb_build_object('status', 'deleted', 'deletedId', p_tx_id);
end;
$$;
