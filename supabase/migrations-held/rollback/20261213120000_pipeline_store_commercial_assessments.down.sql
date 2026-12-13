-- Rollback of 20261213120000_pipeline_store_commercial_assessments.sql.
--
-- Run ONLY after every deployed function has been rolled back to code that does not call
-- pipeline_patch or the commercial_assessment_* RPCs (a call to a dropped function fails).
--
-- Drops the RPCs, the triggers and their function, the field-owner registry, commercial_assessments (advisory, derived rows:
-- they can be recomputed) and the pipeline_versions columns. Ledger rows in lead_execution_calls
-- (stage 'commercial_assessment') are KEPT: they are the spend record. The
-- raw.agentory_pipeline.commercial_assessment_ref keys are left in place (old code ignores them);
-- strip them with the optional statement at the end after review.

drop function if exists public.commercial_assessment_complete(uuid, uuid, text, text, jsonb, text, timestamptz, timestamptz);
drop function if exists public.commercial_assessment_fail_call(uuid, uuid, text, text, boolean, timestamptz);
drop function if exists public.commercial_assessment_record_response(uuid, uuid, text, jsonb, numeric, jsonb, timestamptz);
drop function if exists public.commercial_assessment_claim(uuid, uuid, text, text, integer, numeric, jsonb, jsonb, timestamptz);
drop function if exists public.commercial_assessment_spend(uuid, timestamptz, text);
drop table if exists public.commercial_assessments;

drop function if exists public.pipeline_patch(text, uuid, uuid, text, jsonb, jsonb, jsonb, jsonb);
drop trigger if exists accounts_pipeline_versions on public.accounts;
drop trigger if exists lead_candidates_pipeline_versions on public.lead_candidates;
drop function if exists public.pipeline_versions_bump();
drop table if exists public.pipeline_field_owners;
alter table public.accounts drop column if exists pipeline_versions;
alter table public.lead_candidates drop column if exists pipeline_versions;

-- Optional, after review:
-- update public.accounts set raw = raw #- '{agentory_pipeline,commercial_assessment_ref}'
--   where raw -> 'agentory_pipeline' ? 'commercial_assessment_ref';
