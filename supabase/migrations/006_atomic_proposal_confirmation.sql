-- Additive migration for atomic, idempotent proposal confirmation (Milestone 2.6B.2).
-- Prerequisites: 001_initial_schema.sql, 003_financial_domain_rules.sql,
--                004_refund_traceability.sql, 005_atomic_financial_rpcs.sql.
--
-- Security & Concurrency:
--   * SECURITY INVOKER + auth.uid() enforces caller RLS policies across all tables.
--   * Locks ai_messages row (FOR UPDATE) and enforces unique (user_id, proposal_id)
--     in ai_proposal_executions to prevent duplicate or concurrent execution.
--   * Validates exact proposal ID, version, and status ('pending_confirmation').
--   * Executes financial mutation, marks proposal confirmed, and inserts immutable
--     ai_action_audit row inside one PostgreSQL transaction (full rollback on any error).
--
-- Rollback:
--   drop function if exists public.nemo_confirm_proposal_atomic(uuid, text, integer);
--   drop table if exists public.ai_proposal_executions;

create table if not exists public.ai_proposal_executions (
  user_id uuid not null references auth.users(id) on delete cascade,
  proposal_id text not null,
  message_id uuid not null,
  proposal_version integer not null check (proposal_version >= 1),
  action_type text not null,
  result_entity_id uuid not null,
  audit_id uuid not null,
  result_summary jsonb not null default '{}'::jsonb,
  executed_at timestamptz not null default now(),
  primary key (user_id, proposal_id)
);

alter table public.ai_proposal_executions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'ai_proposal_executions' and policyname = 'ai_proposal_executions_select_own'
  ) then
    create policy "ai_proposal_executions_select_own" on public.ai_proposal_executions
      for select to authenticated using ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'ai_proposal_executions' and policyname = 'ai_proposal_executions_insert_own'
  ) then
    create policy "ai_proposal_executions_insert_own" on public.ai_proposal_executions
      for insert to authenticated with check ((select auth.uid()) = user_id);
  end if;
end $$;

create or replace function public.nemo_confirm_proposal_atomic(
  p_message_id uuid,
  p_proposal_id text,
  p_expected_version integer default 1
) returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_now timestamptz := now();
  v_msg public.ai_messages%rowtype;
  v_proposal jsonb;
  v_payload jsonb;
  v_type text;
  v_status text;
  v_actual_version integer;
  v_existing_exec public.ai_proposal_executions%rowtype;
  v_profile public.user_profiles%rowtype;
  v_currency text;
  v_entity_id uuid;
  v_audit_id uuid;
  v_tx public.transactions%rowtype;
  v_budget public.budgets%rowtype;
  v_goal public.savings_goals%rowtype;
  v_amount numeric(14, 2);
  v_category text;
  v_description text;
  v_occurred_at text;
  v_account_id uuid;
  v_goal_id uuid;
  v_result_json jsonb := '{}'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  if p_message_id is null or p_proposal_id is null or btrim(p_proposal_id) = '' then
    raise exception 'Proposal message and proposal ID are required.' using errcode = '22023';
  end if;

  if p_expected_version is null or p_expected_version < 1 then
    raise exception 'Expected proposal version must be >= 1.' using errcode = '22023';
  end if;

  -- Lock the message row first to serialize concurrent confirmations on the same message
  select * into v_msg
  from public.ai_messages
  where id = p_message_id and user_id = v_user_id
  for update;

  -- Check durable execution log for idempotent retry even if chat history was cleared
  select * into v_existing_exec
  from public.ai_proposal_executions
  where user_id = v_user_id and proposal_id = p_proposal_id;

  if found then
    if v_existing_exec.proposal_version <> p_expected_version then
      raise exception 'Proposal version % is stale; version % was already confirmed.',
        p_expected_version, v_existing_exec.proposal_version
        using errcode = '22023';
    end if;

    return jsonb_build_object(
      'outcome', 'already_confirmed',
      'proposalId', p_proposal_id,
      'proposalVersion', v_existing_exec.proposal_version,
      'actionType', v_existing_exec.action_type,
      'resultEntityId', v_existing_exec.result_entity_id,
      'auditId', v_existing_exec.audit_id,
      'result', v_existing_exec.result_summary
    );
  end if;

  if not found and v_msg.id is null then
    raise exception 'Proposal message not found or inaccessible under RLS.' using errcode = '42501';
  end if;

  v_proposal := v_msg.proposal;
  if v_proposal is null or jsonb_typeof(v_proposal) <> 'object' then
    raise exception 'Message does not contain a valid proposal.' using errcode = '22023';
  end if;

  if coalesce(v_proposal->>'id', '') <> p_proposal_id then
    raise exception 'Proposal ID does not match the persisted proposal.' using errcode = '22023';
  end if;

  v_actual_version := coalesce((v_proposal->>'version')::integer, 1);
  if v_actual_version <> p_expected_version then
    raise exception 'Stale proposal version (expected %, current %). Please confirm the updated proposal.',
      p_expected_version, v_actual_version
      using errcode = '22023';
  end if;

  v_status := coalesce(v_proposal->>'status', '');
  if v_status = 'confirmed' then
    return jsonb_build_object(
      'outcome', 'already_confirmed',
      'proposalId', p_proposal_id,
      'proposalVersion', v_actual_version,
      'actionType', coalesce(v_proposal->>'type', ''),
      'result', '{}'::jsonb
    );
  end if;

  if v_status <> 'pending_confirmation' then
    raise exception 'Proposal status "%" cannot be confirmed.', v_status using errcode = '22023';
  end if;

  v_type := coalesce(v_proposal->>'type', '');
  v_payload := coalesce(v_proposal->'payload', '{}'::jsonb);

  select * into v_profile
  from public.user_profiles
  where id = v_user_id;

  v_currency := coalesce(nullif(v_payload->>'currency', ''), v_profile.currency, 'INR');

  -- Deterministic execution identity per (user_id, proposal_id, version)
  v_entity_id := md5(v_user_id::text || ':' || p_proposal_id || ':v' || v_actual_version::text || ':entity')::uuid;
  v_audit_id := md5(v_user_id::text || ':' || p_proposal_id || ':v' || v_actual_version::text || ':audit')::uuid;

  if v_type in ('create_expense', 'create_income') then
    v_amount := coalesce((v_payload->>'amount')::numeric, 0);
    v_category := coalesce(nullif(btrim(v_payload->>'category'), ''), 'Other');
    v_description := coalesce(nullif(btrim(v_payload->>'description'), ''), v_category);
    v_occurred_at := coalesce(nullif(v_payload->>'occurredAt', ''), to_char(v_now at time zone 'UTC', 'YYYY-MM-DD'));
    v_account_id := nullif(v_payload->>'accountId', '')::uuid;

    if v_amount <= 0 then
      raise exception 'Proposal amount must be greater than zero.' using errcode = '22023';
    end if;

    v_tx := public.nemo_add_transaction_atomic(
      jsonb_build_object(
        'id', v_entity_id,
        'kind', case when v_type = 'create_income' then 'income' else 'expense' end,
        'transaction_nature', 'standard',
        'amount', v_amount,
        'currency', v_currency,
        'category', v_category,
        'description', v_description,
        'occurred_at', v_occurred_at,
        'account_id', v_account_id,
        'provenance', 'user_entered',
        'fingerprint', coalesce(v_payload->>'fingerprint', 'proposal:' || p_proposal_id)
      )
    );
    v_result_json := jsonb_build_object('transaction', to_jsonb(v_tx));

  elsif v_type = 'create_budget' then
    v_category := nullif(btrim(coalesce(v_payload->>'category', '')), '');
    v_amount := coalesce((v_payload->>'monthlyLimit')::numeric, (v_payload->>'amount')::numeric, 0);

    if v_category is null or v_amount <= 0 then
      raise exception 'Budget category and positive monthly limit are required.' using errcode = '22023';
    end if;

    insert into public.budgets (
      id, user_id, category, monthly_limit, currency, alert_threshold_pct, provenance, created_at, updated_at
    ) values (
      v_entity_id,
      v_user_id,
      v_category,
      v_amount,
      v_currency,
      least(100, greatest(1, coalesce((v_payload->>'alertThresholdPct')::integer, 80))),
      'user_entered',
      v_now,
      v_now
    )
    on conflict (user_id, category) do update
      set monthly_limit = excluded.monthly_limit,
          currency = excluded.currency,
          alert_threshold_pct = excluded.alert_threshold_pct,
          updated_at = v_now
    returning * into v_budget;

    v_entity_id := v_budget.id;
    v_result_json := jsonb_build_object('budget', to_jsonb(v_budget));

  elsif v_type = 'create_savings_goal' then
    v_description := nullif(btrim(coalesce(v_payload->>'title', '')), '');
    v_amount := coalesce((v_payload->>'targetAmount')::numeric, (v_payload->>'amount')::numeric, 0);
    v_occurred_at := coalesce(
      nullif(v_payload->>'targetDate', ''),
      to_char((v_now + interval '180 days') at time zone 'UTC', 'YYYY-MM-DD')
    );

    if v_description is null or v_amount <= 0 then
      raise exception 'Savings goal title and positive target amount are required.' using errcode = '22023';
    end if;

    insert into public.savings_goals (
      id, user_id, title, target_amount, current_amount, target_date, currency, provenance, created_at, updated_at
    ) values (
      v_entity_id,
      v_user_id,
      v_description,
      v_amount,
      greatest(0, coalesce((v_payload->>'currentAmount')::numeric, 0)),
      v_occurred_at::date,
      v_currency,
      'user_entered',
      v_now,
      v_now
    )
    returning * into v_goal;

    v_result_json := jsonb_build_object('savingsGoal', to_jsonb(v_goal));

  elsif v_type = 'contribute_savings_goal' then
    v_goal_id := nullif(v_payload->>'goalId', '')::uuid;
    v_amount := coalesce((v_payload->>'amount')::numeric, 0);
    v_account_id := nullif(v_payload->>'accountId', '')::uuid;
    v_occurred_at := coalesce(nullif(v_payload->>'occurredAt', ''), to_char(v_now at time zone 'UTC', 'YYYY-MM-DD'));

    if v_goal_id is null or v_amount <= 0 then
      raise exception 'Savings goal ID and positive contribution amount are required.' using errcode = '22023';
    end if;

    select * into v_goal
    from public.savings_goals
    where id = v_goal_id and user_id = v_user_id
    for update;

    if not found then
      raise exception 'Savings goal not found or inaccessible under RLS.' using errcode = '42501';
    end if;

    if v_account_id is not null then
      v_tx := public.nemo_add_transaction_atomic(
        jsonb_build_object(
          'id', v_entity_id,
          'kind', 'expense',
          'transaction_nature', 'savings_contribution',
          'amount', v_amount,
          'currency', coalesce(v_goal.currency, v_currency),
          'category', 'Savings',
          'description', 'Contribution to ' || v_goal.title,
          'occurred_at', v_occurred_at,
          'account_id', v_account_id,
          'savings_goal_id', v_goal.id,
          'provenance', 'user_entered',
          'fingerprint', 'proposal:' || p_proposal_id
        )
      );
      select * into v_goal from public.savings_goals where id = v_goal.id and user_id = v_user_id;
      v_result_json := jsonb_build_object('savingsGoal', to_jsonb(v_goal), 'transaction', to_jsonb(v_tx));
    else
      update public.savings_goals
      set current_amount = current_amount + v_amount,
          updated_at = v_now
      where id = v_goal.id and user_id = v_user_id
      returning * into v_goal;
      v_entity_id := v_goal.id;
      v_result_json := jsonb_build_object('savingsGoal', to_jsonb(v_goal));
    end if;

  else
    raise exception 'Unsupported proposal mutation type: %', v_type using errcode = '22023';
  end if;

  -- Mark persisted proposal confirmed inside the same transaction
  update public.ai_messages
  set proposal = jsonb_set(v_proposal, '{status}', '"confirmed"'::jsonb)
  where id = p_message_id and user_id = v_user_id;

  -- Insert immutable audit record inside the same transaction
  insert into public.ai_action_audit (
    id, user_id, action_type, payload, user_confirmed, confirmed_at, created_at
  ) values (
    v_audit_id,
    v_user_id,
    v_type,
    jsonb_build_object(
      'messageId', p_message_id,
      'proposalId', p_proposal_id,
      'proposalVersion', v_actual_version,
      'resultEntityId', v_entity_id,
      'payload', v_payload
    ),
    true,
    v_now,
    v_now
  );

  -- Record durable execution lock/summary for idempotency
  insert into public.ai_proposal_executions (
    user_id, proposal_id, message_id, proposal_version, action_type,
    result_entity_id, audit_id, result_summary, executed_at
  ) values (
    v_user_id, p_proposal_id, p_message_id, v_actual_version, v_type,
    v_entity_id, v_audit_id, v_result_json, v_now
  );

  return jsonb_build_object(
    'outcome', 'confirmed',
    'proposalId', p_proposal_id,
    'proposalVersion', v_actual_version,
    'actionType', v_type,
    'resultEntityId', v_entity_id,
    'auditId', v_audit_id,
    'result', v_result_json
  );
end;
$$;

revoke all on function public.nemo_confirm_proposal_atomic(uuid, text, integer) from public;
grant execute on function public.nemo_confirm_proposal_atomic(uuid, text, integer) to authenticated;
