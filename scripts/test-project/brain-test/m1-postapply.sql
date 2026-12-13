-- READ-ONLY verification AFTER migration M-1 was applied to Brain TEST. Nothing is written
-- (read-only transaction, rolled back). Every row must say OK; any STOP → run the rollback
-- (supabase/migrations-held/rollback/20261213120000_pipeline_store_commercial_assessments.down.sql).
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-postapply.sql'
\set ON_ERROR_STOP on
begin transaction read only;
select check_name, case when ok then 'OK' else 'STOP' end result, detail from (
  select 'pipeline_versions on accounts and lead_candidates (jsonb, not null)' check_name,
         (select count(*) from information_schema.columns where table_schema = 'public' and column_name = 'pipeline_versions'
            and table_name in ('accounts', 'lead_candidates') and data_type = 'jsonb' and is_nullable = 'NO') = 2 ok, null detail
  union all select 'both version triggers present and enabled',
         (select count(*) from pg_trigger where tgname in ('accounts_pipeline_versions', 'lead_candidates_pipeline_versions') and tgenabled = 'O') = 2, null
  union all select 'rows with a pipeline version (0 right after the apply: no row was rewritten; grows once writers run)', true,
         (select count(*)::text from public.accounts where pipeline_versions <> '{}'::jsonb) || ' accounts, ' ||
         (select count(*)::text from public.lead_candidates where pipeline_versions <> '{}'::jsonb) || ' leads'
  union all select 'field-owner registry seeded (22 key rows, 6 column rows)',
         (select count(*) filter (where field_kind = 'key') = 22 and count(*) filter (where field_kind = 'column') = 6 from public.pipeline_field_owners),
         (select count(*)::text from public.pipeline_field_owners)
  union all select 'registry: RLS on; service_role may read, not write; browsers nothing',
         (select relrowsecurity from pg_class where oid = 'public.pipeline_field_owners'::regclass)
         and has_table_privilege('service_role', 'public.pipeline_field_owners', 'select')
         and not has_table_privilege('service_role', 'public.pipeline_field_owners', 'insert')
         and not has_table_privilege('service_role', 'public.pipeline_field_owners', 'update')
         and not has_table_privilege('service_role', 'public.pipeline_field_owners', 'delete')
         and not has_table_privilege('authenticated', 'public.pipeline_field_owners', 'select')
         and not has_table_privilege('anon', 'public.pipeline_field_owners', 'select'), null
  union all select 'commercial_assessments: RLS on, members select only, browsers cannot write',
         (select relrowsecurity from pg_class where oid = 'public.commercial_assessments'::regclass)
         and has_table_privilege('authenticated', 'public.commercial_assessments', 'select')
         and not has_table_privilege('authenticated', 'public.commercial_assessments', 'insert')
         and not has_table_privilege('authenticated', 'public.commercial_assessments', 'update')
         and not has_table_privilege('authenticated', 'public.commercial_assessments', 'delete')
         and not has_table_privilege('anon', 'public.commercial_assessments', 'select'), null
  union all select 'commercial_assessments rows (none expected: no assessment writer is deployed)', true, (select count(*)::text from public.commercial_assessments)
  union all select 'RPCs callable by service_role only',
         (select bool_and(has_function_privilege('service_role', f, 'execute') and not has_function_privilege('authenticated', f, 'execute')
                          and not has_function_privilege('anon', f, 'execute'))
            from unnest(array[
              'public.pipeline_patch(text,uuid,uuid,text,jsonb,jsonb,jsonb,jsonb)',
              'public.commercial_assessment_spend(uuid,timestamptz,text)',
              'public.commercial_assessment_claim(uuid,uuid,text,text,integer,numeric,jsonb,jsonb,timestamptz)',
              'public.commercial_assessment_record_response(uuid,uuid,text,jsonb,numeric,jsonb,timestamptz)',
              'public.commercial_assessment_fail_call(uuid,uuid,text,text,boolean,timestamptz)',
              'public.commercial_assessment_complete(uuid,uuid,text,text,jsonb,text,timestamptz,timestamptz)']::regprocedure[]) f), null
  union all select 'trigger function not executable by browsers',
         not has_function_privilege('authenticated', 'public.pipeline_versions_bump()', 'execute')
         and not has_function_privilege('anon', 'public.pipeline_versions_bump()', 'execute'), null
  union all select 'every M-1 function pins search_path',
         (select bool_and(coalesce(array_to_string(proconfig, ',') like '%search_path=%', false)) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and (p.proname in ('pipeline_patch', 'pipeline_versions_bump') or p.proname like 'commercial_assessment%')), null
  union all select 'commercial_assessment model calls in the ledger (none expected)', true,
         (select count(*)::text from public.lead_execution_calls where stage = 'commercial_assessment')
  union all select 'the legacy-rebuild guard is in the trigger (agentory_pipeline kept when a writer drops it)',
         (select prosrc like '%carry it over%' from pg_proc where oid = 'public.pipeline_versions_bump()'::regprocedure), null
) c;
rollback;
