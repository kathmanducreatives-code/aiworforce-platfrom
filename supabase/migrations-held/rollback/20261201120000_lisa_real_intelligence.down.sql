-- Rollback of 20261201120000_lisa_real_intelligence.sql. Restores monitoring_plan_decide (target-guard
-- version) and lisa_verification_of exactly as before, drops monitoring_plan_record_run, the schedule
-- columns and the due index. REFUSES if a plan is 'cancelled' or 'degraded' (the old status CHECK would
-- reject those rows): move them to 'rejected'/'paused' by hand first, after review. No row is deleted.
do $$ begin
  if exists (select 1 from public.monitoring_plans where status in ('cancelled', 'degraded')) then
    raise exception 'rollback refused: cancelled/degraded plans exist; review them first';
  end if;
end $$;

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
  if p_decision in ('approve', 'activate') then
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
  elsif p_decision = 'activate' then
    if v_plan.status <> 'approved' and v_plan.status <> 'paused' then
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
       set status = 'active', activated_by = v_uid, activated_at = now(), monitoring_subject_id = v_subject, updated_at = now()
     where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'active', 'monitoring_subject_id', v_subject);
  elsif p_decision = 'pause' then
    if v_plan.status <> 'active' then
      return jsonb_build_object('outcome', 'invalid_transition', 'status', v_plan.status);
    end if;
    update public.monitoring_subjects set enabled = false, updated_at = now()
     where id = v_plan.monitoring_subject_id and workspace_id = v_plan.workspace_id;
    update public.monitoring_plans set status = 'paused', updated_at = now() where id = p_plan_id;
    return jsonb_build_object('outcome', 'ok', 'status', 'paused');
  end if;
  return jsonb_build_object('outcome', 'invalid_decision');
end;
$$;
revoke all on function public.monitoring_plan_decide(uuid, text) from public, anon;
grant execute on function public.monitoring_plan_decide(uuid, text) to authenticated;

create or replace function public.lisa_verification_of(p_workspace_id uuid, p_event_id uuid, p_category text)
returns jsonb
language plpgsql
stable
set search_path = ''
as $$
declare
  v_independent int;
  v_self boolean;
  v_neg text[];
  v_retracted boolean;
  v_lo numeric; v_hi numeric; v_amounts int;
  v_contra text[] := '{}';
  v_sources text[];
begin
  select count(distinct e.normalized_value->>'domain') filter (where e.normalized_value->>'source_type' in ('news', 'other')),
         coalesce(bool_or(e.normalized_value->>'source_type' = 'company_site'), false),
         coalesce(array_agg((e.normalized_value->>'domain') || ' says "' || (e.normalized_value->>'negation') || '"')
                    filter (where coalesce(e.normalized_value->>'negation', '') <> ''), '{}'),
         coalesce(bool_or(coalesce(e.normalized_value->>'negation', '') ~* '\m(retracts?|retracted|cancell?ed|cancels|scrapped|false report|withdrawn|withdraws)\M'), false),
         min((e.normalized_value->'attributes'->>'amount_usd_m')::numeric) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         max((e.normalized_value->'attributes'->>'amount_usd_m')::numeric) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         count(*) filter (where jsonb_typeof(e.normalized_value->'attributes'->'amount_usd_m') = 'number'),
         coalesce(array_agg(distinct e.normalized_value->>'domain') filter (where e.normalized_value ? 'domain'), '{}')
    into v_independent, v_self, v_neg, v_retracted, v_lo, v_hi, v_amounts, v_sources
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
                  else 'single_source' end,
    'independent_sources', v_independent,
    'sources', to_jsonb(v_sources),
    'contradictions', to_jsonb(v_contra),
    'retracted', v_retracted,
    'column_status', case when cardinality(v_contra) > 0 then 'unverified'
                          when v_independent >= 2 then 'provider_verified'
                          when v_self then 'self_reported'
                          else 'unverified' end,
    'confidence', case when cardinality(v_contra) > 0 then 'low'
                       when v_independent >= 2 then 'high'
                       when v_self then case when v_independent > 0 then 'high' else 'medium' end
                       else 'low' end
  );
end;
$$;
revoke all on function public.lisa_verification_of(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.lisa_verification_of(uuid, uuid, text) to service_role;

drop function if exists public.monitoring_plan_record_run(uuid, uuid, boolean, text);
drop index if exists public.monitoring_plans_due_idx;
alter table public.monitoring_plans drop constraint if exists monitoring_plans_failures_nonneg;
alter table public.monitoring_plans drop column if exists last_error;
alter table public.monitoring_plans drop column if exists consecutive_failures;
alter table public.monitoring_plans drop column if exists last_failure_at;
alter table public.monitoring_plans drop column if exists last_success_at;
alter table public.monitoring_plans drop column if exists last_run_at;
alter table public.monitoring_plans drop column if exists next_run_at;
alter table public.monitoring_plans drop constraint if exists monitoring_plans_approval_coherent;
alter table public.monitoring_plans add constraint monitoring_plans_approval_coherent
  check (status in ('draft', 'rejected') or approved_by is not null);
alter table public.monitoring_plans drop constraint if exists monitoring_plans_status_valid;
alter table public.monitoring_plans add constraint monitoring_plans_status_valid
  check (status in ('draft', 'approved', 'active', 'rejected', 'paused'));
