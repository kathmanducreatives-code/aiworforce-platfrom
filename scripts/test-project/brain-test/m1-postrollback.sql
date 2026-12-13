-- READ-ONLY verification AFTER the M-1 rollback on Brain TEST. Every row must say OK.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/m1-postrollback.sql'
\set ON_ERROR_STOP on
begin transaction read only;
select check_name, case when ok then 'OK' else 'STOP' end result, detail from (
  select 'no pipeline_versions column' check_name,
         not exists (select 1 from information_schema.columns where table_schema = 'public' and column_name = 'pipeline_versions') ok, null detail
  union all select 'no M-1 triggers', not exists (select 1 from pg_trigger where tgname in ('accounts_pipeline_versions', 'lead_candidates_pipeline_versions')), null
  union all select 'no M-1 tables', to_regclass('public.commercial_assessments') is null and to_regclass('public.pipeline_field_owners') is null, null
  union all select 'no M-1 functions',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
                     and (p.proname in ('pipeline_patch', 'pipeline_versions_bump') or p.proname like 'commercial_assessment%')), null
  union all select 'spend records kept (informational: count of commercial_assessment ledger rows)', true,
         (select count(*)::text from public.lead_execution_calls where stage = 'commercial_assessment')
  union all select 'accounts still carrying commercial_assessment_ref (informational; old code ignores it)', true,
         (select count(*)::text from public.accounts where raw -> 'agentory_pipeline' ? 'commercial_assessment_ref')
) c;
rollback;
