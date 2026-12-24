-- Company Brain · Strategic Intelligence P5 — DECISION EVENTS (held; NOT applied anywhere hosted).
--
-- Today a person's decision on a lead, account, signal or recommendation is a one-record memory item
-- (company_brain_memory kind 'decision') and only REJECTIONS are kept. Learning from decisions
-- (supabase/functions/_shared/brainStrategy/decisionLearning.ts) needs both outcomes and the
-- features the person SAW when deciding. This table records exactly that, append-only.
--
-- RULES
--   * Written ONLY through public.brain_decision_record (SECURITY DEFINER, service_role only), which
--     re-checks the caller's live session, membership and role ('edit': owner/admin/editor) in the
--     writing transaction (company_brain_memory_authorize). A viewer's decisions never teach the Brain.
--   * Members READ their workspace's events (RLS, has_workspace_access). No one updates them.
--   * features is a bounded allow-list: industry, location, employee_count, trigger, persona.
--   * Idempotent per (workspace_id, idempotency_key): a retried call is a replay, not a second event.
--   * Nothing here is knowledge: learned patterns become PROPOSALS through
--     company_brain_proposal_submit and are served only after a person approves them.
--
-- DEPENDS ON: 20261110120000_company_brain_memory.sql (company_brain_memory_authorize) and the
-- baseline (public.workspaces, public.has_workspace_access).
-- ROLLBACK: rollback/20261224120000_brain_decision_events.down.sql

create table if not exists public.brain_decision_events (
  id               uuid primary key default gen_random_uuid(),
  workspace_id     uuid not null references public.workspaces(id) on delete cascade,
  subject_kind     text not null,
  subject_ref      text not null,
  outcome          text not null,
  reason_code      text,
  features         jsonb not null default '{}'::jsonb,
  decided_by       uuid not null,
  decided_at       timestamptz not null default now(),
  source_surface   text not null,
  idempotency_key  text not null,
  constraint bde_subject_kind_valid check (subject_kind in ('lead', 'account', 'signal', 'recommendation')),
  constraint bde_subject_ref_shape check (length(btrim(subject_ref)) between 1 and 200),
  constraint bde_outcome_valid check (outcome in ('accepted', 'rejected')),
  constraint bde_reason_shape check (reason_code is null or reason_code ~ '^[a-z][a-z0-9_]{1,40}$'),
  constraint bde_features_object check (jsonb_typeof(features) = 'object' and pg_column_size(features) <= 2048),
  constraint bde_surface_valid check (source_surface in ('orion_card', 'orion_chat', 'atlas_review', 'lisa_signal', 'company_brain_page')),
  constraint bde_idempotency_shape check (length(idempotency_key) between 8 and 200),
  constraint bde_idempotent unique (workspace_id, idempotency_key)
);
create index if not exists brain_decision_events_ws_time on public.brain_decision_events (workspace_id, decided_at desc);

alter table public.brain_decision_events enable row level security;
revoke all on public.brain_decision_events from public, anon, authenticated, service_role;
grant select on public.brain_decision_events to authenticated, service_role;
drop policy if exists brain_decision_events_member_read on public.brain_decision_events;
create policy brain_decision_events_member_read on public.brain_decision_events
  for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));
-- service_role bypasses RLS for SELECT (the learning pass); it has no write grant.

-- ─────────────────────────────────────────────────────────── the one writer
-- Returns {outcome, id?, replayed?, reason?}. Outcomes:
--   ok | invalid | session_invalid | not_member | forbidden_role
create or replace function public.brain_decision_record(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_session_id uuid,
  p_payload jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auth text;
  v_kind text := lower(btrim(coalesce(p_payload->>'subject_kind', '')));
  v_ref text := btrim(coalesce(p_payload->>'subject_ref', ''));
  v_outcome text := lower(btrim(coalesce(p_payload->>'outcome', '')));
  v_reason text := nullif(lower(btrim(coalesce(p_payload->>'reason_code', ''))), '');
  v_surface text := lower(btrim(coalesce(p_payload->>'source_surface', '')));
  v_in jsonb := coalesce(p_payload->'features', '{}'::jsonb);
  v_features jsonb := '{}'::jsonb;
  v_id uuid;
begin
  if p_workspace_id is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id) then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'unknown workspace');
  end if;
  v_auth := public.company_brain_memory_authorize(p_workspace_id, p_actor_id, p_session_id, 'edit');
  if v_auth <> 'ok' then
    return jsonb_build_object('outcome', v_auth);
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'idempotency key required');
  end if;
  if v_kind not in ('lead', 'account', 'signal', 'recommendation')
     or length(v_ref) not between 1 and 200
     or v_outcome not in ('accepted', 'rejected')
     or (v_reason is not null and v_reason !~ '^[a-z][a-z0-9_]{1,40}$')
     or v_surface not in ('orion_card', 'orion_chat', 'atlas_review', 'lisa_signal', 'company_brain_page')
     or jsonb_typeof(v_in) <> 'object' then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'malformed decision');
  end if;

  -- The allow-list: unknown keys are dropped, wrong types are dropped, text is capped.
  if jsonb_typeof(v_in->'industry') = 'string' then
    v_features := v_features || jsonb_build_object('industry', left(btrim(v_in->>'industry'), 120));
  end if;
  if jsonb_typeof(v_in->'location') = 'string' then
    v_features := v_features || jsonb_build_object('location', left(btrim(v_in->>'location'), 120));
  end if;
  if jsonb_typeof(v_in->'employee_count') = 'number' and (v_in->>'employee_count')::numeric between 1 and 10000000 then
    v_features := v_features || jsonb_build_object('employee_count', floor((v_in->>'employee_count')::numeric)::bigint);
  end if;
  if jsonb_typeof(v_in->'trigger') = 'string' and v_in->>'trigger' in
     ('expansion', 'funding', 'hiring', 'product_launch', 'leadership_change', 'technology',
      'acquisition', 'partnership', 'contract_win', 'regulatory', 'layoffs') then
    v_features := v_features || jsonb_build_object('trigger', v_in->>'trigger');
  end if;
  if jsonb_typeof(v_in->'persona') = 'string' then
    v_features := v_features || jsonb_build_object('persona', left(btrim(v_in->>'persona'), 120));
  end if;

  insert into public.brain_decision_events
    (workspace_id, subject_kind, subject_ref, outcome, reason_code, features, decided_by, source_surface, idempotency_key)
  values (p_workspace_id, v_kind, v_ref, v_outcome, v_reason, v_features, p_actor_id, v_surface, p_idempotency_key)
  on conflict (workspace_id, idempotency_key) do nothing
  returning id into v_id;

  if v_id is null then
    select e.id into v_id from public.brain_decision_events e
     where e.workspace_id = p_workspace_id and e.idempotency_key = p_idempotency_key;
    return jsonb_build_object('outcome', 'ok', 'id', v_id, 'replayed', true);
  end if;
  return jsonb_build_object('outcome', 'ok', 'id', v_id, 'replayed', false);
end;
$$;
revoke all on function public.brain_decision_record(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.brain_decision_record(uuid, uuid, uuid, jsonb, text) to service_role;

-- ─────────────────────────────────────────────────────────── retention
-- Learning reads a 120-day window; events older than the given age are deleted. Service role only
-- (a scheduled job, to be configured with the deploy). Returns the number of rows removed.
create or replace function public.brain_decision_events_prune(p_older_than interval default interval '365 days')
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  if p_older_than is null or p_older_than < interval '130 days' then
    raise exception 'brain_decision_events_prune: keep at least 130 days (the learning window is 120)' using errcode = '22023';
  end if;
  delete from public.brain_decision_events where decided_at < now() - p_older_than;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function public.brain_decision_events_prune(interval) from public, anon, authenticated;
grant execute on function public.brain_decision_events_prune(interval) to service_role;
