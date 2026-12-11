-- READ-ONLY. LISA V2.2 acceptance: the evidence the latest Northwind scan extracted, and whether ATLAS
-- may reuse each fact (lisaHeldEvidence.ts rules, approximated in SQL; the code is authoritative).
-- Brain TEST (jekgwafobrzamoupehnn) only. Nothing is written: the transaction is read-only and rolled back.
-- Usage:
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/lisa-v22-evidence-check.sql
\set ON_ERROR_STOP on
begin transaction read only;

\echo '== latest scan: status, spend, source-reading counters (pages read, model USD, deferred) =='
select id, started_at, status, provider_calls, credits,
       counts->'reading' reading, counts->'cost' cost, counts->>'events' events, counts->>'new' new_events, error
  from lisa_scan_runs
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
 order by started_at desc limit 1;

\echo '== events written by the latest scan, with their V2.2 evidence summary =='
with r as (select started_at from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' order by started_at desc limit 1)
select e.id signal_id, e.normalized_value->>'company_name' company, e.signal_type,
       e.normalized_value->'lisa'->'facts'->>'version' facts_version,
       e.normalized_value->'lisa'->'facts'->>'source_domain' read_from,
       jsonb_array_length(coalesce(e.normalized_value->'lisa'->'facts'->'facts', '[]'::jsonb)) n_facts,
       jsonb_array_length(coalesce(e.normalized_value->'lisa'->'facts'->'conflicts', '[]'::jsonb)) n_conflicts,
       e.normalized_value->'lisa'->'verification'->>'level' verification,
       e.normalized_value->'lisa'->'assessment'->>'prospect_status' prospect_status,
       e.normalized_value->'lisa'->'assessment'->>'icp_fit' icp_fit,
       e.normalized_value->'lisa'->'assessment'->'timing'->>'status' timing
  from signal_events e, r
 where e.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and e.created_at >= r.started_at
 order by e.created_at;

\echo '== every extracted fact: verbatim excerpt + source; reusable_by_atlas = grounded, same-domain source, <=180 days, company/global headcount =='
with r as (select started_at from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' order by started_at desc limit 1),
ev as (
  select e.id, e.normalized_value->>'company_name' company, e.normalized_value->'lisa'->'facts' f, e.occurred_at
    from signal_events e, r
   where e.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and e.created_at >= r.started_at
     and e.normalized_value->'lisa'->'facts' is not null)
select ev.company, x->>'field' field, x->>'value' value, x->>'unit' unit, x->>'scope' scope, x->>'qualifier' qualifier,
       left(x->>'excerpt', 160) excerpt, x->>'source_url' source_url,
       (length(coalesce(x->>'excerpt','')) >= 12
        and coalesce(x->>'source_url','') <> ''
        and (select y->>'value' from jsonb_array_elements(ev.f->'facts') y where y->>'field' = 'company_domain' limit 1) is not null
        and coalesce(ev.occurred_at, now()) >= now() - interval '180 days'
        and (x->>'field' <> 'employee_count' or x->>'scope' in ('company','global'))
        and coalesce(x->>'qualifier','') <> 'planned'
        and jsonb_array_length(coalesce(ev.f->'conflicts','[]'::jsonb)) = 0) reusable_by_atlas
  from ev, jsonb_array_elements(coalesce(ev.f->'facts','[]'::jsonb)) x
 order by ev.company, x->>'field';

\echo '== Bayer / Framery stored rows (the V2.1 Bayer pair stays two rows: it folds at READ time, 17 -> 16 in ORION/Signals; a new scan must add no third Bayer instance; Framery reads as a plant) =='
select e.id, e.normalized_value->>'company_name' company, e.signal_type, e.normalized_value->'lisa'->>'event_instance' event_instance,
       e.normalized_value->'lisa'->'supersedes_keys' supersedes, left(e.normalized_value->'lisa'->>'title', 100) title, e.created_at::date created
  from signal_events e
 where e.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
   and (e.normalized_value->>'company_name' ilike '%bayer%' or e.normalized_value->>'company_name' ilike '%framery%')
 order by e.created_at;

\echo '== ATLAS link: leads that point at a signal from the latest scan (verify_plan reuse needs at least one) =='
with r as (select started_at from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' order by started_at desc limit 1)
select l.id lead_id, l.signal_id, l.status, a.name, a.domain
  from lead_candidates l join accounts a on a.id = l.account_id, r
 where l.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
   and l.signal_id in (select id from signal_events where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and created_at >= r.started_at);

rollback;
