-- READ ONLY. Run after the migration. Every row must say true.
with f as (select 'public.approve_content_version(uuid,uuid,uuid,uuid,timestamptz,jsonb,text[],text,text)'::text as fn)
select 'server can approve' as item, has_function_privilege('service_role', fn, 'execute') as ok from f
union all select 'browser cannot approve', not has_function_privilege('authenticated', fn, 'execute') and not has_function_privilege('anon', fn, 'execute') from f
union all select 'nobody writes the record directly', not has_table_privilege('service_role', 'public.content_approval', 'insert,update,delete') and not has_table_privilege('authenticated', 'public.content_approval', 'insert,update,delete')
union all select 'record has row security', (select relrowsecurity from pg_class where oid = 'public.content_approval'::regclass)
union all select 'guards are on', (select count(*) = 3 from pg_trigger where tgname in ('content_item_guard', 'content_item_log_withdrawal', 'content_approval_append_only') and tgenabled <> 'D')
union all select 'write rules name editors', (select count(*) = 3 from pg_policies where schemaname = 'public' and tablename = 'content_item' and policyname like 'content_item editors %')
union all select 'no other write rule is left', not exists (select 1 from pg_policies where schemaname = 'public' and tablename in ('content_item', 'content_item_version', 'content_asset') and cmd <> 'SELECT' and policyname not like 'content_item editors %')
union all select 'no review was invented', not exists (select 1 from public.content_approval);
