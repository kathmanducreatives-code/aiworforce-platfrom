-- ATLAS provider readiness — READ-ONLY schema checks for Brain TEST (jekgwafobrzamoupehnn).
-- Confirms what lead-pipeline (b6924dd) needs: workspace_provider_connections, the Vault-backed
-- connection RPCs, provider_usage_ledger (with run receipts), and lead_pipeline_checkpoints —
-- as defined in supabase/migrations-held/20261027120000_provider_connections.sql and
-- 20261031120000_lead_pipeline_checkpoints.sql.
--
-- SAFE: catalog reads and row COUNTS only, inside a READ ONLY transaction that is rolled back.
-- It never reads vault.decrypted_secrets, a key fingerprint, or any secret value, and writes nothing.
-- Run in the Brain TEST SQL editor (or psql) — never against production (ohsdatpvfdjdemstoiuj).
-- Every check returns one row: check | ok | detail. Expected: ok = true on every row except the
-- informational ones marked (info).

begin transaction read only;

with
cols(tbl, col) as (values
  ('workspace_provider_connections','id'),('workspace_provider_connections','workspace_id'),('workspace_provider_connections','provider'),
  ('workspace_provider_connections','status'),('workspace_provider_connections','vault_secret_id'),('workspace_provider_connections','key_fingerprint'),
  ('workspace_provider_connections','usage'),('workspace_provider_connections','last_verified_at'),('workspace_provider_connections','last_error'),
  ('workspace_provider_connections','connected_by'),('workspace_provider_connections','created_at'),('workspace_provider_connections','updated_at'),
  ('provider_usage_ledger','id'),('provider_usage_ledger','workspace_id'),('provider_usage_ledger','mission_id'),('provider_usage_ledger','provider'),
  ('provider_usage_ledger','idempotency_key'),('provider_usage_ledger','credits_reserved'),('provider_usage_ledger','credits_actual'),
  ('provider_usage_ledger','state'),('provider_usage_ledger','result'),('provider_usage_ledger','created_at'),('provider_usage_ledger','updated_at'),
  ('lead_pipeline_checkpoints','workspace_id'),('lead_pipeline_checkpoints','walk_id'),('lead_pipeline_checkpoints','icp_id'),
  ('lead_pipeline_checkpoints','version'),('lead_pipeline_checkpoints','seen_person_ids'),('lead_pipeline_checkpoints','seen_company_keys'),
  ('lead_pipeline_checkpoints','pages_bought'),('lead_pipeline_checkpoints','records_bought'),('lead_pipeline_checkpoints','exhausted'),
  ('lead_pipeline_checkpoints','updated_at')),
fns(sig) as (values
  ('public.provider_connection_store(uuid,text,text,text,jsonb,uuid)'),
  ('public.provider_connection_secret(uuid,text)'),
  ('public.provider_connection_mark(uuid,text,text,jsonb,text)'),
  ('public.provider_connection_remove(uuid,text)'),
  ('public.provider_usage_reserve(uuid,text,text,text,integer,integer,integer)'),
  ('public.provider_usage_finish(uuid,text,text,integer,jsonb)')),
checks(n, chk, ok, detail) as (
  -- 1 · tables
  select 1, 'tables exist', count(*) = 3, string_agg(table_name, ', ')
  from information_schema.tables where table_schema = 'public'
    and table_name in ('workspace_provider_connections','provider_usage_ledger','lead_pipeline_checkpoints')
  union all
  -- 2 · every column the code reads or writes
  select 2, 'columns present', count(*) filter (where c.column_name is null) = 0,
    coalesce(string_agg(x.tbl || '.' || x.col, ', ') filter (where c.column_name is null), 'all present')
  from cols x left join information_schema.columns c on c.table_schema = 'public' and c.table_name = x.tbl and c.column_name = x.col
  union all
  -- 3 · 'apify' is an allowed provider on both tables
  select 3, 'apify allowed by provider checks',
    count(*) filter (where pg_get_constraintdef(oid) like '%apify%') = 2, string_agg(conrelid::regclass::text || ': ' || pg_get_constraintdef(oid), ' | ')
  from pg_constraint where contype = 'c' and conrelid in (to_regclass('public.workspace_provider_connections'), to_regclass('public.provider_usage_ledger'))
    and pg_get_constraintdef(oid) like '%provider%'
  union all
  -- 4 · one key per (workspace, provider); one reservation per (workspace, idempotency key)
  select 4, 'unique keys', count(*) = 2, string_agg(conrelid::regclass::text || ' ' || pg_get_constraintdef(oid), ' | ')
  from pg_constraint where contype = 'u' and (
    (conrelid = to_regclass('public.workspace_provider_connections') and pg_get_constraintdef(oid) = 'UNIQUE (workspace_id, provider)') or
    (conrelid = to_regclass('public.provider_usage_ledger') and pg_get_constraintdef(oid) = 'UNIQUE (workspace_id, idempotency_key)'))
  union all
  select 5, 'checkpoints primary key (workspace_id, walk_id)', count(*) = 1, max(pg_get_constraintdef(oid))
  from pg_constraint where contype = 'p' and conrelid = to_regclass('public.lead_pipeline_checkpoints')
    and pg_get_constraintdef(oid) = 'PRIMARY KEY (workspace_id, walk_id)'
  union all
  select 6, 'ledger state values', coalesce(bool_and(pg_get_constraintdef(oid) like '%reserved%settled%uncertain%released%'), false), max(pg_get_constraintdef(oid))
  from pg_constraint where contype = 'c' and conrelid = to_regclass('public.provider_usage_ledger') and pg_get_constraintdef(oid) like '%state%'
  union all
  -- 7 · RLS on, and member-read policies present
  select 7, 'RLS enabled on all three', count(*) filter (where relrowsecurity) = 3, string_agg(relname || '=' || relrowsecurity, ', ')
  from pg_class where oid in (to_regclass('public.workspace_provider_connections'), to_regclass('public.provider_usage_ledger'), to_regclass('public.lead_pipeline_checkpoints'))
  union all
  select 8, 'member-read policies', count(*) = 3, string_agg(tablename || ':' || policyname, ', ')
  from pg_policies where schemaname = 'public' and policyname in
    ('workspace_provider_connections_member_read','provider_usage_ledger_member_read','lead_pipeline_checkpoints_member_read')
  union all
  -- 9 · clients can never read the Vault pointer
  select 9, 'authenticated cannot read vault_secret_id',
    to_regclass('public.workspace_provider_connections') is not null
    and not has_column_privilege('authenticated', 'public.workspace_provider_connections', 'vault_secret_id', 'SELECT'), 'column privilege'
  union all
  -- 10 · the six RPCs, exact signatures
  select 10, 'RPCs exist (exact signatures)', count(p.oid) = 6, coalesce(string_agg(f.sig, ', ') filter (where p.oid is null), 'all six present')
  from fns f left join pg_proc p on p.oid = to_regprocedure(f.sig)
  union all
  -- 11 · security definer with an empty search_path (no hijack)
  select 11, 'RPCs: security definer, search_path=''''', count(*) filter (where p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=""%') = 6,
    string_agg(p.proname || ' secdef=' || p.prosecdef || ' cfg=' || coalesce(array_to_string(p.proconfig, ','), '-'), ' | ')
  from fns f join pg_proc p on p.oid = to_regprocedure(f.sig)
  union all
  -- 12 · only the service role may execute them
  select 12, 'RPCs: service_role only', count(*) = 6 and bool_and(has_function_privilege('service_role', to_regprocedure(f.sig), 'EXECUTE')
      and not has_function_privilege('anon', to_regprocedure(f.sig), 'EXECUTE')
      and not has_function_privilege('authenticated', to_regprocedure(f.sig), 'EXECUTE')), 'execute grants'
  from fns f where to_regprocedure(f.sig) is not null
  union all
  -- 13 · Vault is installed (keys are stored with vault.create_secret / read via vault.decrypted_secrets)
  select 13, 'supabase_vault installed', count(*) = 1, max(extname || ' ' || extversion) from pg_extension where extname = 'supabase_vault'
  union all
  select 14, 'vault.create_secret / update_secret exist', count(*) = 2, string_agg(proname, ', ')
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'vault' and p.proname in ('create_secret','update_secret')
  union all
  -- 15 · lead rows discovery/verification read and write, and LISA's canonical signals (Test B)
  select 15, 'lead + signal tables present', count(*) = 5, string_agg(table_name, ', ')
  from information_schema.tables where table_schema = 'public' and table_name in ('lead_candidates','accounts','contacts','task_plans','signal_events')
  union all
  -- (info) · the evidence cache is NOT required (flag stays off); report whether it exists
  select 16, '(info) discovery_evidence_cache exists', true, coalesce(to_regclass('public.discovery_evidence_cache')::text, 'absent (expected; not needed for A–C)')
)
select n, chk as "check", ok, detail from checks order by n;

-- The two queries below need the tables: run them only when checks 1–12 are all true.
-- (info) · current connections and ledger state — counts only, no secrets, no fingerprints.
select 'connections' as what, workspace_id::text, provider, status, count(*) as n
from public.workspace_provider_connections group by 2, 3, 4
union all
select 'ledger', workspace_id::text, provider, state, count(*)
from public.provider_usage_ledger group by 2, 3, 4
order by 1, 2, 3, 4;

-- (info) · in-flight or uncertain Apify reservations (a run still going is adopted, never re-bought;
-- an 'uncertain' row is never re-bought either). Expect 0 rows before the first purchase.
select workspace_id, mission_id, left(idempotency_key, 80) as key_prefix, state, credits_reserved, created_at
from public.provider_usage_ledger
where provider = 'apify' and state in ('reserved','uncertain')
order by created_at desc limit 20;

rollback;
