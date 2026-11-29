-- Rollback of 20261129120000_monitoring_plan_target_guard.sql: restores monitoring_plan_decide exactly as
-- 20261128140000 defined it and drops the guard helpers. No data is changed.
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
drop function if exists public.monitoring_plan_target_problem(public.monitoring_plans);
drop function if exists public.monitoring_plan_terms_overlap(text, text);
