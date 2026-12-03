-- READ-ONLY. Inspect the last LISA scans for Northwind on Brain TEST (jekgwafobrzamoupehnn).
-- Answers: which queries ran, raw hits per query, provider errors, drop reasons per stage,
-- and (runs after the yield fix) a sample of the raw headlines/URLs/dates with each outcome.
-- Usage: scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -f scripts/test-project/brain-test/lisa-last-scan-diagnostics.sql
\set ON_ERROR_STOP on
begin read only;
\echo '== last 3 scans (status, funnel counts, errors) =='
select id, started_at, status, provider_calls, credits,
       counts->>'queries_planned' planned, counts->>'queries_sent' sent, counts->>'queries_completed' completed,
       counts->>'provider_errors' provider_errors, counts->>'budget_refused' budget_refused,
       counts->>'hits' raw_hits, counts->>'observations' candidates, counts->>'events' events,
       counts->>'new' new_events, counts->>'verified' verified, counts->'dropped' dropped_by_rule, error
  from lisa_scan_runs
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
 order by started_at desc limit 3;
\echo '== queries of the latest scan (present on runs after the yield fix) =='
select q.ord, q.v->>'category' category, q.v->>'hits' raw_hits, q.v->>'error' error, q.v->>'q' query
  from (select counts from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' order by started_at desc limit 1) r,
       jsonb_array_elements(coalesce(r.counts->'queries', '[]'::jsonb)) with ordinality q(v, ord);
\echo '== raw hit sample of the latest scan: headline, url, date, detected company, outcome =='
select f.v->>'qi' qi, f.v->>'outcome' outcome, f.v->>'company' company, f.v->>'date' date, f.v->>'title' title, f.v->>'url' url
  from (select counts from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' order by started_at desc limit 1) r,
       jsonb_array_elements(coalesce(r.counts->'funnel', '[]'::jsonb)) f(v);
rollback;
