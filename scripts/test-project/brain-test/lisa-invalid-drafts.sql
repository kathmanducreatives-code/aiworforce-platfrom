-- LISA P0: identify (and, only when explicitly asked, reject) the DRAFT monitoring plans that were
-- saved before the instruction contract and contradict the request that created them.
-- Brain TEST (jekgwafobrzamoupehnn), Northwind workspace only. NEVER production.
--
-- DEFAULT = READ-ONLY. It lists candidate drafts and why each is invalid, then rolls back.
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/lisa-invalid-drafts.sql
--
-- REJECT (NOT APPROVED YET — run only after written approval, with the two ids the read-only run printed):
--   ... psql ... -v reject_ids="'<uuid-1>','<uuid-2>'" -v confirm=REJECT_2 -f scripts/test-project/brain-test/lisa-invalid-drafts.sql
-- The reject step changes ONLY rows that are all of: in this workspace, among the given ids, still
-- status 'draft', never approved, and unstamped (no target.scope.instructions_version). It sets
-- status 'rejected' — the same end state as the Reject button (monitoring_plan_decide 'reject'),
-- which is the preferred way: Signals → Monitoring plans → Reject on each of the two drafts.
-- It refuses (and rolls back) unless exactly 2 rows match. Approved, active, paused, rejected or
-- stamped plans, and every other workspace, are never touched. Rows are not deleted: the history stays.
\set ON_ERROR_STOP on
\if :{?confirm}
\else
  \set confirm none
\endif
\if :{?reject_ids}
\else
  \set reject_ids '''00000000-0000-0000-0000-000000000000'''
\endif

select (:'confirm' = 'REJECT_2') as do_reject \gset
begin;
\if :do_reject
\else
  set transaction read only;
\endif

\echo '== candidate drafts: unstamped LISA drafts in Northwind, with what contradicts the request =='
select p.id, p.created_at, p.status, p.title, p.signal_categories,
       (p.estimated_usage->>'max_searches_per_scan')::int searches,
       p.target->'scope'->'facility_types' facility_types,
       p.target->'scope'->>'instructions_version' instructions_version,
       array_remove(array[
         case when p.target->'scope'->>'instructions_version' is null then 'drafted before the instruction contract' end,
         case when p.signal_categories && array['hiring','technology']::text[] then 'watches hiring/technology' end,
         case when coalesce((p.estimated_usage->>'max_searches_per_scan')::int, 0) > 3 then 'more than 3 searches' end,
         case when p.target->'scope'->'facility_types' ? 'distribution_center' then 'distribution sites in scope' end
       ], null) why_invalid,
       p.source_ref
  from monitoring_plans p
 where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
   and p.status = 'draft'
   and p.approved_by is null
   and p.target->'scope'->>'instructions_version' is null
 order by p.created_at desc
 limit 10;

\if :do_reject
  \echo '== REJECT: exactly the two given unstamped drafts =='
  create temp table _lisa_reject on commit drop as
    select p.id from monitoring_plans p
     where p.workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'
       and p.id::text in (:reject_ids)
       and p.status = 'draft' and p.approved_by is null
       and p.target->'scope'->>'instructions_version' is null;
  do $$ begin
    if (select count(*) from _lisa_reject) <> 2 then
      raise exception 'refused: % matching drafts, expected exactly 2 — nothing changed', (select count(*) from _lisa_reject);
    end if;
  end $$;
  update monitoring_plans p set status = 'rejected', updated_at = now()
   where p.id in (select id from _lisa_reject)
  returning p.id, p.status, p.title;
  commit;
\else
  rollback;
\endif
