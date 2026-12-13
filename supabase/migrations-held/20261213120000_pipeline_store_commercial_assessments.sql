-- M-1 · Safe shared account storage and commercial-assessment primitives (2026-12-13).
--
-- HELD. Applied in the database-contract lane only. Not approved for Brain TEST or production;
-- applying it to Brain TEST needs its own approval and the preflight in
-- docs/integration/M0_FOUNDATION_REPORT.md. Additive: no existing row's data changes, no row is
-- deleted, nothing is scheduled and nothing calls a provider.
-- Rollback: rollback/20261213120000_pipeline_store_commercial_assessments.down.sql
--
-- WHY (architecture rev 3 §7, ATLAS review §4.1): every writer of accounts.raw / lead_candidates.raw
-- read the row, merged in the application and wrote the whole object back. Two writers that read the
-- same version lost one update; persistVerification wrote from the snapshot loaded when its run
-- started. An application-side merge cannot fix that. This migration makes the write atomic in the
-- database and gives each agentory_pipeline key a version every writer can check.
--
-- 1. pipeline_versions (accounts, lead_candidates): per-key change counters for
--    raw.agentory_pipeline. Maintained ONLY by a trigger, so they are right whichever writer changed
--    the row (the RPC below, a legacy writer, or anything else): a writer cannot set or forge them.
--    The same trigger KEEPS raw.agentory_pipeline when an UPDATE replaces raw with an object that
--    lacks it entirely. That is the shape of the legacy upserts that rebuild raw from scratch
--    (memoryWriter's account upsert on (workspace_id, name)); no legitimate writer drops the whole
--    key (pipeline_patch deletes single keys, and every other writer sends it).
-- 2. pipeline_patch(...): sets or deletes named agentory_pipeline keys (and a few whitelisted columns)
--    under the row lock, computed from the LOCKED row, so keys it does not name are never touched.
--    Optional per-key expected versions and expected column values: on a mismatch nothing is written
--    and the caller gets the current values to recompute from. Workspace-scoped. Service role only.
-- 3. commercial_assessments: derived, versioned intelligence keyed by (workspace, account,
--    context_hash). Not a second Company Brain or evidence store: it holds the model's validated
--    output plus the hashes of the Brain slice and evidence it was computed from. Model SPEND is not
--    stored here: every attempt is an ordinary lead_execution_calls model_call row (the existing
--    ledger behind lead_model_calls and MODEL_SPEND_CEILING_USD).
-- 4. commercial_assessment_claim / _record_response / _fail_call / _complete: single flight with a
--    lease, bounded attempts, budget lines checked under a per-workspace lock, and crash recovery:
--      * a provider response is stored WITH its metered cost in one transaction, before the result
--        is validated or used. A worker that dies after that point causes no second model call: the
--        next claimant ADOPTS the stored response instead of calling the model again;
--      * a worker that dies between sending the call and storing the answer leaves an UNCERTAIN
--        attempt: it is RECORDED at its reserved upper bound (never $0), counts against the attempt
--        limit, and a later answer from that worker corrects the record to the metered cost;
--      * attempts per context are capped (default 2); after that the assessment is 'failed' and only
--        a new, explicit trigger with a new context can start another.
--    WHAT IS AND IS NOT GUARANTEED ABOUT MONEY: Agentory records every attempt once and never makes
--    a second call for an answer it already holds. It CANNOT prove the provider billed exactly once:
--    model APIs offer no idempotency for completions, a request that timed out may still have been
--    processed and billed, and a retry after such an attempt may be billed twice. Both attempts are
--    then recorded, the uncertain one at its reserved upper bound, so recorded spend is an upper
--    bound of what the provider can have billed, never a lower one.
-- 5. pipeline_field_owners: which writer owns each agentory_pipeline key and each whitelisted
--    column, enforced INSIDE pipeline_patch (p_owner). Read-only to the service role; only a
--    migration changes it. This stops a writer (or a bug) using the RPC to write another agent's
--    field. It is not a defence against a leaked service-role key: that key can update the tables
--    directly, as it always could.

-- ── 1. per-key versions, maintained by trigger ──────────────────────────────────────────────────

alter table public.accounts add column if not exists pipeline_versions jsonb not null default '{}'::jsonb;
alter table public.lead_candidates add column if not exists pipeline_versions jsonb not null default '{}'::jsonb;

comment on column public.accounts.pipeline_versions is
  'Per-key change counters for raw.agentory_pipeline, maintained by trigger pipeline_versions_bump. Never written by application code.';
comment on column public.lead_candidates.pipeline_versions is
  'Per-key change counters for raw.agentory_pipeline, maintained by trigger pipeline_versions_bump. Never written by application code.';

create or replace function public.pipeline_versions_bump()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_old jsonb := '{}'::jsonb;
  v_new jsonb := coalesce(new.raw -> 'agentory_pipeline', '{}'::jsonb);
  v_ver jsonb := '{}'::jsonb;
  k text;
begin
  if jsonb_typeof(v_new) is distinct from 'object' then v_new := '{}'::jsonb; end if;
  if tg_op = 'UPDATE' then
    -- A legacy rebuild of raw must not erase the shared pipeline state: carry it over.
    if jsonb_typeof(old.raw) = 'object' and old.raw ? 'agentory_pipeline'
       and jsonb_typeof(new.raw) = 'object' and not (new.raw ? 'agentory_pipeline') then
      new.raw := new.raw || jsonb_build_object('agentory_pipeline', old.raw -> 'agentory_pipeline');
      v_new := coalesce(new.raw -> 'agentory_pipeline', '{}'::jsonb);
      if jsonb_typeof(v_new) is distinct from 'object' then v_new := '{}'::jsonb; end if;
    end if;
    v_ver := coalesce(old.pipeline_versions, '{}'::jsonb);
    -- The versions belong to this trigger: whatever a writer sent is discarded.
    if old.raw is not distinct from new.raw then
      new.pipeline_versions := v_ver;
      return new;
    end if;
    v_old := coalesce(old.raw -> 'agentory_pipeline', '{}'::jsonb);
    if jsonb_typeof(v_old) is distinct from 'object' then v_old := '{}'::jsonb; end if;
  end if;
  for k in select jsonb_object_keys(v_old) union select jsonb_object_keys(v_new) loop
    if (v_old -> k) is distinct from (v_new -> k) then
      v_ver := jsonb_set(v_ver, array[k], to_jsonb(coalesce((v_ver ->> k)::bigint, 0) + 1), true);
    end if;
  end loop;
  new.pipeline_versions := v_ver;
  return new;
end
$$;

-- A trigger function is only ever run by its triggers; nobody needs to call it.
revoke all on function public.pipeline_versions_bump() from public, anon, authenticated;

drop trigger if exists accounts_pipeline_versions on public.accounts;
create trigger accounts_pipeline_versions before insert or update on public.accounts
  for each row execute function public.pipeline_versions_bump();
drop trigger if exists lead_candidates_pipeline_versions on public.lead_candidates;
create trigger lead_candidates_pipeline_versions before insert or update on public.lead_candidates
  for each row execute function public.pipeline_versions_bump();

-- ── 2. field ownership, then the atomic per-key writer ──────────────────────────────────────────
--
-- Mirrors PIPELINE_KEY_OWNERS / PIPELINE_COLUMN_OWNERS in supabase/functions/_shared/pipelineStore.ts;
-- tests/db-contract/pipelineStoreConcurrency pins that the two are identical. Keys apply to both
-- tables (table_name '*'); columns are per table.
create table if not exists public.pipeline_field_owners (
  field_kind text not null check (field_kind in ('key', 'column')),
  table_name text not null check (table_name in ('*', 'accounts', 'lead_candidates')),
  field text not null,
  owner text not null check (owner in ('atlas_discovery', 'atlas_verification', 'commercial_assessment', 'user_decision')),
  primary key (field_kind, table_name, field, owner),
  check ((field_kind = 'key') = (table_name = '*'))
);
alter table public.pipeline_field_owners enable row level security;
revoke all on public.pipeline_field_owners from public, anon, authenticated, service_role;
grant select on public.pipeline_field_owners to service_role;   -- read-only: only a migration changes ownership
comment on table public.pipeline_field_owners is
  'Owner registry for raw.agentory_pipeline keys and the columns pipeline_patch may set; enforced by pipeline_patch(p_owner). Changed only by migrations.';

insert into public.pipeline_field_owners (field_kind, table_name, field, owner)
select 'key', '*', k, o from (values
  ('version', 'atlas_discovery'), ('icp', 'atlas_discovery'), ('canonical_record', 'atlas_discovery'), ('rank', 'atlas_discovery'),
  ('signals', 'atlas_discovery'), ('outreach_blockers', 'atlas_discovery'), ('provenance', 'atlas_discovery'),
  ('company_ids', 'atlas_discovery'), ('contact_verification', 'atlas_discovery'), ('business_model', 'atlas_discovery'),
  ('accepted_as_likely', 'atlas_discovery'), ('plan_id', 'atlas_discovery'),
  ('statuses', 'atlas_discovery'), ('statuses', 'atlas_verification'),
  ('qualification', 'atlas_discovery'), ('qualification', 'atlas_verification'),
  ('company_facts', 'atlas_discovery'), ('company_facts', 'atlas_verification'),
  ('company_verification', 'atlas_verification'), ('company_verification', 'atlas_discovery'),
  ('commercial_assessment_ref', 'commercial_assessment'),
  ('user_decision', 'user_decision')
) v(k, o)
union all
select 'column', t, c, o from (values
  ('accounts', 'domain_if_null', 'atlas_discovery'),
  ('accounts', 'location', 'atlas_verification'), ('accounts', 'industry', 'atlas_verification'),
  ('lead_candidates', 'status', 'atlas_discovery'), ('lead_candidates', 'status', 'atlas_verification'),
  ('lead_candidates', 'reason', 'atlas_verification')
) v(t, c, o)
on conflict do nothing;


create or replace function public.pipeline_patch(
  p_table text,
  p_workspace_id uuid,
  p_id uuid,
  p_owner text,                      -- the writer; must own every key in p_set and column in p_columns
  p_set jsonb,                       -- {key: value | null}; null deletes the key
  p_expected jsonb default null,     -- {key: version}; absent key = unconditional
  p_columns jsonb default null,      -- whitelisted columns (below)
  p_expected_columns jsonb default null  -- {column: value | null}: compare-and-set on columns
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_raw jsonb;
  v_ver jsonb;
  v_ap jsonb;
  v_row jsonb;
  v_cols jsonb := coalesce(p_columns, '{}'::jsonb);
  v_xcols jsonb := coalesce(p_expected_columns, '{}'::jsonb);
  v_conf jsonb := '{}'::jsonb;
  v_allowed text[];
  v_unowned text[];
  k text;
begin
  if p_table is null or p_table not in ('accounts', 'lead_candidates') then
    raise exception using errcode = '22023', message = 'pipeline_patch: table not allowed';
  end if;
  if p_workspace_id is null or p_id is null then
    raise exception using errcode = '22023', message = 'pipeline_patch: workspace and id required';
  end if;
  if p_owner is null or not exists (select 1 from public.pipeline_field_owners f where f.owner = p_owner) then
    raise exception using errcode = '42501', message = 'pipeline_patch: unknown owner';
  end if;
  if p_set is null or jsonb_typeof(p_set) <> 'object' then
    raise exception using errcode = '22023', message = 'pipeline_patch: p_set must be an object';
  end if;
  for k in select jsonb_object_keys(p_set) union select jsonb_object_keys(coalesce(p_expected, '{}'::jsonb)) loop
    if k !~ '^[a-z][a-z0-9_]{0,63}$' then
      raise exception using errcode = '22023', message = 'pipeline_patch: invalid key ' || k;
    end if;
  end loop;
  v_allowed := case p_table when 'accounts' then array['location', 'industry', 'domain_if_null']
                            else array['status', 'reason'] end;
  for k in select jsonb_object_keys(v_cols) union select jsonb_object_keys(v_xcols) loop
    if not (k = any (v_allowed) or (k = 'domain' and p_table = 'accounts' and v_xcols ? k)) then
      raise exception using errcode = '22023', message = 'pipeline_patch: column not allowed ' || k;
    end if;
  end loop;
  for k in select jsonb_object_keys(v_cols) loop
    if jsonb_typeof(v_cols -> k) not in ('string', 'null') then
      raise exception using errcode = '22023', message = 'pipeline_patch: column value must be text or null ' || k;
    end if;
  end loop;
  if v_cols ? 'status' and jsonb_typeof(v_cols -> 'status') = 'null' then
    raise exception using errcode = '22023', message = 'pipeline_patch: status cannot be null';
  end if;
  -- OWNERSHIP, at the database boundary: every key written and every column set must belong to
  -- p_owner. Expected versions/values may name any field (a writer may condition on what it read).
  select array_agg(x order by x) into v_unowned from (
    select 'key:' || sk as x from jsonb_object_keys(p_set) sk
      where not exists (select 1 from public.pipeline_field_owners f
        where f.field_kind = 'key' and f.table_name = '*' and f.field = sk and f.owner = p_owner)
    union all
    select 'column:' || ck from jsonb_object_keys(v_cols) ck
      where not exists (select 1 from public.pipeline_field_owners f
        where f.field_kind = 'column' and f.table_name = p_table and f.field = ck and f.owner = p_owner)
  ) u;
  if v_unowned is not null then
    raise exception using errcode = '42501',
      message = 'pipeline_patch: ' || p_owner || ' does not own ' || array_to_string(v_unowned, ', ');
  end if;

  -- The row lock serializes every writer of this row until this transaction ends.
  if p_table = 'accounts' then
    select to_jsonb(a) into v_row from public.accounts a
      where a.id = p_id and a.workspace_id = p_workspace_id for update;
  else
    select to_jsonb(l) into v_row from public.lead_candidates l
      where l.id = p_id and l.workspace_id = p_workspace_id for update;
  end if;
  if v_row is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  v_raw := coalesce(nullif(v_row -> 'raw', 'null'::jsonb), '{}'::jsonb);
  v_ver := coalesce(v_row -> 'pipeline_versions', '{}'::jsonb);
  -- Never coerce: a raw or agentory_pipeline that is not an object holds data nobody here
  -- understands, and overwriting it would destroy it. Refuse and leave it for a person.
  if jsonb_typeof(v_raw) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'raw_not_object');
  end if;
  v_ap := coalesce(nullif(v_raw -> 'agentory_pipeline', 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(v_ap) <> 'object' then
    return jsonb_build_object('ok', false, 'reason', 'pipeline_not_object');
  end if;

  for k in select jsonb_object_keys(coalesce(p_expected, '{}'::jsonb)) loop
    if coalesce((v_ver ->> k)::bigint, 0) <> (p_expected ->> k)::bigint then
      v_conf := v_conf || jsonb_build_object(k, jsonb_build_object(
        'version', coalesce((v_ver ->> k)::bigint, 0), 'value', v_ap -> k));
    end if;
  end loop;
  for k in select jsonb_object_keys(v_xcols) loop
    if (v_row -> (case when k = 'domain_if_null' then 'domain' else k end)) is distinct from (v_xcols -> k) then
      v_conf := v_conf || jsonb_build_object('column:' || k, jsonb_build_object(
        'value', v_row -> (case when k = 'domain_if_null' then 'domain' else k end)));
    end if;
  end loop;
  if v_conf <> '{}'::jsonb then
    return jsonb_build_object('ok', false, 'reason', 'version_conflict', 'conflicts', v_conf,
      'versions', v_ver, 'agentory_pipeline', v_ap);
  end if;

  for k in select jsonb_object_keys(p_set) loop
    if jsonb_typeof(p_set -> k) = 'null' then
      v_ap := v_ap - k;
    else
      v_ap := jsonb_set(v_ap, array[k], p_set -> k, true);
    end if;
  end loop;

  if p_table = 'accounts' then
    update public.accounts set
      raw = jsonb_set(coalesce(nullif(raw, 'null'::jsonb), '{}'::jsonb), '{agentory_pipeline}', v_ap, true),
      location = case when v_cols ? 'location' then v_cols ->> 'location' else location end,
      industry = case when v_cols ? 'industry' then v_cols ->> 'industry' else industry end,
      domain = case when v_cols ? 'domain_if_null' and domain is null then v_cols ->> 'domain_if_null' else domain end
    where id = p_id and workspace_id = p_workspace_id
    returning pipeline_versions into v_ver;
  else
    update public.lead_candidates set
      raw = jsonb_set(coalesce(nullif(raw, 'null'::jsonb), '{}'::jsonb), '{agentory_pipeline}', v_ap, true),
      status = case when v_cols ? 'status' then v_cols ->> 'status' else status end,
      reason = case when v_cols ? 'reason' then v_cols ->> 'reason' else reason end
    where id = p_id and workspace_id = p_workspace_id
    returning pipeline_versions into v_ver;
  end if;

  return jsonb_build_object('ok', true, 'versions', v_ver);
end
$$;

revoke all on function public.pipeline_patch(text, uuid, uuid, text, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.pipeline_patch(text, uuid, uuid, text, jsonb, jsonb, jsonb, jsonb) to service_role;

-- ── 3. commercial assessments (derived, versioned intelligence) ─────────────────────────────────

create table if not exists public.commercial_assessments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  context_hash text not null check (context_hash ~ '^[0-9a-f]{64}$'),
  status text not null default 'computing'
    check (status in ('computing', 'current', 'failed', 'superseded')),
  lease_owner text,
  lease_until timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 2 check (max_attempts between 1 and 5),
  current_call_id uuid references public.lead_execution_calls(id) on delete set null,
  -- The provider's answer, stored with its metered cost BEFORE validation, so a worker that dies
  -- afterwards is never re-billed: the next claimant adopts it. Cleared when the assessment completes.
  pending_response jsonb,
  result jsonb,
  -- What it was computed from: hashes and versions only (the Brain slice hash, evidence and signal
  -- fingerprints, prompt/schema versions). The Brain and the evidence stay where they are.
  input_summary jsonb not null default '{}'::jsonb,
  model text,
  prompt_version text,
  schema_version text,
  budget_line jsonb,
  failure_reason text,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  superseded_by uuid references public.commercial_assessments(id) on delete set null,
  unique (workspace_id, account_id, context_hash),
  constraint commercial_assessments_current_has_result check (status <> 'current' or result is not null),
  constraint commercial_assessments_lease_coherent check (status <> 'computing' or lease_until is not null)
);

create index if not exists commercial_assessments_account_idx
  on public.commercial_assessments (workspace_id, account_id, created_at desc);

alter table public.commercial_assessments enable row level security;
revoke all on public.commercial_assessments from anon, authenticated;
grant select on public.commercial_assessments to authenticated;
grant all on public.commercial_assessments to service_role;
drop policy if exists "commercial assessments members read" on public.commercial_assessments;
create policy "commercial assessments members read" on public.commercial_assessments
  for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));

comment on table public.commercial_assessments is
  'Derived, versioned commercial intelligence per (workspace, account, context_hash). Advisory: never decides eligibility. Spend lives in lead_execution_calls (model_call, stage commercial_assessment), not here.';

-- Spend over a period for the assessment stage, and for one budget line. A started (unanswered)
-- call counts at its reservation; an uncertain one at its upper bound; settled ones at their cost.
create or replace function public.commercial_assessment_spend(p_workspace_id uuid, p_since timestamptz, p_line_id text)
returns table (stage_usd numeric, line_usd numeric)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    coalesce(sum(coalesce(c.actual_cost_usd, c.estimated_cost_usd, 0)), 0),
    coalesce(sum(coalesce(c.actual_cost_usd, c.estimated_cost_usd, 0))
      filter (where p_line_id is not null and c.metadata ->> 'budget_line' = p_line_id), 0)
  from public.lead_execution_calls c
  where c.workspace_id = p_workspace_id
    and c.record_kind = 'model_call'
    and c.stage = 'commercial_assessment'
    and c.started_at >= p_since
$$;
revoke all on function public.commercial_assessment_spend(uuid, timestamptz, text) from public, anon, authenticated;
grant execute on function public.commercial_assessment_spend(uuid, timestamptz, text) to service_role;

-- ── 4a. claim ───────────────────────────────────────────────────────────────────────────────────
--
-- Outcomes:
--   reuse        a current assessment for this context exists. No charge.
--   in_progress  another worker holds a live lease. No charge.
--   adopt        a previous worker stored the provider's answer and died: finish from it. No charge.
--   call         a new attempt is reserved: the caller may make exactly one model call.
--   refused      attempts_exhausted | budget_line_exhausted | workspace_ceiling_exhausted |
--                account_not_in_workspace | failed (a failed context is not retried by a claim).
-- Every outcome but account_not_in_workspace carries duplicate_account_ids: other accounts of this
-- workspace with the same domain (case-insensitive). Assessments are per account, so duplicates are
-- assessed, recorded and decided separately; the list is for display and a HUMAN merge only.
-- Nothing here merges, moves or deletes an account.
-- 'reuse' of a superseded row returns its stored result without making it current again: only
-- complete() moves the account's reference, so a claim from a stale input can never repoint it.
create or replace function public.commercial_assessment_claim(
  p_workspace_id uuid,
  p_account_id uuid,
  p_context_hash text,
  p_worker text,
  p_lease_seconds integer,
  p_reserve_usd numeric,
  p_budget jsonb,             -- {line_id, line_cap_usd, workspace_ceiling_usd, period_days}
  p_call jsonb,               -- {model, role, provider_id, prompt_version, schema_version, input_summary, max_attempts?}
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_a public.commercial_assessments;
  v_prev public.lead_execution_calls;
  v_line text := nullif(p_budget ->> 'line_id', '');
  v_line_cap numeric := (p_budget ->> 'line_cap_usd')::numeric;
  v_ws_cap numeric := (p_budget ->> 'workspace_ceiling_usd')::numeric;
  v_period integer := coalesce((p_budget ->> 'period_days')::integer, 30);
  v_stage numeric; v_line_spent numeric;
  v_call_id uuid;
  v_x jsonb;                  -- extra fields on every outcome (duplicate_account_ids)
begin
  if p_worker is null or length(p_worker) = 0 then raise exception using errcode = '22023', message = 'worker required'; end if;
  if p_lease_seconds is null or p_lease_seconds not between 5 and 900 then raise exception using errcode = '22023', message = 'lease_seconds out of range'; end if;
  if p_reserve_usd is null or p_reserve_usd <= 0 or p_reserve_usd > 5 then raise exception using errcode = '22023', message = 'reserve_usd out of range'; end if;
  if v_line is null or v_line_cap is null or v_line_cap < 0 then raise exception using errcode = '22023', message = 'a budget line with a cap is required'; end if;
  if coalesce(p_call ->> 'model', '') = '' then raise exception using errcode = '22023', message = 'model required'; end if;

  if not exists (select 1 from public.accounts where id = p_account_id and workspace_id = p_workspace_id) then
    return jsonb_build_object('outcome', 'refused', 'reason', 'account_not_in_workspace');
  end if;
  select jsonb_build_object('duplicate_account_ids', coalesce(jsonb_agg(d.id order by d.created_at, d.id), '[]'::jsonb)) into v_x
    from public.accounts a join public.accounts d
      on d.workspace_id = a.workspace_id and d.id <> a.id and d.domain is not null and lower(d.domain) = lower(a.domain)
    where a.id = p_account_id and a.workspace_id = p_workspace_id and a.domain is not null;

  -- One claimant at a time per workspace: the budget sums below cannot race each other.
  perform pg_advisory_xact_lock(hashtextextended('commercial_assessment:' || p_workspace_id::text, 0));

  insert into public.commercial_assessments (workspace_id, account_id, context_hash, status, lease_owner, lease_until,
      max_attempts, model, prompt_version, schema_version, input_summary, budget_line)
    values (p_workspace_id, p_account_id, p_context_hash, 'computing', null, p_now,
      coalesce((p_call ->> 'max_attempts')::integer, 2), p_call ->> 'model', p_call ->> 'prompt_version',
      p_call ->> 'schema_version', coalesce(p_call -> 'input_summary', '{}'::jsonb),
      jsonb_build_object('line_id', v_line, 'line_cap_usd', v_line_cap))
    on conflict (workspace_id, account_id, context_hash) do nothing;
  select * into v_a from public.commercial_assessments
    where workspace_id = p_workspace_id and account_id = p_account_id and context_hash = p_context_hash for update;

  if v_a.status in ('current', 'superseded') and v_a.result is not null then
    return jsonb_build_object('outcome', 'reuse', 'assessment_id', v_a.id, 'status', v_a.status, 'result', v_a.result) || v_x;
  end if;
  if v_a.status = 'failed' then
    return jsonb_build_object('outcome', 'refused', 'reason', 'failed', 'assessment_id', v_a.id, 'failure_reason', v_a.failure_reason) || v_x;
  end if;
  -- computing
  if v_a.lease_owner is not null and v_a.lease_until > p_now then
    return jsonb_build_object('outcome', 'in_progress', 'assessment_id', v_a.id, 'lease_until', v_a.lease_until) || v_x;
  end if;

  -- The lease is free or expired. Settle what the previous holder left behind.
  if v_a.pending_response is not null then
    update public.commercial_assessments set lease_owner = p_worker,
        lease_until = p_now + make_interval(secs => p_lease_seconds)
      where id = v_a.id;
    return jsonb_build_object('outcome', 'adopt', 'assessment_id', v_a.id, 'call_id', v_a.current_call_id,
      'response', v_a.pending_response) || v_x;
  end if;
  if v_a.current_call_id is not null then
    select * into v_prev from public.lead_execution_calls where id = v_a.current_call_id for update;
    if found and v_prev.status = 'started' then
      -- Sent, never answered as far as we know: UNCERTAIN. Charged at its reserved upper bound.
      update public.lead_execution_calls set status = 'timed_out', failure_code = 'worker_lost_uncertain',
          failure_message = 'worker lease expired before the model answer was stored; charged at the reserved upper bound',
          finished_at = p_now, cost_source = 'estimated',
          metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('cost_basis', 'reserved_upper_bound')
        where id = v_prev.id;
    end if;
  end if;
  if v_a.attempts >= v_a.max_attempts then
    update public.commercial_assessments set status = 'failed', failure_reason = 'attempts_exhausted',
        lease_owner = null, lease_until = null, completed_at = p_now
      where id = v_a.id;
    return jsonb_build_object('outcome', 'refused', 'reason', 'attempts_exhausted', 'assessment_id', v_a.id) || v_x;
  end if;

  select s.stage_usd, s.line_usd into v_stage, v_line_spent
    from public.commercial_assessment_spend(p_workspace_id, p_now - make_interval(days => v_period), v_line) s;
  if v_line_spent + p_reserve_usd > v_line_cap then
    update public.commercial_assessments set lease_owner = null where id = v_a.id;
    return jsonb_build_object('outcome', 'refused', 'reason', 'budget_line_exhausted', 'assessment_id', v_a.id,
      'line_spent_usd', v_line_spent, 'line_cap_usd', v_line_cap) || v_x;
  end if;
  if v_ws_cap is not null and v_stage + p_reserve_usd > v_ws_cap then
    update public.commercial_assessments set lease_owner = null where id = v_a.id;
    return jsonb_build_object('outcome', 'refused', 'reason', 'workspace_ceiling_exhausted', 'assessment_id', v_a.id,
      'stage_spent_usd', v_stage, 'workspace_ceiling_usd', v_ws_cap) || v_x;
  end if;

  -- Reserve: the ledger row IS the reservation (estimated at the upper bound until answered).
  insert into public.lead_execution_calls (workspace_id, stage, reason, provider_id, logical_call_key, attempt_number,
      status, estimated_cost_usd, cost_source, record_kind, started_at, metadata)
    values (p_workspace_id, 'commercial_assessment', 'commercial_assessment',
      coalesce(p_call ->> 'provider_id', 'openai'), 'commercial_assessment:' || v_a.id::text, v_a.attempts + 1,
      'started', p_reserve_usd, 'estimated', 'model_call', p_now,
      jsonb_build_object('model', p_call ->> 'model', 'role', coalesce(p_call ->> 'role', 'commercial_assessment'),
        'budget_line', v_line, 'cost_basis', 'reserved_upper_bound', 'assessment_id', v_a.id,
        'account_id', p_account_id, 'worker', p_worker))
    returning id into v_call_id;
  update public.commercial_assessments set attempts = attempts + 1, current_call_id = v_call_id,
      lease_owner = p_worker, lease_until = p_now + make_interval(secs => p_lease_seconds)
    where id = v_a.id;
  return jsonb_build_object('outcome', 'call', 'assessment_id', v_a.id, 'call_id', v_call_id,
    'attempt', v_a.attempts + 1, 'attempt_key', 'commercial_assessment:' || v_a.id::text || ':' || (v_a.attempts + 1)) || v_x;
end
$$;

-- ── 4b. record the provider's answer (with its metered cost) before anything else ──────────────
create or replace function public.commercial_assessment_record_response(
  p_workspace_id uuid,
  p_call_id uuid,
  p_worker text,
  p_response jsonb,
  p_cost_usd numeric,
  p_usage jsonb,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_c public.lead_execution_calls;
  v_a public.commercial_assessments;
begin
  if p_response is null then raise exception using errcode = '22023', message = 'response required'; end if;
  if p_cost_usd is null or p_cost_usd < 0 then raise exception using errcode = '22023', message = 'metered cost required'; end if;
  select * into v_c from public.lead_execution_calls where id = p_call_id and workspace_id = p_workspace_id
    and stage = 'commercial_assessment' and record_kind = 'model_call' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'call_not_found'); end if;
  if v_c.metadata ->> 'worker' is distinct from p_worker then
    return jsonb_build_object('ok', false, 'reason', 'not_your_call');
  end if;
  if v_c.status = 'succeeded' then
    return jsonb_build_object('ok', false, 'reason', 'already_recorded');
  end if;
  -- The provider reported this usage whatever happened meanwhile: the record becomes the metered cost.
  update public.lead_execution_calls set status = 'succeeded', finished_at = p_now,
      duration_ms = greatest(0, (extract(epoch from (p_now - started_at)) * 1000)::integer),
      estimated_cost_usd = p_cost_usd, cost_source = 'estimated',
      failure_code = case when v_c.status = 'timed_out' then 'answered_after_lease_expiry' else null end,
      metadata = coalesce(metadata, '{}'::jsonb) || coalesce(p_usage, '{}'::jsonb)
        || jsonb_build_object('cost_basis', case when v_c.status = 'timed_out' then 'metered_late' else 'metered' end)
    where id = v_c.id;
  select * into v_a from public.commercial_assessments where id = (v_c.metadata ->> 'assessment_id')::uuid
    and workspace_id = p_workspace_id for update;
  if v_a.status = 'computing' and v_a.current_call_id = v_c.id and v_a.lease_owner = p_worker then
    update public.commercial_assessments set pending_response = p_response where id = v_a.id;
    return jsonb_build_object('ok', true, 'accepted', true);
  end if;
  -- A late answer from a worker that lost its lease: spend corrected, result not used.
  return jsonb_build_object('ok', true, 'accepted', false, 'reason', 'lease_lost');
end
$$;

-- ── 4c. a call that failed without an answer ────────────────────────────────────────────────────
-- p_charged: false only when the provider certainly did not process it (refused before sending,
-- 4xx validation); true for timeouts and transport errors: the provider may have processed and
-- billed it, so it is recorded at the reservation (the upper bound).
create or replace function public.commercial_assessment_fail_call(
  p_workspace_id uuid,
  p_call_id uuid,
  p_worker text,
  p_failure_code text,
  p_charged boolean,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_c public.lead_execution_calls;
begin
  select * into v_c from public.lead_execution_calls where id = p_call_id and workspace_id = p_workspace_id
    and stage = 'commercial_assessment' and record_kind = 'model_call' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'call_not_found'); end if;
  if v_c.metadata ->> 'worker' is distinct from p_worker then return jsonb_build_object('ok', false, 'reason', 'not_your_call'); end if;
  if v_c.status <> 'started' then return jsonb_build_object('ok', false, 'reason', 'not_open'); end if;
  update public.lead_execution_calls set status = case when p_charged then 'timed_out' else 'failed' end,
      failure_code = left(coalesce(p_failure_code, 'unknown'), 80), finished_at = p_now,
      estimated_cost_usd = case when p_charged then estimated_cost_usd else 0 end,
      metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object('cost_basis',
        case when p_charged then 'reserved_upper_bound' else 'not_charged' end)
    where id = v_c.id;
  -- Release the lease; the attempt still counts against max_attempts. The last allowed attempt
  -- closes the context as failed at once (nothing is left 'computing' with no one on it).
  update public.commercial_assessments set
      status = case when attempts >= max_attempts then 'failed' else status end,
      failure_reason = case when attempts >= max_attempts then 'attempts_exhausted' else failure_reason end,
      completed_at = case when attempts >= max_attempts then p_now else completed_at end,
      lease_owner = null,
      lease_until = case when attempts >= max_attempts then null else p_now end
    where id = (v_c.metadata ->> 'assessment_id')::uuid and workspace_id = p_workspace_id
      and current_call_id = v_c.id and lease_owner = p_worker;
  return jsonb_build_object('ok', true);
end
$$;

-- ── 4d. complete: current (validated result) or failed; supersede; point the account at it ──────
create or replace function public.commercial_assessment_complete(
  p_workspace_id uuid,
  p_assessment_id uuid,
  p_worker text,
  p_outcome text,            -- 'current' | 'failed'
  p_result jsonb,
  p_failure_reason text,
  p_expires_at timestamptz,
  p_now timestamptz default now()
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_a public.commercial_assessments;
  v_newer uuid;
  v_ref jsonb;
  v_raw jsonb;
begin
  if p_outcome not in ('current', 'failed') then raise exception using errcode = '22023', message = 'outcome must be current or failed'; end if;
  if p_outcome = 'current' and p_result is null then raise exception using errcode = '22023', message = 'result required'; end if;
  select * into v_a from public.commercial_assessments where id = p_assessment_id and workspace_id = p_workspace_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- Fencing: only the lease holder completes. A worker whose lease was taken over (another claim
  -- re-leased the row) gets lease_lost and writes nothing, whatever it computed.
  if v_a.status <> 'computing' or v_a.lease_owner is distinct from p_worker then
    return jsonb_build_object('ok', false, 'reason', 'lease_lost');
  end if;
  if p_outcome = 'failed' then
    update public.commercial_assessments set status = 'failed', failure_reason = left(coalesce(p_failure_reason, 'failed'), 200),
        pending_response = null, lease_owner = null, lease_until = null, completed_at = p_now
      where id = v_a.id;
    return jsonb_build_object('ok', true, 'status', 'failed');
  end if;

  -- Serialize with other completions for this account (lock the account row).
  select raw into v_raw from public.accounts where id = v_a.account_id and workspace_id = v_a.workspace_id for update;
  -- A NEWER context already current: this one is history the moment it lands. "Newer" is the
  -- context first seen later (created_at), so a slow or stale worker finishing an older context
  -- can never displace a newer current assessment, nor repoint the account at itself.
  select id into v_newer from public.commercial_assessments
    where workspace_id = v_a.workspace_id and account_id = v_a.account_id and status = 'current'
      and id <> v_a.id and created_at > v_a.created_at
    order by created_at desc limit 1;
  update public.commercial_assessments set status = case when v_newer is null then 'current' else 'superseded' end,
      superseded_by = v_newer, result = p_result, pending_response = null, expires_at = p_expires_at,
      lease_owner = null, lease_until = null, completed_at = p_now, failure_reason = null
    where id = v_a.id;
  if v_newer is not null then
    return jsonb_build_object('ok', true, 'status', 'superseded', 'superseded_by', v_newer);
  end if;
  update public.commercial_assessments set status = 'superseded', superseded_by = v_a.id
    where workspace_id = v_a.workspace_id and account_id = v_a.account_id and status = 'current' and id <> v_a.id;
  -- The account points at its latest assessment; only this key changes (the trigger bumps its version).
  -- A raw / agentory_pipeline that is not an object is never coerced (that would destroy it): the
  -- assessment is still current, the reference is not written, and the caller is told.
  v_raw := coalesce(nullif(v_raw, 'null'::jsonb), '{}'::jsonb);
  if jsonb_typeof(v_raw) <> 'object' then
    return jsonb_build_object('ok', true, 'status', 'current', 'ref_written', false, 'ref_skipped', 'raw_not_object');
  end if;
  if jsonb_typeof(coalesce(nullif(v_raw -> 'agentory_pipeline', 'null'::jsonb), '{}'::jsonb)) <> 'object' then
    return jsonb_build_object('ok', true, 'status', 'current', 'ref_written', false, 'ref_skipped', 'pipeline_not_object');
  end if;
  v_ref := jsonb_build_object('id', v_a.id, 'context_hash', v_a.context_hash, 'completed_at', p_now, 'expires_at', p_expires_at);
  update public.accounts set raw = jsonb_set(
      jsonb_set(v_raw, '{agentory_pipeline}', coalesce(nullif(v_raw -> 'agentory_pipeline', 'null'::jsonb), '{}'::jsonb), true),
      '{agentory_pipeline,commercial_assessment_ref}', v_ref, true)
    where id = v_a.account_id and workspace_id = v_a.workspace_id;
  return jsonb_build_object('ok', true, 'status', 'current', 'ref_written', true);
end
$$;

revoke all on function public.commercial_assessment_claim(uuid, uuid, text, text, integer, numeric, jsonb, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.commercial_assessment_record_response(uuid, uuid, text, jsonb, numeric, jsonb, timestamptz) from public, anon, authenticated;
revoke all on function public.commercial_assessment_fail_call(uuid, uuid, text, text, boolean, timestamptz) from public, anon, authenticated;
revoke all on function public.commercial_assessment_complete(uuid, uuid, text, text, jsonb, text, timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.commercial_assessment_claim(uuid, uuid, text, text, integer, numeric, jsonb, jsonb, timestamptz) to service_role;
grant execute on function public.commercial_assessment_record_response(uuid, uuid, text, jsonb, numeric, jsonb, timestamptz) to service_role;
grant execute on function public.commercial_assessment_fail_call(uuid, uuid, text, text, boolean, timestamptz) to service_role;
grant execute on function public.commercial_assessment_complete(uuid, uuid, text, text, jsonb, text, timestamptz, timestamptz) to service_role;
