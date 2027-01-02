-- Rollback of 20270102120000_research_spending.sql, with `psql -1`. Switch SHARED_RESEARCH_ENABLED off first.
-- Refuses while a charge is open: dropping the record would make it look free. Settle those first (research_purchase_resolve).
do $$ begin
  if exists (select 1 from public.research_purchases where state in ('reserved', 'uncertain')) then raise exception 'unsettled research purchases: settle them first'; end if;
end $$;
drop function if exists public.research_alexandria_reserve(jsonb, numeric, numeric);
drop function if exists public.research_spending(uuid, numeric, numeric);
drop function if exists public.research_purchase_resolve(uuid, uuid, numeric, uuid, text);
drop function if exists public.research_purchase_settle(uuid, text, numeric, text);
drop function if exists public.research_purchase_reserve(uuid, text, integer, integer, text, text, text, numeric, numeric, numeric, boolean);
drop function if exists public.research_credit_end(uuid, text, integer, text);
drop function if exists public.research_month_limit(uuid, numeric);
drop function if exists public.research_month_usd(uuid, numeric);
drop function if exists public.research_spending_lock(uuid);
drop index if exists public.credit_transactions_one_search_attempt;
drop table if exists public.research_purchases;
drop table if exists public.research_spend_limits;
delete from public.research_evidence where claim = 'customer_type';
alter table public.research_evidence drop constraint research_evidence_claim_check;
alter table public.research_evidence add constraint research_evidence_claim_check check (claim in (
  'official_site', 'alternate_site', 'former_site', 'linkedin', 'legal_name', 'trading_name', 'former_name', 'parent', 'subsidiary', 'country', 'registry_id',
  'company_record', 'page_read', 'development', 'opening', 'filing', 'topic_source', 'search_interest', 'asked'));
