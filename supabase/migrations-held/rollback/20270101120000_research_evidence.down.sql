-- Rollback of 20270101120000_research_evidence.sql. Deletes the stored evidence. Purchases, signals, leads and the
-- Company Brain are in other tables and are not touched. Switch SHARED_RESEARCH_ENABLED off first.
drop function if exists public.research_evidence_purge(uuid, text, text, text);
drop function if exists public.research_evidence_dispute(uuid, text, uuid, text);
drop function if exists public.research_evidence_write(jsonb);
drop function if exists public.research_evidence_read(uuid, text[]);
drop table if exists public.research_evidence;
