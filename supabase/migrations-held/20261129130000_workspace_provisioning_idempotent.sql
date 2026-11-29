-- Workspace provisioning: idempotent under concurrency, deterministic default (Brain TEST, 2026-11-29).
--
-- HELD. One signup of the LISA fixture owner created FOUR workspaces within milliseconds:
-- provision_workspace_for_user checked for an existing membership and then inserted, with nothing
-- serialising concurrent callers, and the browser calls it from several effects at sign-in.
-- This replaces ONLY the function body:
--   • a per-user transaction-scoped advisory lock (pg_advisory_xact_lock) around check-and-insert,
--     so N concurrent calls create one workspace and all return it;
--   • a deterministic default when a user already has memberships: onboarded Brain first, then a
--     workspace the user created, then the oldest membership.
-- Unchanged: the caller check (a user provisions only their own workspace), grants, the seeded
-- Brain row and agents, and multi-workspace membership (invitations still add workspaces).
-- No data is changed: existing duplicate workspaces are left exactly as they are.
-- Rollback: rollback/20261129130000_workspace_provisioning_idempotent.down.sql (restores the
-- 20260929120000 body).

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

  -- ONE AT A TIME PER USER. Concurrent first-session calls (React effects re-running at sign-in)
  -- each saw "no membership yet" and each inserted a workspace. A transaction-scoped advisory lock
  -- on the user serialises them: the second caller waits, then finds the first caller's workspace.
  perform pg_advisory_xact_lock(hashtextextended('provision_workspace_for_user:' || _user_id::text, 0));

  -- THE DEFAULT, DETERMINISTICALLY: a workspace whose Company Brain onboarding is complete, then one
  -- the user created, then the oldest membership (ties broken by id). With accidental duplicates
  -- this returns the onboarded workspace, never an arbitrary empty one.
  select m.workspace_id into existing_id
  from public.workspace_members m
  join public.workspaces w on w.id = m.workspace_id
  left join public.company_brain b on b.workspace_id = m.workspace_id
  where m.user_id = _user_id
  order by coalesce(b.onboarding_completed, false) desc,
           (w.created_by = _user_id) desc,
           m.created_at asc,
           m.workspace_id asc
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
