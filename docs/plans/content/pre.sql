-- READ ONLY. Run on Brain TEST (jekgwafobrzamoupehnn) before the migration. Keep the output.
select 'approval table absent' as item, (to_regclass('public.content_approval') is null)::text as value
union all select 'content tables present', (to_regclass('public.content_item') is not null and to_regclass('public.content_item_version') is not null and to_regclass('public.content_asset') is not null)::text
union all select 'content rows, ' || status, count(*)::text from public.content_item group by status
union all select 'role ' || coalesce('"' || role::text || '"', 'none'), count(*)::text from public.workspace_members group by role
union all select 'versions in the wrong workspace', count(*)::text from public.content_item_version v join public.content_item i on i.id = v.content_item_id where v.workspace_id <> i.workspace_id
union all select 'signals from another workspace', count(*)::text from public.content_item i join public.signal_events s on s.id = i.source_signal_id where s.workspace_id <> i.workspace_id
union all select 'drafts holding raw code', count(*)::text from public.content_item where body like '%"strategy"%' or body like '```%' or body like '%"artifact"%'
union all select 'approved, changed more than once', count(*)::text from public.content_item i where status = 'approved' and (select count(*) from public.content_item_version v where v.content_item_id = i.id) > 1
order by 1;
