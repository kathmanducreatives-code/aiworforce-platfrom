-- HELD. Not applied to any hosted project. Needs explicit approval. See README.md in this folder.
--
-- THE SHARED EVIDENCE STORE (functions/_shared/research/evidence.ts). Depends on the baseline only.
--
-- One small statement per row: about whom, what, from where, how well proven, until when. Why a new
-- table: signal_events holds LISA's events, provider_usage_ledger holds purchases and raw answers,
-- and company_brain_memory holds what a person approved. None of them can hold a provider's claim
-- about who a company is, with its licence, expiry and conflicts.
--
--   1. A row belongs to one workspace and is never read from another.
--   2. Expired, disputed or wrongly licensed rows are never returned.
--   3. What a person disputed stays disputed when the same statement is fetched again.
--   4. Only the server writes. Members may read their own workspace's current rows.
--   5. Nothing here writes to the Company Brain or to a lead.
--
-- Rollback: rollback/20270101120000_research_evidence.down.sql

create table public.research_evidence (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  id text not null check (id ~ '^[0-9a-f]{40}$'),
  subjects text[] not null check (cardinality(subjects) between 1 and 20),
  claim text not null check (claim in (
    'official_site', 'alternate_site', 'former_site', 'linkedin', 'legal_name', 'trading_name', 'former_name', 'parent', 'subsidiary', 'country', 'registry_id',
    'company_record', 'page_read', 'development', 'opening', 'filing', 'topic_source', 'search_interest', 'asked')),
  value jsonb not null check (pg_column_size(value) <= 32768),
  status text not null check (status in ('verified', 'supported', 'claimed', 'rejected')),
  basis text not null check (basis in ('person', 'own_site', 'site_move', 'register', 'record_site', 'named_record', 'provider', 'report')),
  why text not null,
  source text not null,
  provider text not null,
  url text check (url is null or (url ~ '^https?://' and length(url) <= 2000)),
  purchase text,
  published_on text,
  retrieved_at timestamptz not null,
  expires_at timestamptz not null,
  licence text not null,
  purpose text not null,
  conflicts text[] not null default '{}',
  disputed_at timestamptz,
  disputed_by uuid,
  dispute_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, id),
  -- A provider's word is never "verified", whoever writes the row.
  constraint research_evidence_basis_status check (not (status = 'verified' and basis in ('provider', 'named_record', 'record_site', 'report') and claim <> 'asked')),
  constraint research_evidence_licence check (purpose in ('our_testing', 'customer') and (licence in ('allowed', 'public_source') or (licence = 'unconfirmed' and purpose = 'our_testing'))),
  constraint research_evidence_keep check (expires_at > retrieved_at and expires_at <= retrieved_at + interval '366 days')
);
create index research_evidence_subjects on public.research_evidence using gin (subjects);
create index research_evidence_expiry on public.research_evidence (expires_at);

alter table public.research_evidence enable row level security;
revoke all on public.research_evidence from public, anon, authenticated, service_role;
-- Not the question that was asked, and not who disputed what: those are for owners, through the server.
grant select (workspace_id, id, subjects, claim, value, status, basis, why, source, provider, url, published_on, retrieved_at, expires_at, conflicts) on public.research_evidence to authenticated;
create policy research_evidence_member_read on public.research_evidence for select to authenticated
  using (public.has_workspace_access(auth.uid(), workspace_id) and disputed_at is null and expires_at > now() and claim <> 'asked' and licence in ('allowed', 'public_source'));

create function public.research_evidence_read(p_workspace uuid, p_subjects text[]) returns setof jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(r) - 'disputed_by' - 'dispute_reason' - 'created_at' - 'updated_at'
    from public.research_evidence r
   where r.workspace_id = p_workspace and r.subjects && p_subjects and r.disputed_at is null and r.expires_at > now()
   order by r.retrieved_at desc limit 500;
$$;

-- All rows or none. The same statement again is an update: fresher, and known by any key learned since.
create function public.research_evidence_write(p_rows jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 500 then raise exception 'up to 500 rows' using errcode = '22023'; end if;
  insert into public.research_evidence as t (workspace_id, id, subjects, claim, value, status, basis, why, source, provider, url, purchase, published_on, retrieved_at, expires_at, licence, purpose, conflicts)
  select distinct on (x.workspace_id, x.id) x.workspace_id, x.id, x.subjects, x.claim, x.value, x.status, x.basis, left(x.why, 200), x.source, x.provider, x.url, x.purchase, left(x.published_on, 40), x.retrieved_at, x.expires_at, x.licence, x.purpose, coalesce(x.conflicts, '{}')
    from jsonb_to_recordset(p_rows) as x(workspace_id uuid, id text, subjects text[], claim text, value jsonb, status text, basis text, why text, source text, provider text, url text, purchase text, published_on text, retrieved_at timestamptz, expires_at timestamptz, licence text, purpose text, conflicts text[])
   order by x.workspace_id, x.id, x.retrieved_at desc
  on conflict (workspace_id, id) do update set
    subjects = (select array_agg(distinct s order by s) from (select unnest(t.subjects || excluded.subjects) s limit 20) k),
    value = excluded.value, status = excluded.status, basis = excluded.basis, why = excluded.why, url = excluded.url, purchase = excluded.purchase, published_on = excluded.published_on,
    retrieved_at = excluded.retrieved_at, expires_at = excluded.expires_at, licence = excluded.licence, purpose = excluded.purpose, conflicts = excluded.conflicts, updated_at = now()
   where excluded.retrieved_at >= t.retrieved_at;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Somebody who may edit says: this is wrong. It is kept as history and never used again.
create function public.research_evidence_dispute(p_workspace uuid, p_id text, p_actor uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'a reason is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.workspace_members where workspace_id = p_workspace and user_id = p_actor and lower(trim(role)) in ('owner', 'admin', 'editor')) then
    raise exception 'not allowed in this workspace' using errcode = '42501';
  end if;
  update public.research_evidence set disputed_at = coalesce(disputed_at, now()), disputed_by = coalesce(disputed_by, p_actor), dispute_reason = coalesce(dispute_reason, left(trim(p_reason), 500)), updated_at = now()
   where workspace_id = p_workspace and id = p_id;
  return found;
end $$;

-- Deletes for good. Exactly what is named: one company, one purchase, one provider. Without a name only what has expired.
create function public.research_evidence_purge(p_workspace uuid, p_subject text default null, p_purchase text default null, p_provider text default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare v_n integer;
begin
  delete from public.research_evidence
   where (p_workspace is null or workspace_id = p_workspace)
     and case when p_subject is null and p_purchase is null and p_provider is null then expires_at <= now()
              else (p_subject is null or p_subject = any (subjects)) and (p_purchase is null or purchase = p_purchase) and (p_provider is null or provider = p_provider) end
     and (p_workspace is not null or (p_subject is null and p_purchase is null));
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function public.research_evidence_read(uuid, text[]) from public, anon, authenticated;
revoke all on function public.research_evidence_write(jsonb) from public, anon, authenticated;
revoke all on function public.research_evidence_dispute(uuid, text, uuid, text) from public, anon, authenticated;
revoke all on function public.research_evidence_purge(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.research_evidence_read(uuid, text[]), public.research_evidence_write(jsonb), public.research_evidence_dispute(uuid, text, uuid, text), public.research_evidence_purge(uuid, text, text, text) to service_role;
