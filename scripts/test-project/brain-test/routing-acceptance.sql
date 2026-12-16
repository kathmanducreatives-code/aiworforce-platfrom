-- READ-ONLY. Routing and mission-construction acceptance (claude/routing-mission-correction) on Brain TEST, Northwind.
-- Every user prompt since :since is assigned to a prompt FAMILY by its meaning-bearing words (so the
-- submitted wording may vary), numbered by attempt within its family, and shown with what the model
-- understood (asks → parts), any part rewrite, the route, the mission steps and their allowances.
-- PASS/FAIL is graded on the FIRST attempt of each family only; later attempts are listed as retries
-- and never turn a failure into a pass. Nothing is written: read-only transaction, rolled back.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="'\''$SINCE'\''" -f scripts/test-project/brain-test/routing-acceptance.sql'
\set ON_ERROR_STOP on
\if :{?since}
\else
  \set since '''now'''
  \echo 'note: pass -v since="''<timestamp when the tests started>''" — defaulting to the last 3 hours'
\endif
\pset pager off
begin transaction read only;
-- Each query repeats the same CTE (no temp objects, so the transaction stays read only).

\echo '== 1. every attempt, by prompt family (attempt 1 is the one graded) =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t),
_p as (
  select u.id, u.conversation_id conv, u.created_at at, u.content,
    case
      when u.content ~* 'decision.?makers?' and u.content ~* '\m(find|discover|expand|expanding|expansion)' then 'T6 LISA→ATLAS→ORION mission'
      when u.content ~* 'decision.?makers?' then 'DM decision-makers only'
      when u.content ~* '\mhiring\M' and u.content ~* 'manager' then 'T5 LISA hiring with roles'
      when u.content ~* '\m(verify|enrich|re-?check)\M' and u.content ~* '\mleads?\M' and u.content !~* '\m(find|discover)\M' then 'V explicit verification of held leads'
      when u.content ~* '\mleads?\M' and u.content ~* '(icp|ideal customer|best match|fit)' then 'S2 analyse held leads'
    end family
  from messages u join conversations c on c.id = u.conversation_id
  where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and u.role = 'user' and u.created_at >= (select t from _since)),
_r as (select *, row_number() over (partition by family order by at) attempt from _p where family is not null),
_t as (
  select r.*,
    (select m.metadata->'routing_trace' from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,
    (select m.metadata->'workforce_mission' from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,
    (select count(*) from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards
  from _r r)
select family, attempt, at, left(content, 140) prompt,
  trace->'understanding'->'completeness'->'ask_parts' asks,
  (select jsonb_agg(p->>'id' || ':' || (p->>'objective') || ' ' || (p->>'entity')) from jsonb_array_elements(trace->'request'->'parts') p) parts,
  trace->'part_rewrites' rewrites,
  trace->'workforce'->>'kind' route,
  (select jsonb_agg((x->>'agent') || ':' || (x->>'capability') || ' [' || (x->>'status') || coalesce(' $' || (x->'spend'->>'estimated_usd'), '') || ']')
     from jsonb_array_elements(mission->'tasks') x) mission_steps,
  mission_cards
from _t order by family, attempt;

\echo '== 2. PASS/FAIL on FIRST attempts (retries listed, never counted) =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t),
_p as (
  select u.id, u.conversation_id conv, u.created_at at, u.content,
    case
      when u.content ~* 'decision.?makers?' and u.content ~* '\m(find|discover|expand|expanding|expansion)' then 'T6 LISA→ATLAS→ORION mission'
      when u.content ~* 'decision.?makers?' then 'DM decision-makers only'
      when u.content ~* '\mhiring\M' and u.content ~* 'manager' then 'T5 LISA hiring with roles'
      when u.content ~* '\m(verify|enrich|re-?check)\M' and u.content ~* '\mleads?\M' and u.content !~* '\m(find|discover)\M' then 'V explicit verification of held leads'
      when u.content ~* '\mleads?\M' and u.content ~* '(icp|ideal customer|best match|fit)' then 'S2 analyse held leads'
    end family
  from messages u join conversations c on c.id = u.conversation_id
  where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and u.role = 'user' and u.created_at >= (select t from _since)),
_r as (select *, row_number() over (partition by family order by at) attempt, count(*) over (partition by family) attempts from _p where family is not null),
_t as (
  select r.*,
    (select m.metadata->'routing_trace' from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,
    (select m.metadata->'workforce_mission' from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,
    (select count(*) from messages m where m.conversation_id = r.conv and m.role = 'assistant'
       and m.created_at between r.at and r.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards,
    (select to_jsonb(p) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
       and p.source_ref = 'conversation:' || r.conv and p.created_at between r.at and r.at + interval '3 minutes' order by p.created_at limit 1) plan
  from _r r where attempt = 1),
_c as (select family, attempts, trace->'workforce'->>'kind' route, mission, mission_cards, plan,
    coalesce((select array_agg(x->>'capability') from jsonb_array_elements(mission->'tasks') x), '{}') caps,
    coalesce((select sum((x->'spend'->>'estimated_usd')::numeric) from jsonb_array_elements(mission->'tasks') x where x->>'capability' = 'company_verification'), 0) verify_usd
  from _t),
_checks(family, attempts, rule, pass) as (
            select family, attempts, 'answered from held records (no mission)', route is distinct from 'mission' and mission_cards = 0 from _c where family like 'S2%'
  union all select family, attempts, 'no verification step', not ('company_verification' = any(caps)) from _c where family like 'S2%'
  union all select family, attempts, 'verification planned (atlas_verify or a mission step)', route = 'atlas_verify' or 'company_verification' = any(caps) from _c where family like 'V %'
  union all select family, attempts, 'one mission card', mission_cards = 1 from _c where family like 'T6%'
  union all select family, attempts, 'one identity resolution', (select count(*) from unnest(caps) c where c = 'identity_resolution') = 1 from _c where family like 'T6%'
  union all select family, attempts, 'one company verification', (select count(*) from unnest(caps) c where c = 'company_verification') = 1 from _c where family like 'T6%'
  union all select family, attempts, 'explicit decision-maker step', 'decision_maker_discovery' = any(caps) from _c where family like 'T6%'
  union all select family, attempts, 'verification allowance $0.25 once', verify_usd = 0.25 from _c where family like 'T6%'
  union all select family, attempts, 'one ORION step (evaluate and prioritise)', (select count(*) from unnest(caps) c where c like 'opportunity_%') = 1 from _c where family like 'T6%'
  union all select family, attempts, 'decision-maker step present', 'decision_maker_discovery' = any(caps) from _c where family like 'DM%'
  union all select family, attempts, 'decision-maker step blocked with no price (not deployed)',
      exists (select 1 from jsonb_array_elements(mission->'tasks') x where x->>'capability' = 'decision_maker_discovery' and x->>'status' = 'blocked' and x->'spend'->'estimated_usd' = 'null'::jsonb) from _c where family in ('T6 LISA→ATLAS→ORION mission', 'DM decision-makers only')
  union all select family, attempts, 'roles persisted on the plan', jsonb_array_length(coalesce(plan->'target'->'scope'->'roles', '[]'::jsonb)) > 0 from _c where family like 'T5%'
  union all select family, attempts, 'news hiring announcements and job postings listed apart',
      exists (select 1 from jsonb_array_elements(plan->'sources') s where s->>'source' ilike 'Hiring announcements%')
      and exists (select 1 from jsonb_array_elements(plan->'sources') s where s->>'source' ilike 'Job postings%') from _c where family like 'T5%'
  union all select family, attempts, 'estimate ≤ one search per role (what LISA runs)',
      (plan->'estimated_usage'->>'max_searches_per_scan')::int <= greatest(1, jsonb_array_length(coalesce(plan->'target'->'scope'->'roles', '[]'::jsonb))) from _c where family like 'T5%')
select family, rule, case when pass then 'PASS' when pass is null then 'NO DATA' else 'FAIL' end result,
  case when attempts > 1 then (attempts - 1) || ' retr' || case when attempts = 2 then 'y' else 'ies' end || ' not counted' else '' end retries
from _checks order by family, rule;

\echo '== 3. nothing ran: provider and verification activity since :since (expected n = 0) =='
select 'lisa_scan_runs' what, count(*) n from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
  and created_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end);

rollback;
