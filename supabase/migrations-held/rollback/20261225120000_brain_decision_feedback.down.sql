-- Rollback for 20261225120000_brain_decision_feedback.sql (held). Drops decision feedback only;
-- decision events and any learned proposals are NOT touched.
drop function if exists public.brain_decision_feedback_record(uuid, uuid, uuid, jsonb, text);
drop table if exists public.brain_decision_feedback;
drop index if exists public.brain_decision_events_ws_id;
