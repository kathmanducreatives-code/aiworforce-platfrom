-- READ ONLY. Brain TEST (jekgwafobrzamoupehnn), before 20261230120000_alexandria_purchases.sql. Keep the output.
select '1 workspace joining: insert policy' as item, coalesce(string_agg(policyname || ' [' || array_to_string(roles, ',') || '] check ' || coalesce(with_check, 'none'), ' | '), 'none') as value
  from pg_policies where schemaname = 'public' and tablename = 'workspace_members' and cmd in ('INSERT', 'ALL')
union all select '1 workspace joining: signed-in users may insert', has_table_privilege('authenticated', 'public.workspace_members', 'insert')::text
union all select '2 usage ledger present (must be true)', (to_regclass('public.provider_usage_ledger') is not null)::text
union all select '2 reserve and finish present (must be true)', (count(*) = 2)::text from pg_proc where pronamespace = 'public'::regnamespace and proname in ('provider_usage_reserve', 'provider_usage_finish')
union all select '2 provider rule (apollo, leadocean, apify)', coalesce((select pg_get_constraintdef(oid) from pg_constraint where conname = 'provider_usage_ledger_provider_check'), 'MISSING')
union all select '2 access check present (must be true)', (count(*) > 0)::text from pg_proc where pronamespace = 'public'::regnamespace and proname = 'has_workspace_access'
union all select '3 not applied yet (must be true)', (to_regclass('public.provider_monthly_limits') is null and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'provider_usage_ledger' and column_name = 'question_hash'))::text
union all select '4 ledger rows, ' || provider || ', ' || state, count(*) || ' rows, ' || coalesce(sum(coalesce(credits_actual, credits_reserved)), 0) || ' credits' from public.provider_usage_ledger group by provider, state
order by 1;
