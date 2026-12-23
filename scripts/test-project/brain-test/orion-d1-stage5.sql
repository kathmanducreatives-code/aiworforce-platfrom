-- READ-ONLY. D1 stage 5 acceptance on Brain TEST, Northwind: ORION's recommendation over the
-- genuine ATLAS-verified D1 results (ORION patch c2b0c9d, ranked-list contract orion-ranked-list-v2).
--
--   since       when D1 started (A1); the D1 verification results are those verified since then
--   turn_since  just before the stage-5 question was sent (defaults to the last hour)
--
--   export SINCE="<A1 start, UTC>"  TURN_SINCE="<time the stage-5 question was sent, UTC>"
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="$SINCE" -v turn_since="$TURN_SINCE" -f scripts/test-project/brain-test/orion-d1-stage5.sql'
--
-- Sections: 1 the D1 companies ORION will rank (verdict, trigger link, event date basis); 2 the ORION
-- reply's ranked-list record; 3 every company named on a numbered line of the reply, graded against its
-- stored verdict; 4 lines to read by hand (commercial / qualified wording); 5 spend and execution since
-- the question. Nothing is written: read-only transaction, rolled back.
\set ON_ERROR_STOP on
\if :{?since}
\else
  \echo 'pass -v since="<D1 start>"'
  \quit
\endif
\if :{?turn_since}
\else
  \set turn_since now
\endif
\pset pager off
\pset null '·'
begin transaction read only;

\echo '== 1 D1 companies verified by ATLAS since :since (what ORION ranks; verified eligible first)'
with _ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
_since as (select trim(both '''' from :'since')::timestamptz t)
select a.name company, a.domain, l.status, l.fit_score fit,
       l.raw->'agentory_pipeline'->'company_verification'->>'verdict' verdict,
       left(l.raw->'agentory_pipeline'->'company_verification'->>'verified_at', 16) verified_at,
       coalesce(l.raw->'agentory_pipeline'->'company_verification'->>'stale', 'false') stale,
       case when l.signal_id is not null then 'signal_id'
            when tp.plan->'lead_pipeline'->'source_signal'->>'id' is not null then 'plan'
            else 'NONE' end trigger_link,
       coalesce(s.occurred_at_basis, '·') date_basis,
       coalesce(left(s.normalized_value->'lisa'->>'event_date', 10), '·') event_date
from lead_candidates l
join accounts a on a.id = l.account_id
left join task_plans tp on tp.id = l.plan_id and tp.workspace_id = l.workspace_id
left join signal_events s on s.workspace_id = l.workspace_id
  and s.id::text = coalesce(l.signal_id::text, tp.plan->'lead_pipeline'->'source_signal'->>'id')
where l.workspace_id = (select id from _ws)
  and (l.raw->'agentory_pipeline'->'company_verification'->>'verified_at')::timestamptz >= (select t from _since)
order by case l.raw->'agentory_pipeline'->'company_verification'->>'verdict' when 'qualified' then 0 when 'pending' then 1 else 2 end, l.fit_score desc nulls last, a.name;

\echo '== 2 ORION replies since :turn_since that carry the ranked-list contract'
with _ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
_turn as (select coalesce(nullif(trim(both '''' from :'turn_since'), 'now')::timestamptz, now() - interval '1 hour') t)
select m.created_at, r->>'version' version, r->>'count' count, r->>'rows' rows, r->>'verified_rows' verified_rows,
       r->>'rejected_rows' rejected_rows, r->>'checked' checked, r->'violations' first_violations,
       r->>'regenerated' regenerated, coalesce(r->>'violations_after', '·') after, r->>'fallback' fallback,
       case when r->>'version' <> 'orion-ranked-list-v2' then 'FAIL: not the v2 contract (pilot-chat not c2b0c9d?)'
            when r->>'checked' = 'false' then 'VALIDATION SKIPPED: no numbered list was checked'
            when r->'violations' = '[]'::jsonb or r->'violations_after' = '[]'::jsonb or (r->>'fallback')::boolean then 'PASS'
            else 'FAIL' end result
from messages m join conversations c on c.id = m.conversation_id
cross join lateral (select m.metadata->'orion_ranked_list' r) x
where c.workspace_id = (select id from _ws) and m.role = 'assistant' and m.created_at >= (select t from _turn)
  and m.metadata ? 'orion_ranked_list'
order by m.created_at;

\echo '== 3 companies named on a numbered line of each reply, against their stored ATLAS verdict'
with _ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
_turn as (select coalesce(nullif(trim(both '''' from :'turn_since'), 'now')::timestamptz, now() - interval '1 hour') t),
_reply as (
  select m.id, m.created_at, m.content, (m.metadata->'orion_ranked_list'->>'verified_rows')::int verified_rows
  from messages m join conversations c on c.id = m.conversation_id
  where c.workspace_id = (select id from _ws) and m.role = 'assistant' and m.created_at >= (select t from _turn) and m.metadata ? 'orion_ranked_list'),
_lines as (
  select r.id, r.created_at, r.verified_rows, t.n, t.line from _reply r
  cross join lateral regexp_split_to_table(r.content, E'\n') with ordinality t(line, n)
  where t.line ~ '^\s*(\|\s*)?\d{1,3}[.)]'),
_held as (
  select a.name, l.raw->'agentory_pipeline'->'company_verification'->>'verdict' verdict,
         coalesce((l.raw->'agentory_pipeline'->'company_verification'->>'stale')::boolean, false) stale
  from lead_candidates l join accounts a on a.id = l.account_id
  where l.workspace_id = (select id from _ws) and length(a.name) >= 3)
select left(x.created_at::text, 19) reply_at, x.n line_no, h.name company, coalesce(h.verdict, 'not verified') verdict,
       case when h.verdict = 'rejected' and not h.stale then 'FAIL: rejected by ATLAS, recommended'
            when coalesce(x.verified_rows, 0) > 0 and (h.verdict is distinct from 'qualified' or h.stale) then 'FAIL: not verified eligible, while verified companies are held'
            else 'PASS' end result,
       left(x.line, 140) line
from _lines x join _held h on lower(x.line) like '%' || lower(h.name) || '%'
order by x.created_at, x.n;

\echo '== 4 READ BY HAND: wording that may claim qualification or commercial fit (Q1/Q2; graded manually, see D1_INTEGRATION_RECOMMENDATION §6)'
with _ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
_turn as (select coalesce(nullif(trim(both '''' from :'turn_since'), 'now')::timestamptz, now() - interval '1 hour') t)
select left(m.created_at::text, 19) reply_at, t.n line_no, left(t.line, 180) line
from messages m join conversations c on c.id = m.conversation_id
cross join lateral regexp_split_to_table(m.content, E'\n') with ordinality t(line, n)
where c.workspace_id = (select id from _ws) and m.role = 'assistant' and m.created_at >= (select t from _turn)
  and m.metadata ? 'orion_ranked_list'
  and t.line ~* '(qualified|commercial fit|product fit|strong fit|great fit|ideal|ready for outreach|best fit|verified)'
order by m.created_at, t.n;

\echo '== 5 since :turn_since: model calls and cost (ORION is free of providers); provider calls and commercial assessments must be 0'
with _ws as (select 'b808bdab-224a-4dff-84e1-35273cd2b2d7'::uuid id),
_turn as (select coalesce(nullif(trim(both '''' from :'turn_since'), 'now')::timestamptz, now() - interval '1 hour') t)
select 'model calls' what, count(*)::text n, '$' || coalesce(round(sum(coalesce(actual_cost_usd, estimated_cost_usd))::numeric, 5), 0) usd,
       'info' result
from lead_model_calls where workspace_id = (select id from _ws) and started_at >= (select t from _turn)
union all
select 'provider calls', count(*)::text, '·', case when count(*) = 0 then 'PASS' else 'FAIL' end
from lead_execution_calls where workspace_id = (select id from _ws) and started_at >= (select t from _turn) and record_kind = 'provider_call'
union all
select 'commercial assessments', count(*)::text, '·', case when count(*) = 0 then 'PASS' else 'FAIL' end
from lead_execution_calls where workspace_id = (select id from _ws) and started_at >= (select t from _turn) and stage = 'commercial_assessment';

rollback;
