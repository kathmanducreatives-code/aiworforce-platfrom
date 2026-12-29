-- Rollback of 20261229120000_content_approval_integrity.sql
--
-- Restores the earlier policies and functions: every member may write and approve again.
-- THE REVIEW RECORD IS KEPT: `content_approval` and the approved_* columns stay, readable and unused,
-- because dropping them would erase who approved what. The migration can be applied again on top.
begin;
drop trigger if exists content_item_guard on public.content_item;
drop trigger if exists content_item_log_withdrawal on public.content_item;
drop function if exists public.content_item_guard();
drop function if exists public.content_item_log_withdrawal();
drop function if exists public.approve_content_version(uuid, uuid, uuid, uuid, timestamptz, jsonb, text[], text, text);

create or replace function public.content_item_next_version()
returns trigger
language plpgsql
as $$
begin
  select coalesce(max(v.version), 0) + 1 into NEW.version
    from public.content_item_version v where v.content_item_id = NEW.content_item_id;
  return NEW;
end;
$$;
create or replace function public.content_item_record_version()
returns trigger
language plpgsql
as $$
declare
  v_id uuid;
  v_manual boolean := (NEW.last_generation_source = 'manual_edit');
begin
  -- Nothing has been written yet. The generation that follows is v1.
  if TG_OP = 'INSERT' and coalesce(NEW.body, '') = '' then
    return NEW;
  end if;

  insert into public.content_item_version
    (content_item_id, workspace_id, title, body, created_by,
     generation_source, model, provider, task_id, prompt_context)
  values
    (NEW.id, NEW.workspace_id, NEW.title, NEW.body, NEW.created_by,
     NEW.last_generation_source,
     case when v_manual then null else nullif(NEW.metadata->>'last_model', '') end,
     case when v_manual then null else nullif(NEW.metadata->>'last_provider', '') end,
     case when v_manual then null else (nullif(NEW.metadata->>'last_task_id', ''))::uuid end,
     case when v_manual then '{}'::jsonb
          else coalesce(NEW.metadata->'last_prompt_context', '{}'::jsonb) end)
  returning id into v_id;

  update public.content_item
     set current_version_id = v_id
   where id = NEW.id;

  return NEW;
end;
$$;
-- `create or replace` keeps the earlier options, so they are reset by name.
alter function public.content_item_next_version() security invoker reset search_path;
alter function public.content_item_record_version() security invoker reset search_path;
grant execute on function public.content_item_next_version() to public;
grant execute on function public.content_item_record_version() to public;

drop policy if exists "content_item editors insert" on public.content_item;
drop policy if exists "content_item editors update" on public.content_item;
drop policy if exists "content_item editors delete" on public.content_item;
drop policy if exists "content_item members insert" on public.content_item;
drop policy if exists "content_item members update" on public.content_item;
drop policy if exists "content_item members delete" on public.content_item;
create policy "content_item members insert" on public.content_item
  for insert with check (public.has_workspace_access(auth.uid(), workspace_id));
create policy "content_item members update" on public.content_item
  for update using (public.has_workspace_access(auth.uid(), workspace_id))
          with check (public.has_workspace_access(auth.uid(), workspace_id));
create policy "content_item members delete" on public.content_item
  for delete using (public.has_workspace_access(auth.uid(), workspace_id));
drop policy if exists "content_item_version members insert" on public.content_item_version;
create policy "content_item_version members insert" on public.content_item_version
  for insert with check (public.has_workspace_access(auth.uid(), workspace_id));
drop policy if exists "content_asset members insert" on public.content_asset;
create policy "content_asset members insert" on public.content_asset
  for insert with check (public.has_workspace_access(auth.uid(), workspace_id));
drop function if exists public.content_may_edit(uuid, uuid);
commit;
