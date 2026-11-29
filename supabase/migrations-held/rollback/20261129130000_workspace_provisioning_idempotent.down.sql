-- Rollback of 20261129130000_workspace_provisioning_idempotent.sql: the provision_workspace_for_user
-- body exactly as 20260929120000_lock_down_definer_rpcs.sql defined it. No data is changed.
CREATE OR REPLACE FUNCTION public.provision_workspace_for_user(_user_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  existing_id uuid;
  new_id uuid;
  display_name text;
begin
  -- LAUNCH HARDENING: a signed-in user may provision only THEIR OWN workspace.
  -- This function is SECURITY DEFINER and was executable by anon, so any caller
  -- could create a workspace for — or learn the workspace id of — any user id.
  if coalesce(auth.role(), '') <> 'service_role'
     and (auth.uid() is null or auth.uid() <> _user_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select workspace_id into existing_id
  from public.workspace_members
  where user_id = _user_id
  order by created_at asc
  limit 1;

  if existing_id is not null then
    -- Idempotent, and it repairs an older workspace that predates seeding.
    perform public.seed_agents_for_workspace(existing_id);
    return existing_id;
  end if;

  select coalesce(nullif(p.full_name, ''), 'My Workspace')
    into display_name
  from public.profiles p
  where p.user_id = _user_id
  limit 1;

  if display_name is null then
    display_name := 'My Workspace';
  end if;

  insert into public.workspaces (name, created_by)
  values (display_name || '''s Workspace', _user_id)
  returning id into new_id;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (new_id, _user_id, 'owner')
  on conflict (workspace_id, user_id) do nothing;

  insert into public.company_brain (workspace_id, profile)
  values (new_id, '{}'::jsonb)
  on conflict (workspace_id) do nothing;

  perform public.seed_agents_for_workspace(new_id);

  return new_id;
end $function$;
