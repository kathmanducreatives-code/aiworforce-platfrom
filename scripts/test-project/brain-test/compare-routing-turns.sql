-- READ-ONLY. Brain TEST (jekgwafobrzamoupehnn). Compares how pilot-chat routed the latest
-- Northwind "Find 5 US manufacturing companies ..." turns (short prompt → mission card,
-- long prompt → previous-result clarification). No writes.
--   scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X \
--     -f scripts/test-project/brain-test/compare-routing-turns.sql
\pset pager off
\x on
-- 1. The routing decision per turn (written by pilot-chat for both the ask and the proceed paths).
select created_at, source, left(utterance_redacted, 220) as utterance, objective, confidence,
       metadata->>'route'            as route,
       metadata->>'route_reason'     as route_reason,
       metadata->>'policy_decision'  as policy_decision,
       metadata->>'consequence'      as consequence,
       metadata->'references'        as references,      -- value / cardinality / target / bound
       metadata->'failures'          as failures,
       metadata->'blocking_fields'   as blocking_fields,
       metadata->'parts'             as parts,
       metadata->>'repaired'         as repaired,
       metadata->>'binding'          as binding
from public.request_understanding_log
where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
  and utterance_redacted ilike '%manufacturing compan%'
  and created_at > now() - interval '3 days'
order by created_at desc
limit 12;

-- 2. The assistant replies to those turns, and what pilot-chat attached to them.
select m.created_at, left(m.content, 160) as reply,
       m.metadata->'chat_brain'->>'route'           as route,
       m.metadata->'chat_brain'->>'reason'          as reason,
       m.metadata->'chat_brain'->>'policy_decision' as policy_decision,
       m.metadata->'chat_brain'->'references'       as references,
       m.metadata->'chat_brain'->>'candidates'      as prior_candidates,
       m.metadata->'chat_brain'->>'source_message_id' as prior_result_msg
from public.messages m
join public.conversations c on c.id = m.conversation_id
where c.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
  and m.role = 'assistant'
  and m.created_at > now() - interval '3 days'
  and m.conversation_id in (
    select conversation_id from public.messages
    where role = 'user' and content ilike '%manufacturing compan%' and created_at > now() - interval '3 days')
order by m.created_at desc
limit 12;
