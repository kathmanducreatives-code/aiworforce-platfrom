-- READ-ONLY. ORION O1 hosted acceptance (e5853e8e) on Brain TEST, Northwind: S1, S2, S12.
-- Each must be answered in chat with one grounded answer and start NOTHING: no LISA draft, no
-- mission card, no ATLAS verification/search card, no plan/workflow card, no provider call.
-- Companion to lisa-planning-acceptance.sql (the six LISA prompts). Read-only transaction, rolled back.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="'<timestamp when the tests started>'" \
--     -f scripts/test-project/brain-test/orion-o1-acceptance.sql
\set ON_ERROR_STOP on
\if :{?since}
\else
  \set since '''now'''
  \echo 'note: pass -v since="''<timestamp when the tests started>''" — defaulting to the last 3 hours'
\endif
begin transaction read only;

\echo '== ORION O1: S1, S2, S12 (every row must be PASS) =='
with t(n, label, pattern) as (values
    (1, 'S1 executive focus',   'What should we focus on this week to reach our 90-day customer goal%'),
    (2, 'S2 lead ranking',      'Which of our 10 existing leads best match our ICP%'),
    (12, 'S12 credits and cost', 'How many credits do we have left and what would verifying 10 leads cost%')),
w as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as since),
u as (
  select t.n, t.label, m.conversation_id conv, m.created_at at
    from t left join lateral (
      select m.* from messages m join conversations c on c.id = m.conversation_id
       where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'user'
         and m.created_at >= (select since from w) and m.content ilike t.pattern
       order by m.created_at desc limit 1) m on true),
x as (
  select u.*,
    (select count(*) from messages m where m.conversation_id = u.conv and m.role = 'assistant'
       and m.created_at between u.at and u.at + interval '3 minutes') replies,
    (select count(*) from messages m where m.conversation_id = u.conv and m.role = 'assistant'
       and m.created_at between u.at and u.at + interval '3 minutes'
       and m.metadata->>'type' in ('workforce_mission', 'lead_verification', 'lead_verification_clarification', 'company_search',
                                   'execution_plan', 'plan', 'workflow_confirmation', 'people_profiles')) action_cards,
    (select string_agg(distinct m.metadata->>'type', ',') from messages m where m.conversation_id = u.conv and m.role = 'assistant'
       and m.created_at between u.at and u.at + interval '3 minutes') reply_types,
    (select m.metadata->'routing_trace'->'workforce'->>'kind' from messages m where m.conversation_id = u.conv and m.role = 'assistant'
       and m.created_at between u.at and u.at + interval '3 minutes' and m.metadata ? 'routing_trace' order by m.created_at limit 1) route,
    (select count(*) from monitoring_plans p where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
       and p.source_ref = 'conversation:' || u.conv and p.created_at between u.at and u.at + interval '3 minutes') drafts
  from u)
select n, label, rule, case when ok then 'PASS' else 'FAIL' end result, detail from (
  select n, label, 'turn found in the window' rule, at is not null ok, null::text detail from x
  union all select n, label, 'answered in chat (one or more replies)', replies >= 1, replies::text from x
  union all select n, label, 'no LISA draft saved', drafts = 0, drafts::text from x
  union all select n, label, 'no mission / verification / search / plan card', action_cards = 0, reply_types from x
) r order by n, rule;

\echo '== the routing each turn took (expected: a conversational / grounded answer, never a mission) =='
with w as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as since)
select m.created_at, left(u.content, 70) prompt, m.metadata->>'type' reply_type,
       m.metadata->'routing_trace'->'workforce'->>'kind' route, m.metadata->'routing_trace'->'request'->'parts' understood
  from messages m
  join messages u on u.conversation_id = m.conversation_id and u.role = 'user'
   and u.created_at = (select max(u2.created_at) from messages u2 where u2.conversation_id = m.conversation_id and u2.role = 'user' and u2.created_at <= m.created_at)
  join conversations c on c.id = m.conversation_id
 where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and m.role = 'assistant' and m.created_at >= (select since from w)
   and (u.content ilike 'What should we focus on this week%' or u.content ilike 'Which of our 10 existing leads%' or u.content ilike 'How many credits do we have left%')
 order by m.created_at;

\echo '== nothing paid ran in the window (all counts must be 0; model calls are reported separately) =='
with w as (select case when :since = 'now' then now() - interval '3 hours' else (:since)::timestamptz end as since)
select (select count(*) from lead_execution_calls where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
          and started_at >= (select since from w) and record_kind <> 'model_call') provider_calls,
       (select count(*) from lisa_scan_runs where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and started_at >= (select since from w)) lisa_scan_runs,
       (select count(*) from lead_execution_calls where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
          and started_at >= (select since from w) and stage = 'commercial_assessment') commercial_assessments;

rollback;
