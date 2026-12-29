-- CONTENT: WHO MAY WRITE, WHAT WAS APPROVED, AND BY WHOM (Phase A, audit 2026-12-29 B6, B7, B11, B12, B14)
--
-- HELD. Not applied anywhere. Apply after 20260911150000_content_version_empty_draft.sql.
-- Re-runnable. Rollback: rollback/20261229120000_content_approval_integrity.down.sql
--
-- Before this file:
--   * any member, a viewer included, could insert, edit, approve and delete content through the API;
--   * `approved` was a status anybody could set. It stayed on after the text was changed, and nothing
--     recorded who approved, which version, or what they had been warned about;
--   * a client could insert version and asset rows by hand, for another workspace's draft too;
--   * a client saving its own copy of `metadata` erased what the server had written meanwhile.
--
-- After it, one rule each:
--   * owner, admin and editor write; every member reads;
--   * `approved` exists only together with a review of exactly the current version, made through
--     `approve_content_version` (service role only; the `content-review` function calls it);
--   * changing the words, the structure or the image of approved content makes it a draft again;
--   * reviews are append-only;
--   * versions and assets are written by the server.

-- ── who may write ────────────────────────────────────────────────────────────
create or replace function public.content_may_edit(p_user uuid, p_workspace uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.workspace_members m
     where m.workspace_id = p_workspace and m.user_id = p_user
       and lower(btrim(coalesce(m.role, ''))) in ('owner', 'admin', 'editor'));
$$;
revoke all on function public.content_may_edit(uuid, uuid) from public, anon;
grant execute on function public.content_may_edit(uuid, uuid) to authenticated, service_role;

-- ── the review record ────────────────────────────────────────────────────────
-- `reviewer_id` has no foreign key on purpose: the record of a decision outlives the account.
create table if not exists public.content_approval (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  content_item_id    uuid not null references public.content_item(id) on delete cascade,
  content_version_id uuid not null references public.content_item_version(id) on delete cascade,
  content_asset_id   uuid,
  decision           text not null check (decision in ('approved', 'withdrawn')),
  reviewer_id        uuid,
  reviewer_role      text,
  -- Everything the checks said about this version, and which warnings the reviewer accepted.
  findings           jsonb not null default '[]'::jsonb check (jsonb_typeof(findings) = 'array'),
  acknowledged       text[] not null default '{}',
  checks_version     text,
  note               text check (note is null or length(note) <= 1000),
  reason             text,
  created_at         timestamptz not null default now()
);
create index if not exists content_approval_item_idx on public.content_approval (content_item_id, created_at desc);
create index if not exists content_approval_workspace_idx on public.content_approval (workspace_id, created_at desc);
create index if not exists content_approval_version_idx on public.content_approval (content_version_id);

alter table public.content_approval enable row level security;
drop policy if exists "content_approval members read" on public.content_approval;
create policy "content_approval members read" on public.content_approval
  for select using (public.has_workspace_access(auth.uid(), workspace_id));
revoke all on table public.content_approval from public, anon, authenticated, service_role;
grant select on table public.content_approval to authenticated, service_role;

create or replace function public.content_approval_append_only()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin
  -- A cascade from deleting the draft or the workspace arrives from inside another trigger.
  if TG_OP = 'DELETE' and pg_trigger_depth() > 1 then return OLD; end if;
  raise exception 'content_approval_is_append_only' using errcode = '42501';
end;
$$;
drop trigger if exists content_approval_append_only on public.content_approval;
create trigger content_approval_append_only
  before update or delete on public.content_approval
  for each row execute function public.content_approval_append_only();

alter table public.content_item add column if not exists approved_version_id uuid references public.content_item_version(id) on delete set null;
alter table public.content_item add column if not exists approved_by uuid;
alter table public.content_item add column if not exists approved_at timestamptz;

-- ── versions: written only by the trigger, always for the draft's own workspace ──
create or replace function public.content_item_next_version()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare v_ws uuid;
begin
  select i.workspace_id into v_ws from public.content_item i where i.id = NEW.content_item_id;
  if v_ws is distinct from NEW.workspace_id then
    raise exception 'content_version_workspace_mismatch' using errcode = '42501';
  end if;
  select coalesce(max(v.version), 0) + 1 into NEW.version
    from public.content_item_version v where v.content_item_id = NEW.content_item_id;
  return NEW;
end;
$$;

create or replace function public.content_item_record_version()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_id uuid;
  v_manual boolean := (NEW.last_generation_source = 'manual_edit');
begin
  if TG_OP = 'INSERT' and coalesce(NEW.body, '') = '' then return NEW; end if;
  insert into public.content_item_version
    (content_item_id, workspace_id, title, body, created_by, generation_source, model, provider, task_id, prompt_context)
  values
    (NEW.id, NEW.workspace_id, NEW.title, NEW.body,
     -- WHO EDITED IT, not who created the draft.
     case when v_manual then coalesce(auth.uid(), NEW.created_by) else NEW.created_by end,
     NEW.last_generation_source,
     case when v_manual then null else nullif(NEW.metadata->>'last_model', '') end,
     case when v_manual then null else nullif(NEW.metadata->>'last_provider', '') end,
     case when v_manual then null else (nullif(NEW.metadata->>'last_task_id', ''))::uuid end,
     case when v_manual then '{}'::jsonb else coalesce(NEW.metadata->'last_prompt_context', '{}'::jsonb) end)
  returning id into v_id;
  update public.content_item set current_version_id = v_id where id = NEW.id;
  return NEW;
end;
$$;
revoke all on function public.content_item_next_version() from public, anon, authenticated;
revoke all on function public.content_item_record_version() from public, anon, authenticated;

drop policy if exists "content_item_version members insert" on public.content_item_version;
drop policy if exists "content_asset members insert" on public.content_asset;

-- ── the guard on the draft itself ────────────────────────────────────────────
-- SECURITY INVOKER on purpose: `current_user` tells a browser write from a server one.
create or replace function public.content_item_guard()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
declare
  v_client boolean := current_user in ('authenticated', 'anon');
  -- What a browser may write into `metadata`. Everything else there belongs to the server.
  v_client_keys constant text[] := array['brief', 'brief_input', 'topic'];
  v_server_keys constant text[] := array[
    'content_strategy', 'content_artifact', 'content_format', 'platform', 'visual_brief', 'content_formats_version',
    'content_review_flags', 'content_evidence', 'content_checks', 'revision_requests',
    'last_task_id', 'last_model', 'last_provider', 'last_prompt_context'];
begin
  if TG_OP = 'INSERT' then
    if NEW.status = 'approved' then
      raise exception 'content_approval_required' using errcode = '42501', hint = 'Approve a version through content-review.';
    end if;
    NEW.approved_version_id := null; NEW.approved_by := null; NEW.approved_at := null;
    if v_client then
      NEW.created_by := auth.uid();
      NEW.current_version_id := null; NEW.current_asset_id := null; NEW.agent_slug := null;
      NEW.last_generation_source := 'manual_edit';
      NEW.metadata := coalesce(NEW.metadata, '{}'::jsonb) - v_server_keys;
    end if;
    if NEW.source_type = 'signal' and NEW.source_signal_id is null then
      raise exception 'content_signal_source_requires_signal' using errcode = '23514';
    end if;
  else
    if NEW.workspace_id is distinct from OLD.workspace_id then
      raise exception 'content_workspace_is_fixed' using errcode = '42501';
    end if;
    if v_client then
      if NEW.current_version_id is distinct from OLD.current_version_id
        or NEW.current_asset_id is distinct from OLD.current_asset_id
        or NEW.approved_version_id is distinct from OLD.approved_version_id
        or NEW.approved_by is distinct from OLD.approved_by
        or NEW.approved_at is distinct from OLD.approved_at
        or NEW.created_by is distinct from OLD.created_by
        or NEW.source_type is distinct from OLD.source_type
        or NEW.source_signal_id is distinct from OLD.source_signal_id then
        raise exception 'content_field_is_server_owned' using errcode = '42501';
      end if;
      NEW.agent_slug := OLD.agent_slug;
      -- A person changed the words: that is an edit, whatever the request says.
      NEW.last_generation_source := case
        when NEW.body is distinct from OLD.body or NEW.title is distinct from OLD.title then 'manual_edit'
        else OLD.last_generation_source end;
      -- The browser's copy of the server's keys may be old. Only its own keys are taken from it.
      if NEW.metadata is distinct from OLD.metadata then
        NEW.metadata := (coalesce(OLD.metadata, '{}'::jsonb) - v_client_keys) || coalesce((
          select jsonb_object_agg(k, NEW.metadata->k) from unnest(v_client_keys) k where NEW.metadata ? k), '{}'::jsonb);
      end if;
    end if;

    -- APPROVED MEANS THIS VERSION. Changing what would be posted makes it a draft again, whoever does it.
    if OLD.status = 'approved' and NEW.status = 'approved' and (
         NEW.body is distinct from OLD.body or NEW.title is distinct from OLD.title
      or NEW.current_asset_id is distinct from OLD.current_asset_id
      or NEW.metadata->'content_artifact' is distinct from OLD.metadata->'content_artifact') then
      NEW.status := 'draft';
    end if;
    if NEW.status = 'approved' and OLD.status is distinct from 'approved' then
      if v_client or NEW.approved_version_id is null or NEW.current_version_id is distinct from NEW.approved_version_id
        or NEW.body is distinct from OLD.body or NEW.title is distinct from OLD.title
        or not exists (select 1 from public.content_approval a
                        where a.content_item_id = NEW.id and a.content_version_id = NEW.approved_version_id
                          and a.decision = 'approved' and a.reviewer_id = NEW.approved_by) then
        raise exception 'content_approval_required' using errcode = '42501', hint = 'Approve a version through content-review.';
      end if;
    end if;
    if NEW.status <> 'approved' then
      NEW.approved_version_id := null; NEW.approved_by := null; NEW.approved_at := null;
    end if;
  end if;

  -- The signal behind a draft must be this workspace's own. (A deleted signal sets this to null; that is allowed.)
  if NEW.source_signal_id is not null and (TG_OP = 'INSERT' or NEW.source_signal_id is distinct from OLD.source_signal_id)
    and not exists (select 1 from public.signal_events s where s.id = NEW.source_signal_id and s.workspace_id = NEW.workspace_id) then
    raise exception 'content_signal_workspace_mismatch' using errcode = '42501';
  end if;
  return NEW;
end;
$$;
revoke all on function public.content_item_guard() from public, anon, authenticated;
drop trigger if exists content_item_guard on public.content_item;
create trigger content_item_guard
  before insert or update on public.content_item
  for each row execute function public.content_item_guard();

-- An approval that ended is recorded too, with who ended it.
create or replace function public.content_item_log_withdrawal()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  -- Content approved before this file has no version to refer to, so there is nothing to record against.
  if OLD.approved_version_id is null then return NEW; end if;
  insert into public.content_approval (workspace_id, content_item_id, content_version_id, content_asset_id, decision, reviewer_id, reason)
  values (NEW.workspace_id, NEW.id, OLD.approved_version_id, OLD.current_asset_id, 'withdrawn', auth.uid(),
    case when NEW.status = 'archived' then 'archived'
         when NEW.body is distinct from OLD.body or NEW.title is distinct from OLD.title then 'text_changed'
         when NEW.current_asset_id is distinct from OLD.current_asset_id then 'image_changed'
         when NEW.metadata->'content_artifact' is distinct from OLD.metadata->'content_artifact' then 'structure_changed'
         else 'returned_to_draft' end);
  return NEW;
end;
$$;
revoke all on function public.content_item_log_withdrawal() from public, anon, authenticated;
drop trigger if exists content_item_log_withdrawal on public.content_item;
create trigger content_item_log_withdrawal
  after update on public.content_item
  for each row when (OLD.status = 'approved' and NEW.status <> 'approved')
  execute function public.content_item_log_withdrawal();

-- ── policies ─────────────────────────────────────────────────────────────────
drop policy if exists "content_item members insert" on public.content_item;
drop policy if exists "content_item members update" on public.content_item;
drop policy if exists "content_item members delete" on public.content_item;
drop policy if exists "content_item editors insert" on public.content_item;
drop policy if exists "content_item editors update" on public.content_item;
drop policy if exists "content_item editors delete" on public.content_item;
create policy "content_item editors insert" on public.content_item
  for insert with check (public.content_may_edit(auth.uid(), workspace_id));
create policy "content_item editors update" on public.content_item
  for update using (public.content_may_edit(auth.uid(), workspace_id))
          with check (public.content_may_edit(auth.uid(), workspace_id));
-- Content that was ever reviewed is archived, never deleted: the record would go with it.
create policy "content_item editors delete" on public.content_item
  for delete using (public.content_may_edit(auth.uid(), workspace_id)
    and not exists (select 1 from public.content_approval a where a.content_item_id = content_item.id));

-- ── the one way to approve ───────────────────────────────────────────────────
-- The caller (content-review) has authenticated the person and computed the findings. This function
-- trusts neither the role nor the version it is given: both are read again under a lock.
create or replace function public.approve_content_version(
  p_workspace_id uuid, p_content_item_id uuid, p_version_id uuid, p_reviewer uuid, p_seen_at timestamptz,
  p_findings jsonb, p_acknowledged text[], p_checks_version text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  v_item public.content_item%rowtype;
  v_role text;
  v_review uuid;
begin
  select lower(btrim(coalesce(m.role, ''))) into v_role from public.workspace_members m
   where m.workspace_id = p_workspace_id and m.user_id = p_reviewer for share;
  if v_role is null or v_role not in ('owner', 'admin', 'editor') then
    return jsonb_build_object('outcome', 'forbidden_role');
  end if;
  select * into v_item from public.content_item i
   where i.id = p_content_item_id and i.workspace_id = p_workspace_id for update;
  if not found then return jsonb_build_object('outcome', 'not_found'); end if;
  if v_item.status = 'approved' and v_item.approved_version_id = p_version_id then
    return jsonb_build_object('outcome', 'already_approved', 'version_id', p_version_id);
  end if;
  if v_item.status <> 'draft' then return jsonb_build_object('outcome', 'not_a_draft', 'status', v_item.status); end if;
  if btrim(v_item.body) = '' then return jsonb_build_object('outcome', 'empty'); end if;
  -- The findings describe the row as it was read. Any later change, to text or metadata, asks for a new look.
  if p_version_id is null or v_item.current_version_id is distinct from p_version_id
    or v_item.updated_at is distinct from p_seen_at then
    return jsonb_build_object('outcome', 'version_changed', 'version_id', v_item.current_version_id);
  end if;
  if p_findings is null or jsonb_typeof(p_findings) <> 'array' or p_checks_version is null then
    return jsonb_build_object('outcome', 'not_checked');
  end if;
  if exists (select 1 from jsonb_array_elements(p_findings) f where coalesce(f->>'severity', 'block') not in ('warn', 'note')) then
    return jsonb_build_object('outcome', 'blocked');
  end if;
  if exists (select 1 from jsonb_array_elements(p_findings) f
              where f->>'severity' = 'warn' and not (coalesce(f->>'id', '') = any (coalesce(p_acknowledged, '{}')) and coalesce(f->>'id', '') <> '')) then
    return jsonb_build_object('outcome', 'unacknowledged');
  end if;
  insert into public.content_approval
    (workspace_id, content_item_id, content_version_id, content_asset_id, decision, reviewer_id, reviewer_role,
     findings, acknowledged, checks_version, note)
  values (p_workspace_id, p_content_item_id, p_version_id, v_item.current_asset_id, 'approved', p_reviewer, v_role,
     p_findings,
     coalesce((select array_agg(f->>'id') from jsonb_array_elements(p_findings) f where f->>'severity' = 'warn'), '{}'),
     p_checks_version, nullif(btrim(left(coalesce(p_note, ''), 1000)), ''))
  returning id into v_review;
  update public.content_item
     set status = 'approved', approved_version_id = p_version_id, approved_by = p_reviewer, approved_at = now()
   where id = p_content_item_id;
  return jsonb_build_object('outcome', 'approved', 'approval_id', v_review, 'version_id', p_version_id);
end;
$$;
revoke all on function public.approve_content_version(uuid, uuid, uuid, uuid, timestamptz, jsonb, text[], text, text) from public, anon, authenticated;
grant execute on function public.approve_content_version(uuid, uuid, uuid, uuid, timestamptz, jsonb, text[], text, text) to service_role;

comment on table public.content_approval is
  'Append-only record of content reviews: which version, by whom, with which findings and accepted warnings. Written only by approve_content_version and the withdrawal trigger.';
