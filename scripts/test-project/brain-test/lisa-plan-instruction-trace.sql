-- READ-ONLY. P0 trace for LISA monitoring drafts: what each recent draft saved, and what the turn that
-- created it understood and decided (Chat Brain parts → workforce decision → surface).
-- Brain TEST (jekgwafobrzamoupehnn) only. Nothing is written: read-only transaction, rolled back.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/lisa-plan-instruction-trace.sql
-- Note: drafts saved by 550d2e3 carry no trace on LISA's reply; a mission card does. From the
-- instruction-contract build on, LISA's reply carries it, with each part's qualifier STRUCTURE
-- (constraints: exclusion kinds, limits, "only"), the execution instructions and part_merges. The edge-function
-- logs also hold one "[pilot-chat][trace]" line per turn (Dashboard → Edge Functions → pilot-chat → Logs).
\set ON_ERROR_STOP on
begin transaction read only;

\echo '== the last 5 LISA drafts: categories, searches, reads, scope, exclusions =='
select p.id, p.created_at, p.title, p.signal_categories,
       p.estimated_usage->>'max_searches_per_scan' searches, p.estimated_usage->>'max_source_reads_per_scan' reads,
       p.frequency, p.target->'scope'->>'instructions_version' instructions_version, p.target->'scope' scope,
       p.constraints->'evidence_requirements' evidence, p.constraints->>'evidence_basis' evidence_basis, p.constraints->'respects_exclusions' brain_exclusions,
       p.constraints->'request_exclusions' request_exclusions, p.source_ref
  from monitoring_plans p
 where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
 order by p.created_at desc limit 5;

\echo '== for each draft: the user message, then every assistant reply of that turn with its routing trace =='
with plans as (
  select p.id plan_id, p.created_at, replace(p.source_ref, 'conversation:', '')::uuid conv
    from monitoring_plans p
   where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and p.source_ref like 'conversation:%'
   order by p.created_at desc limit 5)
select pl.plan_id, m.created_at, m.role, m.agent_slug, left(m.content, 400) content,
       m.metadata->'routing_trace'->'request'->'parts' understood_parts,
       m.metadata->'routing_trace'->'request'->'execution' execution,
       m.metadata->'routing_trace'->'part_merges' part_merges,
       m.metadata->'routing_trace'->'workforce' workforce_decision,
       m.metadata->'routing_trace'->'directives' directives,
       m.metadata->'workforce_mission'->'tasks' mission_tasks
  from plans pl
  join messages m on m.conversation_id = pl.conv
                 and m.created_at between pl.created_at - interval '3 minutes' and pl.created_at + interval '1 minute'
 order by pl.created_at desc, m.created_at;

rollback;
