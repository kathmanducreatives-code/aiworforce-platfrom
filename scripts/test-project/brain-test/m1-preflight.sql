-- READ-ONLY preflight for migration M-1 (20261213120000_pipeline_store_commercial_assessments) on
-- Brain TEST. Nothing is written: read-only transaction, rolled back. Every row in section 1 must say
-- OK before M-1 is proposed for application; sections 2–3 are facts the owner needs for the decision.
-- Single quotes matter: $TEST_DB_URL exists only inside the wrapper, so the inner shell must expand it.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-preflight.sql'
\set ON_ERROR_STOP on
begin transaction read only;

\echo '== 1. prerequisites (every row must be OK) =='
select check_name, case when ok then 'OK' else 'STOP' end result, detail from (
  select 'server version >= 11 (metadata-only ADD COLUMN with default; hashtextextended)' check_name,
         current_setting('server_version_num')::int >= 110000 ok, current_setting('server_version') detail
  union all select 'accounts.raw is jsonb not null',
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'accounts' and column_name = 'raw' and data_type = 'jsonb' and is_nullable = 'NO'), null
  union all select 'lead_candidates.raw is jsonb not null',
         exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lead_candidates' and column_name = 'raw' and data_type = 'jsonb' and is_nullable = 'NO'), null
  union all select 'accounts.workspace_id / lead_candidates.status / reason / location / industry / domain exist',
         (select count(*) from information_schema.columns where table_schema = 'public' and (
            (table_name = 'accounts' and column_name in ('workspace_id', 'location', 'industry', 'domain')) or
            (table_name = 'lead_candidates' and column_name in ('workspace_id', 'status', 'reason')))) = 7, null
  union all select 'M-1 not applied yet: no pipeline_versions column',
         not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name = 'pipeline_versions' and table_name in ('accounts', 'lead_candidates')), null
  union all select 'M-1 not applied yet: no commercial_assessments table', to_regclass('public.commercial_assessments') is null, null
  union all select 'M-1 not applied yet: no pipeline_field_owners table', to_regclass('public.pipeline_field_owners') is null, null
  union all select 'M-1 not applied yet: no pipeline_patch / commercial_assessment_* functions',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                     and (p.proname = 'pipeline_patch' or p.proname like 'commercial_assessment%' or p.proname = 'pipeline_versions_bump')), null
  union all select 'no existing trigger with the M-1 trigger names',
         not exists (select 1 from pg_trigger where tgname in ('accounts_pipeline_versions', 'lead_candidates_pipeline_versions')), null
  union all select 'lead_execution_calls accepts record_kind model_call',
         exists (select 1 from pg_constraint where conname = 'lead_execution_calls_record_kind_check' and pg_get_constraintdef(oid) like '%model_call%'),
         (select pg_get_constraintdef(oid) from pg_constraint where conname = 'lead_execution_calls_record_kind_check')
  union all select 'lead_execution_calls status values include started/succeeded/failed/timed_out',
         exists (select 1 from pg_constraint where conname = 'lead_execution_calls_status_check' and pg_get_constraintdef(oid) like '%timed_out%' and pg_get_constraintdef(oid) like '%succeeded%'),
         (select pg_get_constraintdef(oid) from pg_constraint where conname = 'lead_execution_calls_status_check')
  union all select 'lead_execution_calls has metadata, stage, logical_call_key, attempt_number',
         (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'lead_execution_calls'
            and column_name in ('metadata', 'stage', 'logical_call_key', 'attempt_number', 'estimated_cost_usd', 'record_kind')) = 6, null
  union all select 'lead_model_calls view exists (the global model meter)', to_regclass('public.lead_model_calls') is not null, null
  union all select 'has_workspace_access(uuid, uuid) exists (RLS of commercial_assessments)', to_regprocedure('public.has_workspace_access(uuid,uuid)') is not null, null
  union all select 'workspaces table exists (FK)', to_regclass('public.workspaces') is not null, null
  union all select 'roles anon / authenticated / service_role exist',
         (select count(*) from pg_roles where rolname in ('anon', 'authenticated', 'service_role')) = 3, null
) c;

\echo '== 2. facts for the decision =='
select 'accounts rows' fact, count(*)::text value from public.accounts
union all select 'accounts with raw.agentory_pipeline', count(*)::text from public.accounts where raw ? 'agentory_pipeline'
union all select 'accounts whose raw is not a JSON object (pipeline_patch refuses them: raw_not_object; never coerced)', count(*)::text from public.accounts where jsonb_typeof(raw) <> 'object'
union all select 'lead_candidates whose raw is not a JSON object (refused: raw_not_object)', count(*)::text from public.lead_candidates where jsonb_typeof(raw) <> 'object'
union all select 'accounts whose agentory_pipeline is not an object (refused: pipeline_not_object; never coerced)', count(*)::text from public.accounts where jsonb_typeof(raw) = 'object' and raw ? 'agentory_pipeline' and jsonb_typeof(raw->'agentory_pipeline') not in ('object', 'null')
union all select 'lead_candidates whose agentory_pipeline is not an object (refused: pipeline_not_object)', count(*)::text from public.lead_candidates where jsonb_typeof(raw) = 'object' and raw ? 'agentory_pipeline' and jsonb_typeof(raw->'agentory_pipeline') not in ('object', 'null')
union all select 'lead_candidates rows', count(*)::text from public.lead_candidates
union all select 'lead_candidates with raw.agentory_pipeline', count(*)::text from public.lead_candidates where raw ? 'agentory_pipeline'
union all select 'distinct agentory_pipeline keys on accounts', (select string_agg(k, ', ' order by k) from (select distinct jsonb_object_keys(raw->'agentory_pipeline') k from public.accounts where jsonb_typeof(raw->'agentory_pipeline') = 'object') x)
union all select 'distinct agentory_pipeline keys on lead_candidates', (select string_agg(k, ', ' order by k) from (select distinct jsonb_object_keys(raw->'agentory_pipeline') k from public.lead_candidates where jsonb_typeof(raw->'agentory_pipeline') = 'object') x)
union all select 'workspaces with two+ accounts on one canonical domain (CC5: no domain uniqueness yet)',
       (select count(*)::text from (select workspace_id, lower(domain) from public.accounts where domain is not null group by 1, 2 having count(*) > 1) d)
union all select 'accounts that share a domain with another account (each is assessed separately; listed in duplicate_account_ids; never merged automatically)',
       (select count(*)::text from public.accounts a where a.domain is not null and exists (select 1 from public.accounts b
          where b.workspace_id = a.workspace_id and b.id <> a.id and lower(b.domain) = lower(a.domain)))
union all select 'agentory_pipeline keys in use that NO owner is registered for (pipeline_patch refuses to write them; legacy writers are unaffected)',
       coalesce((select string_agg(k, ', ' order by k) from (
          select distinct jsonb_object_keys(raw->'agentory_pipeline') k from public.accounts where jsonb_typeof(raw->'agentory_pipeline') = 'object'
          union select distinct jsonb_object_keys(raw->'agentory_pipeline') from public.lead_candidates where jsonb_typeof(raw->'agentory_pipeline') = 'object') x
        where k not in ('version', 'icp', 'canonical_record', 'rank', 'signals', 'outreach_blockers', 'provenance', 'company_ids', 'contact_verification',
          'business_model', 'accepted_as_likely', 'plan_id', 'statuses', 'qualification', 'company_facts', 'company_verification',
          'commercial_assessment_ref', 'user_decision')), '(none)')
union all select 'held transactional persist RPC present (it replaces agentory_pipeline wholesale; unused when atomic writes are on)',
       (to_regprocedure('public.lead_pipeline_persist_lead(uuid,jsonb,jsonb,jsonb,uuid)') is not null)::text
union all select 'existing triggers on accounts', (select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgrelid = 'public.accounts'::regclass and not tgisinternal)
union all select 'existing triggers on lead_candidates', (select string_agg(tgname, ', ' order by tgname) from pg_trigger where tgrelid = 'public.lead_candidates'::regclass and not tgisinternal)
union all select 'lead_model_calls security_invoker', coalesce((select array_to_string(reloptions, ',') from pg_class where oid = 'public.lead_model_calls'::regclass), 'default (definer)')
union all select 'commercial_assessment model rows already in the ledger', (select count(*)::text from public.lead_execution_calls where stage = 'commercial_assessment');

\echo '== 3. applied migrations recorded (Brain TEST migrations are not CLI-tracked; informational) =='
select to_regclass('supabase_migrations.schema_migrations') is not null tracked,
       (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public') public_functions;

rollback;
