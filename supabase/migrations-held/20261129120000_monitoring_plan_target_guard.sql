-- Signals · monitoring plan target guard (Brain TEST acceptance, 2026-11-29).
--
-- HELD. A chat request produced a plan "Watch Consumer retail": the Company Brain's EXCLUDED industry
-- stored as a named-company target (kind 'company', identifier 'Consumer retail'). Approving and
-- activating it would have created an ENABLED tracked_company subject for an excluded industry.
-- The plan builder no longer produces such plans (monitoringPlan.ts / monitorTargetGuard.ts); this
-- makes the database refuse to APPROVE or ACTIVATE any plan that still does:
--   target_excluded       the positive target (company label/identifier, or an ICP industry)
--                         overlaps the plan's own exclusions
--   target_not_a_company  a company plan whose identifier is not a domain or LinkedIn company URL
-- Rejecting such a plan stays allowed (that is how it is cleared). No data is changed or deleted.
-- Rollback: rollback/20261129120000_monitoring_plan_target_guard.down.sql (restores the previous
-- monitoring_plan_decide and drops the helper).

create or replace function public.monitoring_plan_terms_overlap(a text, b text)
returns boolean language sql immutable set search_path = '' as $$
  with n as (
    select btrim(regexp_replace(regexp_replace(lower(coalesce(a, '')), '[^a-z0-9]+', ' ', 'g'), 's( |$)', '\1', 'g')) as x,
           btrim(regexp_replace(regexp_replace(lower(coalesce(b, '')), '[^a-z0-9]+', ' ', 'g'), 's( |$)', '\1', 'g')) as y
  )
  select x <> '' and y <> '' and (x = y or (' ' || x || ' ') like ('% ' || y || ' %') or (' ' || y || ' ') like ('% ' || x || ' %'))
  from n;
$$;

create or replace function public.monitoring_plan_target_problem(p_plan public.monitoring_plans)
returns text language plpgsql stable set search_path = '' as $$
declare
  v_excluded text[];
  v_label text := coalesce(p_plan.target->>'label', '');
  v_id text := coalesce(p_plan.target->>'identifier', '');
begin
  select coalesce(array_agg(e), '{}') into v_excluded from (
    select jsonb_array_elements_text(coalesce(p_plan.target->'excluded_industries', '[]'::jsonb)) as e
    union
    select jsonb_array_elements_text(coalesce(p_plan.constraints->'respects_exclusions', '[]'::jsonb))
  ) s where btrim(e) <> '';
  if p_plan.kind = 'company' then
    if exists (select 1 from unnest(v_excluded) e
                where public.monitoring_plan_terms_overlap(v_label, e) or public.monitoring_plan_terms_overlap(v_id, e)) then
      return 'target_excluded';
    end if;
    if v_id !~* '^(https?://)?(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(/\S*)?$' and v_id !~* 'linkedin\.com/company/[^/[:space:]]+' then
      return 'target_not_a_company';
    end if;
    return null;
  end if;
  if exists (select 1 from jsonb_array_elements_text(coalesce(p_plan.target->'industries', '[]'::jsonb)) i, unnest(v_excluded) e
              where public.monitoring_plan_terms_overlap(i, e)) then
    return 'target_excluded';
  end if;
  return null;
end;
$$;
revoke all on function public.monitoring_plan_target_problem(public.monitoring_plans) from public, anon, authenticated;
revoke all on function public.monitoring_plan_terms_overlap(text, text) from public, anon;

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
