-- READ-ONLY. The latest ATLAS (lead_pipeline) leads for Northwind on Brain TEST, with what
-- each one rests on: provider facts, verification gaps, and the identity keys the shared
-- research routes need (a LinkedIn company URL for the company record; a domain for the
-- company's own pages).
-- Usage: scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -f scripts/test-project/brain-test/atlas-pending-leads-evidence.sql
\set ON_ERROR_STOP on
begin read only;
\echo '== latest 10 ATLAS leads: identity keys and provider-reported facts =='
select lc.created_at::timestamp(0) created, lc.status, a.name, a.domain, (a.linkedin_url is not null) has_linkedin,
       a.location provider_location, a.industry provider_industry, a.employee_count provider_employees, a.source
  from lead_candidates lc join accounts a on a.id = lc.account_id
 where lc.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and lc.lead_type = 'lead_pipeline'
 order by lc.created_at desc limit 10;
\echo '== the shared engine verdict per lead: eligibility, open gaps, canonical record, business model =='
select a.name,
       lc.raw->'agentory_pipeline'->'statuses'->>'qualification' qualification,
       lc.raw->'agentory_pipeline'->'qualification'->'gaps' gaps,
       lc.raw->'agentory_pipeline'->'canonical_record' canonical_record,
       lc.raw->'agentory_pipeline'->'business_model'->>'status' business_model
  from lead_candidates lc join accounts a on a.id = lc.account_id
 where lc.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and lc.lead_type = 'lead_pipeline'
 order by lc.created_at desc limit 10;
\echo '== decision-makers attached to those leads (provider-reported role unless verified) =='
select a.name company, c.full_name, c.title, (c.linkedin_url is not null) has_linkedin, (c.phone is not null) has_phone,
       c.raw->'agentory_pipeline'->'verification'->>'status' role_verification, lc.next_action
  from lead_candidates lc join accounts a on a.id = lc.account_id left join contacts c on c.id = lc.contact_id
 where lc.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and lc.lead_type = 'lead_pipeline'
 order by lc.created_at desc limit 20;
\echo '== duplicate handling: one account per domain, and leads per account (expect 1 each) =='
select coalesce(a.domain, '(no domain)') domain, count(distinct a.id) accounts, count(lc.id) pipeline_leads,
       max(lc.updated_at)::timestamp(0) last_touched,
       string_agg(distinct lc.raw->'agentory_pipeline'->'statuses'->>'discovery', ',') discovery_status
  from accounts a join lead_candidates lc on lc.account_id = a.id and lc.lead_type = 'lead_pipeline'
 where a.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
 group by 1 order by accounts desc, pipeline_leads desc, last_touched desc limit 25;
select to_regclass('public.provider_usage_ledger') is not null as has_ledger \gset
\if :has_ledger
\echo '== provider usage recorded for Northwind in the last 2 days (credits by provider and state) =='
select provider, state, count(*) calls, sum(credits_reserved) reserved, sum(coalesce(credits_actual, 0)) actual
  from provider_usage_ledger
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and created_at > now() - interval '2 days'
 group by provider, state order by provider, state;
\else
\echo '(provider_usage_ledger not installed in this database)'
\endif
rollback;
