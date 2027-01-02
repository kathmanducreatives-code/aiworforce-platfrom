-- HELD. Not applied to any hosted project. Needs explicit approval. See README.md in this folder.
--
-- DOLLARS AND QUESTIONS FOR SHARED RESEARCH (functions/_shared/research/purchases.ts).
-- Depends on 20261230120000_alexandria_purchases and 20270101120000_research_evidence.
--
--   1. One question is bought once per workspace, whoever asks. The key has the format of the product's other provider
--      searches on credit_transactions (search:<question>:n<size>:<attempt>), so LISA's own search is the same question.
--   2. The highest price is held in dollars against a monthly limit BEFORE the request leaves. No row in
--      research_spend_limits means ZERO. Alexandria's credits count in the same month, at the price the caller gives.
--   3. Clearly refused and free: released, and the next attempt may be made. Unclear: held in full until an owner or admin
--      says what it cost. A reservation older than 15 minutes belongs to a process that died: unclear, not free.
--   4. Everything about one workspace runs under one lock, so two runs can never both take the last dollar.
--
-- Customer credits are unchanged: one credit per request, through credits_reserve / credits_finalize.
-- It also lets research_evidence hold what a company says about its customers (claim 'customer_type').
--
-- Rollback: rollback/20270102120000_research_spending.down.sql

create table public.research_spend_limits (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  monthly_usd numeric(10,4) not null default 0 check (monthly_usd >= 0 and monthly_usd <= 1000),
  updated_at timestamptz not null default now()
);
alter table public.research_spend_limits enable row level security;
revoke all on public.research_spend_limits from public, anon, authenticated, service_role;
grant select on public.research_spend_limits to authenticated, service_role;
create policy research_spend_limits_member_read on public.research_spend_limits for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));

create table public.research_purchases (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  question text not null check (question ~ '^search:[0-9a-f]{32}:$'),
  size integer not null check (size between 1 and 1000),
  source text not null check (length(source) between 1 and 120),
  agent text not null check (length(agent) between 1 and 40),
  request_id text not null check (length(request_id) between 1 and 120),
  credit_transaction_id uuid not null unique references public.credit_transactions(id) on delete cascade,
  reserved_usd numeric(10,5) not null check (reserved_usd >= 0),
  actual_usd numeric(10,5) check (actual_usd >= 0),
  state text not null default 'reserved' check (state in ('reserved', 'settled', 'uncertain', 'released')),
  why text,
  resolved_by uuid,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint research_purchases_cost check ((state = 'settled') = (actual_usd is not null))
);
-- At most one open purchase per question. The lock below already sees to it; this makes it true whoever writes.
create unique index research_purchases_open on public.research_purchases (workspace_id, question) where state in ('reserved', 'uncertain');
create index research_purchases_month on public.research_purchases (workspace_id, created_at desc);
alter table public.research_purchases enable row level security;
revoke all on public.research_purchases from public, anon, authenticated, service_role;
-- Members may see what was spent and by whom, not what was asked or what a person noted.
grant select (id, workspace_id, source, agent, reserved_usd, actual_usd, state, created_at, updated_at) on public.research_purchases to authenticated;
create policy research_purchases_member_read on public.research_purchases for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));

-- Two callers who read the same history choose the same attempt number. With different sizes their keys would still differ
-- and both would be bought: now the second insert fails, and credits_reserve answers "replayed".
create unique index credit_transactions_one_search_attempt on public.credit_transactions (workspace_id, split_part(idempotency_key, ':', 2), split_part(idempotency_key, ':', 4))
  where idempotency_key ~ '^search:[0-9a-f]{32}:n[0-9]+:[0-9]+$';

create function public.research_spending_lock(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text || ':research_spending', 0));
  update public.research_purchases set state = 'uncertain', why = 'never_finished', updated_at = now()
   where workspace_id = p_workspace and state = 'reserved' and created_at < now() - interval '15 minutes';
end $$;

-- This calendar month (UTC): settled at the real cost, everything open at its highest price, Alexandria's credits in dollars.
create function public.research_month_usd(p_workspace uuid, p_usd_per_credit numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(case p.state when 'settled' then p.actual_usd when 'released' then 0 else p.reserved_usd end) from public.research_purchases p
                    where p.workspace_id = p_workspace and p.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'), 0)
       + p_usd_per_credit * coalesce((select sum(public.provider_purchase_held(l)) from public.provider_usage_ledger l
                    where l.workspace_id = p_workspace and l.provider = 'alexandria' and l.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc'), 0);
$$;
create function public.research_month_limit(p_workspace uuid, p_month_usd numeric) returns numeric
language sql stable security definer set search_path = '' as $$
  select least(coalesce(p_month_usd, 0), coalesce((select monthly_usd from public.research_spend_limits where workspace_id = p_workspace), 0));
$$;

create function public.research_purchase_reserve(
  p_workspace uuid, p_prefix text, p_size integer, p_hours integer, p_source text, p_agent text, p_request text,
  p_usd numeric, p_month_usd numeric, p_usd_per_credit numeric, p_again boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_row record;
  v_last integer := 0;
  v_answered boolean := false;
  v_unclear boolean := false;
  v_credit jsonb;
  v_id uuid;
begin
  if p_prefix is null or p_prefix !~ '^search:[0-9a-f]{32}:$' or p_size is null or p_size not between 1 and 1000 or p_hours is null or p_hours not between 1 and 8784
     or p_usd is null or p_usd < 0 or p_usd > 5 or p_usd_per_credit is null or p_usd_per_credit <= 0 then
    raise exception 'invalid purchase' using errcode = '22023';
  end if;
  perform public.research_spending_lock(p_workspace);

  select state into v_row from public.research_purchases where workspace_id = p_workspace and question = p_prefix and state in ('reserved', 'uncertain');
  if found then return jsonb_build_object('ok', false, 'reason', case v_row.state when 'reserved' then 'in_flight' else 'charge_unclear' end); end if;

  -- The same rows LISA's own searches are judged by. Her purchases count here, and these count there.
  for v_row in
    select split_part(idempotency_key, ':', 3) as n, split_part(idempotency_key, ':', 4)::integer as attempt, status, created_at from public.credit_transactions
     where workspace_id = p_workspace and starts_with(idempotency_key, p_prefix) and idempotency_key ~ '^search:[0-9a-f]{32}:n[0-9]{1,6}:[0-9]{1,8}$'
  loop
    v_last := greatest(v_last, v_row.attempt);
    continue when v_row.created_at < now() - make_interval(hours => p_hours);
    if v_row.status = 'reserved' then return jsonb_build_object('ok', false, 'reason', 'in_flight'); end if;
    if v_row.status = 'released' then v_unclear := true; end if;
    if v_row.status in ('charged', 'partial') and substr(v_row.n, 2)::integer >= p_size then v_answered := true; end if;
  end loop;
  if v_answered and not coalesce(p_again, false) then return jsonb_build_object('ok', false, 'reason', 'asked_before'); end if;
  if v_unclear and not coalesce(p_again, false) then return jsonb_build_object('ok', false, 'reason', 'charge_unclear'); end if;

  if p_usd > 0 and public.research_month_usd(p_workspace, p_usd_per_credit) + p_usd > public.research_month_limit(p_workspace, p_month_usd) then
    return jsonb_build_object('ok', false, 'reason', 'over_the_month');
  end if;

  v_credit := public.credits_reserve(p_workspace, 1, p_prefix || 'n' || p_size || ':' || (v_last + 1), 'provider_call', null, p_source);
  if coalesce((v_credit ->> 'ok')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'reason', case v_credit ->> 'error' when 'insufficient_credits' then 'no_credit' else 'ledger_unavailable' end);
  end if;
  if (v_credit ->> 'replayed')::boolean then return jsonb_build_object('ok', false, 'reason', 'in_flight'); end if;

  insert into public.research_purchases (workspace_id, question, size, source, agent, request_id, credit_transaction_id, reserved_usd)
  values (p_workspace, p_prefix, p_size, p_source, p_agent, p_request, (v_credit ->> 'transaction_id')::uuid, p_usd) returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- Ends the customer's credit for one purchase, also when the clean-up job was faster. An answer that cost us nothing costs them nothing.
create function public.research_credit_end(p_transaction uuid, p_status text, p_credits integer, p_why text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.credits_finalize(p_transaction, p_credits, p_status, p_why);
  -- Given back already. What the request did is known now, so it no longer reads as "may have been billed".
  update public.credit_transactions set status = 'not_charged', reason = p_why where id = p_transaction and status = 'released' and p_status = 'not_charged';
end $$;

create function public.research_purchase_settle(p_id uuid, p_what text, p_usd numeric, p_why text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_row public.research_purchases;
begin
  if p_what is null or p_what not in ('charged', 'not_charged', 'unclear') or (p_what = 'charged' and (p_usd is null or p_usd < 0)) then raise exception 'invalid settlement' using errcode = '22023'; end if;
  select * into v_row from public.research_purchases where id = p_id;
  if not found then return false; end if;
  perform public.research_spending_lock(v_row.workspace_id);
  update public.research_purchases
     set state = case p_what when 'charged' then 'settled' when 'not_charged' then 'released' else 'uncertain' end,
         actual_usd = case when p_what = 'charged' then p_usd end, why = left(p_why, 200), updated_at = now()
   where id = p_id and state in ('reserved', 'uncertain');
  if not found then return false; end if;
  -- Unclear: the credit stays reserved as well, so LISA's own search sees a question that is not finished.
  if p_what <> 'unclear' then perform public.research_credit_end(v_row.credit_transaction_id, p_what, case when p_what = 'charged' and p_usd > 0 then 1 else 0 end, left(p_why, 200)); end if;
  return true;
end $$;

-- A person read the provider's own bill. The answer is not known, so the question may then be asked again.
create function public.research_purchase_resolve(p_workspace uuid, p_id uuid, p_usd numeric, p_actor uuid, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_credit uuid;
begin
  if p_usd is null or p_usd < 0 or p_usd > 1000 or length(trim(coalesce(p_note, ''))) < 5 then raise exception 'a cost and a note are required' using errcode = '22023'; end if;
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_actor and lower(trim(role)) in ('owner', 'admin')) then
    raise exception 'only an owner or admin may settle an unclear charge' using errcode = '42501';
  end if;
  perform public.research_spending_lock(p_workspace);
  update public.research_purchases
     set state = case when p_usd > 0 then 'settled' else 'released' end, actual_usd = case when p_usd > 0 then p_usd end, resolved_by = p_actor, resolution_note = left(trim(p_note), 500), updated_at = now()
   where workspace_id = p_workspace and id = p_id and state = 'uncertain' returning credit_transaction_id into v_credit;
  if not found then return false; end if;
  -- The customer got no answer for it, so it costs them no credit.
  perform public.research_credit_end(v_credit, 'not_charged', 0, 'settled_by_a_person_without_an_answer');
  return true;
end $$;

-- What an owner or admin sees: the month, the limit and every charge that waits for them.
create function public.research_spending(p_workspace uuid, p_month_usd numeric, p_usd_per_credit numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.research_spending_lock(p_workspace);
  return jsonb_build_object(
    'month', to_char(now() at time zone 'utc', 'YYYY-MM'),
    'limit_usd', public.research_month_limit(p_workspace, p_month_usd),
    'counted_usd', public.research_month_usd(p_workspace, p_usd_per_credit),
    'unclear', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'source', p.source, 'agent', p.agent, 'held_usd', p.reserved_usd, 'why', p.why, 'at', p.created_at) order by p.created_at)
                 from public.research_purchases p where p.workspace_id = p_workspace and p.state = 'uncertain'), '[]'::jsonb));
end $$;

-- Alexandria's own rules, and the dollars on top. Over the month: nothing is reserved. An answer that is kept costs nothing.
create function public.research_alexandria_reserve(p_purchase jsonb, p_month_usd numeric, p_usd_per_credit numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ws uuid := (p_purchase ->> 'workspace')::uuid;
  v_credits integer := (p_purchase ->> 'credits')::integer;
  v jsonb;
begin
  if p_usd_per_credit is null or p_usd_per_credit <= 0 then raise exception 'invalid purchase' using errcode = '22023'; end if;
  perform public.research_spending_lock(v_ws);
  begin
    v := public.provider_purchase_reserve(v_ws, p_purchase ->> 'mission', p_purchase ->> 'key', p_purchase ->> 'question', p_purchase ->> 'capability', p_purchase -> 'request', p_purchase ->> 'agent',
      p_purchase ->> 'purpose', p_purchase ->> 'licence', (p_purchase ->> 'keep_days')::integer, v_credits, (p_purchase ->> 'mission_cap')::integer, (p_purchase ->> 'month_ceiling')::integer);
    if (v ->> 'ok')::boolean and not (v ->> 'replay')::boolean and v_credits > 0 and public.research_month_usd(v_ws, p_usd_per_credit) > public.research_month_limit(v_ws, p_month_usd) then
      raise exception 'over the month' using errcode = 'RS001'; -- takes the reservation back
    end if;
    return v;
  exception when sqlstate 'RS001' then return jsonb_build_object('ok', false, 'reason', 'month_cap');
  end;
end $$;

-- What a company's own site says about whom it sells to: quotations, never a verdict.
alter table public.research_evidence drop constraint research_evidence_claim_check;
alter table public.research_evidence add constraint research_evidence_claim_check check (claim in (
  'official_site', 'alternate_site', 'former_site', 'linkedin', 'legal_name', 'trading_name', 'former_name', 'parent', 'subsidiary', 'country', 'registry_id',
  'company_record', 'page_read', 'customer_type', 'development', 'opening', 'filing', 'topic_source', 'search_interest', 'asked'));

revoke all on function public.research_spending_lock(uuid), public.research_month_usd(uuid, numeric), public.research_month_limit(uuid, numeric), public.research_credit_end(uuid, text, integer, text) from public, anon, authenticated, service_role;
revoke all on function public.research_purchase_reserve(uuid, text, integer, integer, text, text, text, numeric, numeric, numeric, boolean), public.research_purchase_settle(uuid, text, numeric, text),
  public.research_purchase_resolve(uuid, uuid, numeric, uuid, text), public.research_spending(uuid, numeric, numeric), public.research_alexandria_reserve(jsonb, numeric, numeric) from public, anon, authenticated;
grant execute on function public.research_purchase_reserve(uuid, text, integer, integer, text, text, text, numeric, numeric, numeric, boolean), public.research_purchase_settle(uuid, text, numeric, text),
  public.research_purchase_resolve(uuid, uuid, numeric, uuid, text), public.research_spending(uuid, numeric, numeric), public.research_alexandria_reserve(jsonb, numeric, numeric) to service_role;
