-- Rollback for 20261230120000_alexandria_purchases.sql. HELD, like it.
--
-- REFUSES while any Alexandria purchase is recorded: those rows are the only durable record of what
-- was, or may have been, charged. After use, turn ALEXANDRIA_ENABLED off instead, settle every
-- unclear row, export the rows and get an explicit decision. Keeping the unused columns is harmless.
-- LeadOcean, Apollo and Apify rows are not touched. One transaction.
begin;
do $$ begin
  if exists (select 1 from public.provider_usage_ledger where provider = 'alexandria') then
    raise exception 'Alexandria purchases are recorded: switch ALEXANDRIA_ENABLED off instead';
  end if;
end $$;
drop function public.provider_purchase_resolve(uuid, text, integer, uuid, text);
drop function public.provider_purchase_recover(uuid, text);
drop function public.provider_purchase_finish(uuid, text, text, integer, jsonb);
drop function public.provider_purchase_reserve(uuid, text, text, text, text, jsonb, text, text, text, integer, integer, integer, integer);
drop function public.provider_purchase_purge(uuid, text);
drop function public.provider_purchase_lock(uuid);
drop function public.provider_purchase_held(public.provider_usage_ledger);
drop table public.provider_monthly_limits;
drop index public.provider_usage_ledger_question;
alter table public.provider_usage_ledger drop constraint provider_usage_ledger_alexandria_check;
alter table public.provider_usage_ledger
  drop column capability, drop column question_hash, drop column request, drop column agent, drop column purpose, drop column licence,
  drop column delete_by, drop column purged_at, drop column recovery_attempts, drop column last_recovery_at, drop column resolved_by, drop column resolution_note;
alter table public.provider_usage_ledger drop constraint provider_usage_ledger_provider_check;
alter table public.provider_usage_ledger add constraint provider_usage_ledger_provider_check check (provider in ('apollo', 'leadocean', 'apify'));
commit;
