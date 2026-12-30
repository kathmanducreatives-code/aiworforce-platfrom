-- READ ONLY. Brain TEST (jekgwafobrzamoupehnn), after 20261230120000_alexandria_purchases.sql. Every value must be true.
select 'provider rule allows alexandria' as item, (select pg_get_constraintdef(oid) like '%alexandria%' from pg_constraint where conname = 'provider_usage_ledger_provider_check') as value
union all select 'licence rule present', exists (select 1 from pg_constraint where conname = 'provider_usage_ledger_alexandria_check')
union all select 'no workspace has an allowance', not exists (select 1 from public.provider_monthly_limits where monthly_credits > 0)
union all select 'no purchase recorded', not exists (select 1 from public.provider_usage_ledger where provider = 'alexandria')
union all select 'limits table has row security', (select relrowsecurity from pg_class where oid = 'public.provider_monthly_limits'::regclass)
union all select 'browsers cannot write limits', not (has_table_privilege('authenticated', 'public.provider_monthly_limits', 'insert') or has_table_privilege('authenticated', 'public.provider_monthly_limits', 'update') or has_table_privilege('anon', 'public.provider_monthly_limits', 'select'))
union all select 'the server role cannot raise limits', not has_table_privilege('service_role', 'public.provider_monthly_limits', 'update')
union all select 'browsers cannot read what was asked', not (has_column_privilege('authenticated', 'public.provider_usage_ledger', 'request', 'select') or has_column_privilege('authenticated', 'public.provider_usage_ledger', 'result', 'select'))
union all select 'seven functions', (select count(*) = 7 from pg_proc where pronamespace = 'public'::regnamespace and proname like 'provider_purchase_%')
union all select 'browsers cannot call them', not exists (select 1 from pg_proc p, unnest(array['anon', 'authenticated']) r where p.pronamespace = 'public'::regnamespace and p.proname like 'provider_purchase_%' and has_function_privilege(r, p.oid, 'execute'))
order by 1;
