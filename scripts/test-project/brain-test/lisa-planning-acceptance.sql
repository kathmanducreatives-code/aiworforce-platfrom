-- READ-ONLY. LISA instruction-contract PLANNING acceptance (6fac30f6) on Brain TEST, Northwind.
-- For each of the six runbook prompts (the FIRST attempt since :since — a retry never counts as a pass;
-- routing-acceptance.sql lists every attempt; patterns 5 and 6 match the runbook and the hosted wording): the model's structured reading,
-- part merges, workforce decision, mission card tasks, the saved draft (categories, usage, scope,
-- evidence) and a PASS/FAIL per acceptance rule. Then: approved/active/paused plans WITHOUT the
-- new stamp (affected by the mandatory stamp — reported, never changed), Chat Brain model cost of
-- the turns, and proof that no provider ran. Nothing is written: read-only transaction, rolled back.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="'2026-12-12 00:00+00'" \
--     -f scripts/test-project/brain-test/lisa-planning-acceptance.sql
\set ON_ERROR_STOP on
\if :{?since}
\else
  \set since '''now'''
  \echo 'note: pass -v since="''<timestamp when the six tests started>''" — defaulting to the last 3 hours'
\endif
begin transaction read only;

-- Each query repeats the same CTE (no temp objects, so the transaction stays read only).

\echo '== 1. what the model understood and how it was routed =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t), _tests as (with t(n, label, pattern) as (values   (1, 'Test 1 (original)',         'excluding warehouse-only and distribution-only expansions%'),   (2, 'Test 2 (original)',         'Expansion ONLY%Maximum 3 searches and 6 source reads%'),   (3, 'Paraphrase',                'Track plant openings%half a dozen page reads%'),   (4, 'Discovery + fact extraction','Discover US manufacturing expansions%announcement facts%'),   (5, 'Hiring control',            '%hiring%manager%'),   (6, 'Genuine multi-agent',       '%Find US manufacturing%recommend%')) select t.n, t.label, u.id user_msg, u.conversation_id conv, u.created_at at   from t   left join lateral (     select m.* from messages m join conversations c on c.id = m.conversation_id      where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'user'        and m.created_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end) and m.content ilike '%' || t.pattern      order by m.created_at asc limit 1) u on true), _turn as (select x.n, x.label, x.conv, x.at,        (select m.metadata->'routing_trace' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,        (select m.metadata->'workforce_mission' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,        (select count(*) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards,        (select to_jsonb(p) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes' order by p.created_at limit 1) plan,        (select count(*) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes') plans_saved,        (select left(m.content, 1500) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.content like 'Draft monitoring plan saved%' order by m.created_at limit 1) reply   from _tests x)
select n, label, at,
       trace->'request'->'parts' understood_parts,
       trace->'request'->'execution' execution,
       trace->'part_merges' part_merges,
       trace->'workforce'->>'kind' route, trace->'workforce'->'tasks' route_tasks,
       mission->'tasks' mission_card_tasks, mission_cards
  from _turn order by n;

\echo '== 2. the saved draft =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t), _tests as (with t(n, label, pattern) as (values   (1, 'Test 1 (original)',         'excluding warehouse-only and distribution-only expansions%'),   (2, 'Test 2 (original)',         'Expansion ONLY%Maximum 3 searches and 6 source reads%'),   (3, 'Paraphrase',                'Track plant openings%half a dozen page reads%'),   (4, 'Discovery + fact extraction','Discover US manufacturing expansions%announcement facts%'),   (5, 'Hiring control',            '%hiring%manager%'),   (6, 'Genuine multi-agent',       '%Find US manufacturing%recommend%')) select t.n, t.label, u.id user_msg, u.conversation_id conv, u.created_at at   from t   left join lateral (     select m.* from messages m join conversations c on c.id = m.conversation_id      where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'user'        and m.created_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end) and m.content ilike '%' || t.pattern      order by m.created_at asc limit 1) u on true), _turn as (select x.n, x.label, x.conv, x.at,        (select m.metadata->'routing_trace' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,        (select m.metadata->'workforce_mission' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,        (select count(*) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards,        (select to_jsonb(p) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes' order by p.created_at limit 1) plan,        (select count(*) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes') plans_saved,        (select left(m.content, 1500) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.content like 'Draft monitoring plan saved%' order by m.created_at limit 1) reply   from _tests x)
select n, label, plans_saved,
       plan->'signal_categories' categories,
       plan->'estimated_usage'->>'max_searches_per_scan' searches,
       plan->'estimated_usage'->>'max_source_reads_per_scan' source_reads,
       plan->'estimated_usage'->>'max_credits_per_scan' credits_per_scan,
       plan->>'frequency' frequency, plan->>'status' status,
       plan->'target'->'company_size' size, plan->'target'->'locations' locations,
       plan->'target'->'scope' scope,
       plan->'constraints'->'evidence_requirements' evidence, plan->'constraints'->>'evidence_basis' evidence_basis,
       plan->'constraints'->'request_exclusions' request_exclusions
  from _turn order by n;

\echo '== 3. the chat reply as saved (compare with the Signals panel) =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t), _tests as (with t(n, label, pattern) as (values   (1, 'Test 1 (original)',         'excluding warehouse-only and distribution-only expansions%'),   (2, 'Test 2 (original)',         'Expansion ONLY%Maximum 3 searches and 6 source reads%'),   (3, 'Paraphrase',                'Track plant openings%half a dozen page reads%'),   (4, 'Discovery + fact extraction','Discover US manufacturing expansions%announcement facts%'),   (5, 'Hiring control',            '%hiring%manager%'),   (6, 'Genuine multi-agent',       '%Find US manufacturing%recommend%')) select t.n, t.label, u.id user_msg, u.conversation_id conv, u.created_at at   from t   left join lateral (     select m.* from messages m join conversations c on c.id = m.conversation_id      where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'user'        and m.created_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end) and m.content ilike '%' || t.pattern      order by m.created_at asc limit 1) u on true), _turn as (select x.n, x.label, x.conv, x.at,        (select m.metadata->'routing_trace' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,        (select m.metadata->'workforce_mission' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,        (select count(*) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards,        (select to_jsonb(p) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes' order by p.created_at limit 1) plan,        (select count(*) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes') plans_saved,        (select left(m.content, 1500) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.content like 'Draft monitoring plan saved%' order by m.created_at limit 1) reply   from _tests x)
select n, label, reply from _turn order by n;

\echo '== 4. acceptance checks (every row must be PASS) =='
with _since as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as t), _tests as (with t(n, label, pattern) as (values   (1, 'Test 1 (original)',         'excluding warehouse-only and distribution-only expansions%'),   (2, 'Test 2 (original)',         'Expansion ONLY%Maximum 3 searches and 6 source reads%'),   (3, 'Paraphrase',                'Track plant openings%half a dozen page reads%'),   (4, 'Discovery + fact extraction','Discover US manufacturing expansions%announcement facts%'),   (5, 'Hiring control',            '%hiring%manager%'),   (6, 'Genuine multi-agent',       '%Find US manufacturing%recommend%')) select t.n, t.label, u.id user_msg, u.conversation_id conv, u.created_at at   from t   left join lateral (     select m.* from messages m join conversations c on c.id = m.conversation_id      where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'user'        and m.created_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end) and m.content ilike '%' || t.pattern      order by m.created_at asc limit 1) u on true), _turn as (select x.n, x.label, x.conv, x.at,        (select m.metadata->'routing_trace' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) trace,        (select m.metadata->'workforce_mission' from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission' order by m.created_at limit 1) mission,        (select count(*) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.metadata->>'type' = 'workforce_mission') mission_cards,        (select to_jsonb(p) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes' order by p.created_at limit 1) plan,        (select count(*) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'          and p.source_ref = 'conversation:' || x.conv and p.created_at between x.at and x.at + interval '3 minutes') plans_saved,        (select left(m.content, 1500) from messages m where m.conversation_id = x.conv and m.role = 'assistant'          and m.created_at between x.at and x.at + interval '3 minutes' and m.content like 'Draft monitoring plan saved%' order by m.created_at limit 1) reply   from _tests x), c as (
  select n, label, at, plans_saved, mission_cards,
         coalesce((select array_agg(x order by x) from jsonb_array_elements_text(plan->'signal_categories') x), '{}') cats,
         (plan->'estimated_usage'->>'max_searches_per_scan')::int searches,
         (plan->'estimated_usage'->>'max_source_reads_per_scan')::int reads,
         plan->'target'->'scope' s, plan->'constraints'->'evidence_requirements' ev, plan->>'frequency' freq, plan->>'status' status,
         coalesce((select array_agg(t->>'agent') from jsonb_array_elements(mission->'tasks') t), '{}') agents
    from _turn)
select n, label, rule, case when ok then 'PASS' else 'FAIL' end result from (
  select n, label, 'turn found in the window' rule, at is not null ok from c
  union all select n, label, 'one draft saved', plans_saved = 1 from c where n <> 6
  union all select n, label, 'stamped lisa-instructions-2', coalesce(s->>'instructions_version' = 'lisa-instructions-2', false) from c
  union all select n, label, 'no mission card', mission_cards = 0 from c where n between 1 and 5
  -- Tests 1–3: expansion only, 3 searches, plant-only, warehouses excluded, mixed-use policy.
  union all select n, label, 'watches Expansion only', cats = '{expansion}' from c where n between 1 and 4
  union all select n, label, 'at most 3 searches', searches <= 3 from c where n between 1 and 4
  union all select n, label, 'facility scope = plant only', s->'facility_types' = '["plant"]'::jsonb from c where n between 1 and 3
  union all select n, label, 'mixed-use: manufacturing must be confirmed', (s->>'mixed_use_requires_manufacturing')::boolean is true from c where n between 1 and 3
  union all select n, label, 'warehouse/distribution excluded', s->'excluded_facility_types' ? 'distribution_center' from c where n in (1, 2, 3)
  union all select n, label, 'window 90 days', (s->>'window_days')::int = 90 from c where n in (1, 2, 3, 4)
  -- Tests 2–3: the explicit exclusions and limits are stored exactly.
  union all select n, label, 'hiring + technology excluded', s->'excluded_categories' ?& array['hiring','technology'] from c where n in (2, 3)
  union all select n, label, 'user limit: 3 searches stored', (s->>'max_searches')::int = 3 from c where n in (2, 3)
  union all select n, label, 'user limit: source reads stored (6, or 0 when reading is off)', (s->>'max_source_reads')::int in (6, 0) and reads <= 6 from c where n in (2, 3)
  union all select n, label, 'one-time draft (frequency once, status draft)', freq = 'once' and status = 'draft' from c where n = 2
  -- Test 4: requested evidence kept with the baseline, nothing substituted.
  union all select n, label, 'evidence = baseline + requested fields',
         ev ?& array['source_url','event_date','investment amount','new jobs','facility location'] from c where n = 4
  -- Test 5: a valid hiring request watches hiring.
  union all select n, label, 'watches Hiring', 'hiring' = any(cats) from c where n = 5
  -- Test 6: a genuine mission: one LISA step, then ATLAS and ORION; LISA's step is its draft.
  union all select n, label, 'one mission card', mission_cards = 1 from c where n = 6
  union all select n, label, 'mission: exactly one LISA step', (select count(*) from unnest(agents) a where a = 'lisa') = 1 from c where n = 6
  union all select n, label, 'mission: ATLAS and ORION present', agents @> array['atlas','orion'] from c where n = 6
  union all select n, label, 'mission: LISA draft saved', plans_saved = 1 from c where n = 6
) r order by n, rule;

\echo '== 5. approved / active / paused plans WITHOUT the stamp (run_plan now refuses Run once; reported only, not changed) =='
select p.id, p.workspace_id, p.status, p.title, p.created_at, p.approved_at, p.signal_categories, p.frequency,
       p.monitoring_subject_id is not null has_subject
  from monitoring_plans p
 where p.status in ('approved', 'active', 'paused', 'degraded')
   and coalesce(p.target->'scope'->>'instructions_version', '') <> 'lisa-instructions-2'
 order by p.workspace_id, p.created_at desc;

\echo '== 6. Chat Brain / model cost of the test window (Northwind) =='
select coalesce(role, '?') role, model, count(*) calls, sum(input_tokens) input_tokens, sum(output_tokens) output_tokens,
       round(sum(coalesce(actual_cost_usd, estimated_cost_usd))::numeric, 5) cost_usd
  from lead_model_calls
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and started_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end)
 group by 1, 2 order by cost_usd desc nulls last;

\echo '== 7. no provider execution in the test window (all counts must be 0) =='
select (select count(*) from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and started_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end)) lisa_scan_runs,
       (select count(*) from lead_execution_calls where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and started_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end)
          and record_kind <> 'model_call') provider_calls,
       (select count(*) from monitoring_plans where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and updated_at >= (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end)
          and status in ('active')) plans_activated;

rollback;
