-- Rollback for 20261224120000_brain_decision_events.sql (held). Drops the decision-event store.
-- Learned proposals already submitted live in company_brain_memory_proposals and are NOT touched.
drop function if exists public.brain_decision_events_prune(interval);
drop function if exists public.brain_decision_record(uuid, uuid, uuid, jsonb, text);
drop table if exists public.brain_decision_events;
