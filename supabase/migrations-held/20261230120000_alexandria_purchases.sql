-- HELD. Not applied to any hosted project. Needs explicit approval. See README.md in this folder.
--
-- ALEXANDRIA PURCHASES ON THE EXISTING USAGE LEDGER. Depends on 20261027120000_provider_connections.
--
-- No second ledger: this widens provider_usage_ledger and adds the rules the discovery reservation
-- does not have. provider_usage_reserve / _finish are unchanged, so LeadOcean, Apollo and Apify
-- behave exactly as before.
--   1. A monthly limit per workspace. No row in provider_monthly_limits means ZERO.
--   2. The same question is bought once per workspace while its answer is kept.
--   3. An unclear charge can be settled later, by repeating the same request or by a person.
--   4. The licence is checked here too: an unconfirmed one is for our own testing only.
--   5. Stored answers are deleted on their delete-by date, or at once when a licence ends.
-- Alexandria missions are stored as 'alx:<mission>', so their credits never count against a
-- LeadOcean or Apify cap of the same mission (different units).
--
-- Rollback: rollback/20261230120000_alexandria_purchases.down.sql

alter table public.provider_usage_ledger drop constraint provider_usage_ledger_provider_check;
alter table public.provider_usage_ledger add constraint provider_usage_ledger_provider_check
  check (provider in ('apollo', 'leadocean', 'apify', 'alexandria'));

-- None of these is in the members' column grant: they may see what was spent, not what was asked.
alter table public.provider_usage_ledger
  add column capability text,
  add column question_hash text,
  add column request jsonb,
  add column agent text,
  add column purpose text,
  add column licence text,
  add column delete_by timestamptz,
  add column purged_at timestamptz,
  add column recovery_attempts integer not null default 0,
  add column last_recovery_at timestamptz,
  add column resolved_by uuid,
  add column resolution_note text;

-- provider_usage_reserve cannot write an Alexandria row: it would skip the monthly limit.
alter table public.provider_usage_ledger add constraint provider_usage_ledger_alexandria_check check (
  provider <> 'alexandria' or (
    capability is not null and question_hash is not null and agent is not null and delete_by is not null
    and purpose is not null and purpose in ('our_testing', 'customer')
    and licence is not null and (licence in ('allowed', 'public_source') or (licence = 'unconfirmed' and purpose = 'our_testing'))
  )
);
create index provider_usage_ledger_question on public.provider_usage_ledger (workspace_id, question_hash, created_at desc) where provider = 'alexandria';

create table public.provider_monthly_limits (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  provider text not null check (provider = 'alexandria'),
  monthly_credits integer not null default 0 check (monthly_credits >= 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, provider)
);
alter table public.provider_monthly_limits enable row level security;
revoke all on public.provider_monthly_limits from public, anon, authenticated, service_role;
grant select on public.provider_monthly_limits to authenticated, service_role;
create policy provider_monthly_limits_member_read on public.provider_monthly_limits
  for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));

-- What one row counts for: settled at its real cost, released nothing, everything else its maximum.
create function public.provider_purchase_held(r public.provider_usage_ledger) returns integer
language sql immutable set search_path = '' as $$
  select case r.state when 'settled' then coalesce(r.credits_actual, r.credits_reserved) when 'released' then 0 else r.credits_reserved end;
$$;

-- Deletes stored answers that are due, everywhere or for one workspace. p_provider: the licence of
-- this data provider has ended, so all of its answers go now. The spending record stays.
create function public.provider_purchase_purge(p_workspace uuid default null, p_provider text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  update public.provider_usage_ledger
     set result = null, request = null, purged_at = now(), delete_by = least(delete_by, now()), updated_at = now()
   where provider = 'alexandria' and state = 'settled' and purged_at is null
     and (p_workspace is null or workspace_id = p_workspace)
     and (delete_by <= now() or (p_provider is not null and split_part(capability, '/', 1) = p_provider));
  get diagnostics v_n = row_count;
  -- An unclear request can no longer be repeated after a day (see _recover), so its text goes too.
  update public.provider_usage_ledger set request = null, updated_at = now()
   where provider = 'alexandria' and state = 'uncertain' and request is not null and created_at < now() - interval '24 hours'
     and (p_workspace is null or workspace_id = p_workspace);
  return v_n;
end $$;

-- One lock per workspace, so the monthly limit is exact across missions. Also: a reservation older
-- than 15 minutes belongs to a call that died. Its charge is unclear, not free.
create function public.provider_purchase_lock(p_workspace uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_workspace::text || ':alexandria', 0));
  update public.provider_usage_ledger set state = 'uncertain', updated_at = now()
   where workspace_id = p_workspace and provider = 'alexandria' and state = 'reserved' and created_at < now() - interval '15 minutes';
end $$;

create function public.provider_purchase_reserve(
  p_workspace uuid, p_mission text, p_key text, p_question text, p_capability text, p_request jsonb, p_agent text,
  p_purpose text, p_licence text, p_keep_days integer, p_credits integer, p_mission_cap integer, p_month_ceiling integer
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_prior public.provider_usage_ledger;
  v_limit integer;
  v_spent bigint;
begin
  if p_credits is null or p_credits < 0 or p_mission_cap is null or p_month_ceiling is null
     or p_keep_days is null or p_keep_days not between 1 and 90 or coalesce(p_mission, '') = '' or p_key !~ '^alx_[A-Za-z0-9._:-]{8,120}$' then
    raise exception 'invalid purchase' using errcode = '22023';
  end if;
  if not coalesce(p_purpose in ('our_testing', 'customer') and (p_licence in ('allowed', 'public_source') or (p_licence = 'unconfirmed' and p_purpose = 'our_testing')), false) then
    return jsonb_build_object('ok', false, 'reason', 'product_use_not_allowed');
  end if;
  perform public.provider_purchase_lock(p_workspace);
  perform public.provider_purchase_purge(p_workspace);

  select * into v_prior from public.provider_usage_ledger
   where workspace_id = p_workspace and provider = 'alexandria' and question_hash = p_question
     and (state in ('reserved', 'uncertain') or (state = 'settled' and purged_at is null and delete_by > now()))
   order by (state <> 'settled') desc, created_at desc limit 1;
  if found then
    if v_prior.state = 'uncertain' then return jsonb_build_object('ok', false, 'reason', 'charge_uncertain', 'key', v_prior.idempotency_key); end if;
    if v_prior.state = 'reserved' then return jsonb_build_object('ok', false, 'reason', 'in_flight', 'key', v_prior.idempotency_key); end if;
    return jsonb_build_object('ok', true, 'replay', true, 'key', v_prior.idempotency_key, 'result', v_prior.result, 'deleteBy', v_prior.delete_by);
  end if;

  if p_credits > 0 then
    select least(p_month_ceiling, coalesce((select monthly_credits from public.provider_monthly_limits where workspace_id = p_workspace and provider = 'alexandria'), 0)) into v_limit;
    select coalesce(sum(public.provider_purchase_held(l)), 0) into v_spent from public.provider_usage_ledger l
     where l.workspace_id = p_workspace and l.provider = 'alexandria'
       and l.created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
    if v_spent + p_credits > v_limit then return jsonb_build_object('ok', false, 'reason', 'month_cap'); end if;
    select coalesce(sum(public.provider_purchase_held(l)), 0) into v_spent from public.provider_usage_ledger l
     where l.workspace_id = p_workspace and l.provider = 'alexandria' and l.mission_id = 'alx:' || p_mission;
    if v_spent + p_credits > p_mission_cap then return jsonb_build_object('ok', false, 'reason', 'mission_cap'); end if;
  end if;

  insert into public.provider_usage_ledger
    (workspace_id, mission_id, provider, idempotency_key, credits_reserved, capability, question_hash, request, agent, purpose, licence, delete_by)
  values (p_workspace, 'alx:' || p_mission, 'alexandria', p_key, p_credits, p_capability, p_question, p_request, p_agent, p_purpose, p_licence, now() + make_interval(days => p_keep_days));
  return jsonb_build_object('ok', true, 'replay', false);
end $$;

-- An in-flight purchase can finish. An unclear one can finish only after a counted recovery attempt.
-- Settled without a result: the cost is kept, and the question may be asked again.
create function public.provider_purchase_finish(p_workspace uuid, p_key text, p_state text, p_actual integer, p_result jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_state is null or p_state not in ('settled', 'uncertain', 'released') or (p_state = 'settled' and (p_actual is null or p_actual < 0)) then
    raise exception 'invalid finish' using errcode = '22023';
  end if;
  if jsonb_typeof(p_result) = 'null' then p_result := null; end if;
  update public.provider_usage_ledger
     set state = p_state,
         credits_actual = case when p_state = 'settled' then p_actual end,
         result = case when p_state = 'settled' then p_result end,
         request = case when p_state = 'uncertain' then request end,
         delete_by = case when p_state = 'settled' and p_result is null then now() else delete_by end,
         purged_at = case when p_state = 'settled' and p_result is null then now() end,
         updated_at = now()
   where workspace_id = p_workspace and idempotency_key = p_key and provider = 'alexandria'
     and (state = 'reserved' or (state = 'uncertain' and recovery_attempts > 0 and p_state <> 'uncertain'));
  return found;
end $$;

-- Permission to repeat ONE unclear request under its own id. Firecrawl does not say how long an id
-- can be replayed, so this stops after a day: later, repeating it could be a second purchase.
create function public.provider_purchase_recover(p_workspace uuid, p_key text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_row public.provider_usage_ledger;
begin
  perform public.provider_purchase_lock(p_workspace);
  select * into v_row from public.provider_usage_ledger
   where workspace_id = p_workspace and idempotency_key = p_key and provider = 'alexandria' for update;
  if not found or v_row.state <> 'uncertain' then return jsonb_build_object('ok', false, 'reason', 'not_uncertain'); end if;
  if v_row.request is null or v_row.created_at < now() - interval '24 hours' then return jsonb_build_object('ok', false, 'reason', 'too_old'); end if;
  if v_row.recovery_attempts >= 3 then return jsonb_build_object('ok', false, 'reason', 'attempts_used'); end if;
  if v_row.last_recovery_at > now() - interval '1 minute' then return jsonb_build_object('ok', false, 'reason', 'too_soon'); end if;
  update public.provider_usage_ledger set recovery_attempts = recovery_attempts + 1, last_recovery_at = now(), updated_at = now() where id = v_row.id;
  return jsonb_build_object('ok', true, 'capability', v_row.capability, 'request', v_row.request, 'credits', v_row.credits_reserved);
end $$;

-- A person read Firecrawl's own usage page and states what was charged (0 = nothing). The answer is
-- not known, so the question may then be asked again.
create function public.provider_purchase_resolve(p_workspace uuid, p_key text, p_actual integer, p_actor uuid, p_note text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_actual is null or p_actual < 0 or length(trim(coalesce(p_note, ''))) < 5 then raise exception 'a cost and a note are required' using errcode = '22023'; end if;
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_actor and lower(trim(role)) in ('owner', 'admin')) then
    raise exception 'only an owner or admin may settle an unclear charge' using errcode = '42501';
  end if;
  perform public.provider_purchase_lock(p_workspace);
  update public.provider_usage_ledger
     set state = 'settled', credits_actual = p_actual, result = null, request = null, delete_by = now(), purged_at = now(),
         resolved_by = p_actor, resolution_note = left(trim(p_note), 500), updated_at = now()
   where workspace_id = p_workspace and idempotency_key = p_key and provider = 'alexandria' and state = 'uncertain';
  return found;
end $$;

revoke all on function public.provider_purchase_held(public.provider_usage_ledger) from public, anon, authenticated, service_role;
revoke all on function public.provider_purchase_lock(uuid) from public, anon, authenticated, service_role;
revoke all on function public.provider_purchase_purge(uuid, text) from public, anon, authenticated;
revoke all on function public.provider_purchase_reserve(uuid, text, text, text, text, jsonb, text, text, text, integer, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.provider_purchase_finish(uuid, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.provider_purchase_recover(uuid, text) from public, anon, authenticated;
revoke all on function public.provider_purchase_resolve(uuid, text, integer, uuid, text) from public, anon, authenticated;
grant execute on function public.provider_purchase_purge(uuid, text) to service_role;
grant execute on function public.provider_purchase_reserve(uuid, text, text, text, text, jsonb, text, text, text, integer, integer, integer, integer) to service_role;
grant execute on function public.provider_purchase_finish(uuid, text, text, integer, jsonb) to service_role;
grant execute on function public.provider_purchase_recover(uuid, text) to service_role;
grant execute on function public.provider_purchase_resolve(uuid, text, integer, uuid, text) to service_role;
