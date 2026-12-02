-- LISA · real-world intelligence engine (2026-12-01): recurring-plan lifecycle and the verification recount.
--
-- HELD. Applied in the database-contract lane and, with approval, on Brain TEST by
-- scripts/test-project/brain-test/install-lisa.sh. Additive: no row is changed or deleted, no job is
-- scheduled, and nothing here calls a provider. Rollback: rollback/20261201120000_lisa_real_intelligence.down.sql
--
-- 1. monitoring_plans lifecycle: + 'cancelled' (final; a draft or active plan can be cancelled) and
--    + 'degraded' (set by the service after repeated failed scheduled runs; nothing runs until a
--    person resumes it). Schedule bookkeeping columns: next_run_at, last_run_at, last_success_at,
--    last_failure_at, consecutive_failures, last_error. They are written by monitoring_plan_decide and
--    monitoring_plan_record_run only.
-- 2. monitoring_plan_decide: + 'cancel', + 'resume' (paused/degraded → active, same target guard as
--    approve/activate), 'activate'/'resume' refuse a one-time plan (once_plan_not_recurring), and
--    activation sets the first next_run_at. Every other path is unchanged.
-- 3. monitoring_plan_record_run (service role only): records one scheduled run's outcome; on failure it
--    backs off (retry delay = min(cadence, 6h × 2^(n−1))) and after 3 consecutive failures marks the plan
--    'degraded' and disables its subject — no uncontrolled retries.
-- 4. lisa_verification_of: a wire release ('press_release') is the company's own word (self-reported,
--    never independent); a structured job posting ('provider_structured') with no independent press is
--    its own level 'provider_structured' (medium confidence) instead of 'single_source'. Syndicated
--    copies ('syndicated') stay outside the independent count, as before (only news/other count).

alter table public.monitoring_plans drop constraint if exists monitoring_plans_status_valid;
alter table public.monitoring_plans add constraint monitoring_plans_status_valid
  check (status in ('draft', 'approved', 'active', 'rejected', 'paused', 'cancelled', 'degraded'));
alter table public.monitoring_plans drop constraint if exists monitoring_plans_approval_coherent;
alter table public.monitoring_plans add constraint monitoring_plans_approval_coherent
  check (status in ('draft', 'rejected', 'cancelled') or approved_by is not null);

alter table public.monitoring_plans add column if not exists next_run_at timestamptz;
alter table public.monitoring_plans add column if not exists last_run_at timestamptz;
alter table public.monitoring_plans add column if not exists last_success_at timestamptz;
alter table public.monitoring_plans add column if not exists last_failure_at timestamptz;
alter table public.monitoring_plans add column if not exists consecutive_failures integer not null default 0;
alter table public.monitoring_plans add column if not exists last_error text;
alter table public.monitoring_plans drop constraint if exists monitoring_plans_failures_nonneg;
alter table public.monitoring_plans add constraint monitoring_plans_failures_nonneg check (consecutive_failures >= 0);
create index if not exists monitoring_plans_due_idx on public.monitoring_plans (next_run_at) where status = 'active';

create or replace function public.monitoring_plan_decide(p_plan_id uuid, p_decision text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_plan public.monitoring_plans;
  v_role text;
  v_subject uuid;
  v_kind text;
  v_problem text;
begin
  if v_uid is null then
    return jsonb_build_object('outcome', 'unauthenticated');
  end if;
  select * into v_plan from public.monitoring_plans where id = p_plan_id for update;
  if not found then
    return jsonb_build_object('outcome', 'not_found');
  end if;
  select lower(btrim(m.role)) into v_role from public.workspace_members m
   where m.workspace_id = v_plan.workspace_id and m.user_id = v_uid;
  if v_role is null then
    return jsonb_build_object('outcome', 'not_member');
  end if;
  if v_role not in ('owner', 'admin', 'editor') then
    return jsonb_build_object('outcome', 'forbidden_role', 'role', v_role);
  end if;

  -- A plan whose target contradicts its own exclusions, or is not a company, is never approved or
  -- activated (it can still be rejected).
  if p_decision in ('approve', 'activate', 'resume') then
    v_problem := public.monitoring_plan_target_problem(v_plan);
    if v_problem is not null then
      return jsonb_build_object('outcome', v_problem, 'status', v_plan.status);
    end if;
  end if;

  if p_decision in ('approve', 'reject') then
    if v_plan.status <> 'draft' then
      return jsonb_build_object('outcome', 'invalid_transition', 'status', v_plan.status);
    end if;
    update public.monitoring_plans
       set status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
           approved_by = case when p_decision = 'approve' then v_uid else null end,
           approved_at = case when p_decision = 'approve' then now() else null end,
           updated_at = now()
     where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', case when p_decision = 'approve' then 'approved' else 'rejected' end);
  elsif p_decision in ('activate', 'resume') then
    -- Recurring monitoring only: a one-time plan is run with Run once, never activated.
    if v_plan.frequency = 'once' then
      return jsonb_build_object('outcome', 'once_plan_not_recurring', 'status', v_plan.status);
    end if;
    if (p_decision = 'activate' and v_plan.status not in ('approved', 'paused'))
       or (p_decision = 'resume' and v_plan.status not in ('paused', 'degraded')) then
      return jsonb_build_object('outcome', 'invalid_transition', 'status', v_plan.status);
    end if;
    v_kind := case when v_plan.kind = 'icp' then 'icp' else 'tracked_company' end;
    if v_plan.monitoring_subject_id is not null then
      update public.monitoring_subjects set enabled = true, updated_at = now()
       where id = v_plan.monitoring_subject_id and workspace_id = v_plan.workspace_id;
      v_subject := v_plan.monitoring_subject_id;
    else
      insert into public.monitoring_subjects (workspace_id, subject_kind, identifier, label, signals, enabled)
      values (v_plan.workspace_id, v_kind,
              case when v_kind = 'icp' then null else v_plan.target->>'identifier' end,
              v_plan.title, to_jsonb(v_plan.signal_categories), true)
      returning id into v_subject;
    end if;
    update public.monitoring_plans
       set status = 'active', activated_by = v_uid, activated_at = now(), monitoring_subject_id = v_subject,
           -- The first run is due now; it happens only when the schedule flag is on (it is off).
           next_run_at = now(), consecutive_failures = 0, updated_at = now()
     where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'active', 'monitoring_subject_id', v_subject);
  elsif p_decision = 'pause' then
    if v_plan.status not in ('active', 'degraded') then
      return jsonb_build_object('outcome', 'invalid_transition', 'status', v_plan.status);
    end if;
    update public.monitoring_subjects set enabled = false, updated_at = now()
     where id = v_plan.monitoring_subject_id and workspace_id = v_plan.workspace_id;
    update public.monitoring_plans set status = 'paused', next_run_at = null, updated_at = now() where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'paused');
  elsif p_decision = 'cancel' then
    -- Final: a cancelled plan never runs again (a new plan is drafted instead). Nothing is deleted.
    if v_plan.status in ('cancelled', 'rejected') then
      return jsonb_build_object('outcome', 'invalid_transition', 'status', v_plan.status);
    end if;
    if v_plan.monitoring_subject_id is not null then
      update public.monitoring_subjects set enabled = false, updated_at = now()
       where id = v_plan.monitoring_subject_id and workspace_id = v_plan.workspace_id;
    end if;
    update public.monitoring_plans set status = 'cancelled', next_run_at = null, updated_at = now() where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'cancelled');
  end if;
  return jsonb_build_object('outcome', 'invalid_decision');
end;
$$;
revoke all on function public.monitoring_plan_decide(uuid, text) from public, anon;
grant execute on function public.monitoring_plan_decide(uuid, text) to authenticated;

create or replace function public.monitoring_plan_record_run(p_plan_id uuid, p_workspace_id uuid, p_ok boolean, p_error text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.monitoring_plans;
  v_cadence interval;
  v_n int;
  v_status text;
  v_next timestamptz;
begin
  select * into v_plan from public.monitoring_plans where id = p_plan_id and workspace_id = p_workspace_id for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if v_plan.status <> 'active' then return jsonb_build_object('outcome', 'not_active', 'status', v_plan.status); end if;
  v_cadence := case v_plan.frequency when 'daily' then interval '1 day' when 'weekly' then interval '7 days' else null end;
  if v_cadence is null then return jsonb_build_object('outcome', 'once_plan_not_recurring'); end if;
  if p_ok then
    update public.monitoring_plans
       set last_run_at = now(), last_success_at = now(), consecutive_failures = 0, last_error = null,
           next_run_at = now() + v_cadence, updated_at = now()
     where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'active', 'next_run_at', now() + v_cadence);
  end if;
  v_n := v_plan.consecutive_failures + 1;
  if v_n >= 3 then
    v_status := 'degraded'; v_next := null;
    update public.monitoring_subjects set enabled = false, updated_at = now()
     where id = v_plan.monitoring_subject_id and workspace_id = p_workspace_id;
  else
    v_status := 'active'; v_next := now() + least(v_cadence, interval '6 hours' * power(2, v_n - 1));
  end if;
  update public.monitoring_plans
     set last_run_at = now(), last_failure_at = now(), consecutive_failures = v_n, last_error = left(p_error, 500),
         status = v_status, next_run_at = v_next, updated_at = now()
   where id = p_plan_id;
  return jsonb_build_object('outcome', 'ok', 'status', v_status, 'consecutive_failures', v_n, 'next_run_at', v_next);
end;
$$;
revoke all on function public.monitoring_plan_record_run(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.monitoring_plan_record_run(uuid, uuid, boolean, text) to service_role;

create or replace function public.lisa_verification_of(p_workspace_id uuid, p_event_id uuid, p_category text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_independent int;
  v_self boolean;
  v_structured boolean;
  v_neg text[];
  v_retracted boolean;
  v_lo numeric; v_hi numeric; v_amounts int;
  v_contra text[] := '{}';
  v_sources text[];
begin
  select count(distinct e.normalized_value->>'domain') filter (where e.normalized_value->>'source_type' in ('news', 'other')),
         coalesce(bool_or(e.normalized_value->>'source_type' in ('company_site', 'press_release')), false),
         coalesce(bool_or(e.normalized_value->>'source_type' in ('provider_structured', 'job_board')), false),
         coalesce(array_agg((e.normalized_value->>'domain') || ' says "' || (e.normalized_value->>'negation') || '"')
                    filter (where coalesce(e.normalized_value->>'negation', '') <> ''), '{}'),
         coalesce(bool_or(coalesce(e.normalized_value->>'negation', '') ~* '\m(retracts?|retracted|cancell?ed|cancels|scrapped|false report|withdrawn|withdraws)\M'), false),
         min((e.normalized_value->'attributes'->>'amount_usd_m')::numeric) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         max((e.normalized_value->'attributes'->>'amount_usd_m')::numeric) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         count(*) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         coalesce(array_agg(distinct e.normalized_value->>'domain') filter (where e.normalized_value ? 'domain'), '{}')
    into v_independent, v_self, v_structured, v_neg, v_retracted, v_lo, v_hi, v_amounts, v_sources
    from public.signal_event_evidence e
   where e.workspace_id = p_workspace_id and e.signal_event_id = p_event_id;

  v_contra := v_neg;
  if p_category = 'funding' and v_amounts >= 2 and v_lo > 0 and (v_hi - v_lo) / v_lo > 0.25 then
    v_contra := v_contra || format('sources disagree on the amount ($%sM vs $%sM)', v_lo, v_hi);
  end if;

  return jsonb_build_object(
    'level', case when cardinality(v_contra) > 0 then 'contradicted'
                  when v_independent >= 2 then 'corroborated'
                  when v_self then 'self_reported'
                  when v_structured and v_independent = 0 then 'provider_structured'
                  else 'single_source' end,
    'independent_sources', v_independent,
    'sources', to_jsonb(v_sources),
    'contradictions', to_jsonb(v_contra),
    'retracted', v_retracted,
    'column_status', case when cardinality(v_contra) > 0 then 'unverified'
                          when v_independent >= 2 then 'provider_verified'
                          when v_self then 'self_reported'
                          when v_structured and v_independent = 0 then 'provider_verified'
                          else 'unverified' end,
    'confidence', case when cardinality(v_contra) > 0 then 'low'
                       when v_independent >= 2 then 'high'
                       when v_self then case when v_independent > 0 then 'high' else 'medium' end
                       when v_structured and v_independent = 0 then 'medium'
                       else 'low' end
  );
end;
$$;
revoke all on function public.lisa_verification_of(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lisa_verification_of(uuid, uuid, text) to service_role;
