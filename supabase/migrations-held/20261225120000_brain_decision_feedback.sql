-- Company Brain · Strategic Intelligence F1 — DECISION FEEDBACK (held; NOT applied anywhere hosted).
--
-- A count is not a reason. Five rejected software companies in Austin with 40 employees do not say
-- whether industry, place or size mattered. This table records what the PERSON said, optionally:
-- reasons from a closed list, and a short note. Learning (brainStrategy/decisionLearning.ts) uses a
-- stated reason as evidence about that feature only, and infers patterns only from decisions nobody
-- explained. A note is never counted: only reasons a person picked are.
--
-- RULES
--   * Written ONLY through public.brain_decision_feedback_record (SECURITY DEFINER, service_role only),
--     which re-checks the caller's live session, membership and role ('edit') in the writing
--     transaction, like brain_decision_record. A viewer's feedback never teaches the Brain.
--   * Append-only. The LATEST feedback per decision is the one learning reads (a correction is a new
--     row, the earlier one stays as history). Members read their workspace's rows (RLS).
--   * Every decision referenced must belong to the same workspace (composite foreign key).
--   * Reasons: a closed list (mirrors FEEDBACK_REASONS + RECORD_REASONS), at most 4, and each must fit
--     the decision's outcome ("right industry" cannot explain a rejection).
--   * Note: at most 280 characters, never contact data (emails, phone numbers are refused).
--   * Idempotent per (workspace_id, idempotency_key).
--   * Nothing here is knowledge. Learned patterns become PROPOSALS that a person approves.
--
-- DEPENDS ON: 20261224120000_brain_decision_events.sql (held; apply both together).
-- ROLLBACK: rollback/20261225120000_brain_decision_feedback.down.sql

-- The composite key the foreign key below needs ((workspace_id, id) is unique because id is).
create unique index if not exists brain_decision_events_ws_id on public.brain_decision_events (workspace_id, id);

create table if not exists public.brain_decision_feedback (
  id                 uuid primary key default gen_random_uuid(),
  workspace_id       uuid not null references public.workspaces(id) on delete cascade,
  decision_event_id  uuid not null,
  reasons            text[] not null default '{}'::text[],
  note               text,
  given_by           uuid not null,
  given_at           timestamptz not null default now(),
  via                text not null,
  idempotency_key    text not null,
  constraint bdf_decision_same_workspace foreign key (workspace_id, decision_event_id)
    references public.brain_decision_events (workspace_id, id) on delete cascade,
  constraint bdf_reasons_closed check (
    cardinality(reasons) <= 4 and reasons <@ array['wrong_industry', 'right_industry', 'wrong_location', 'right_location', 'too_small', 'too_large', 'wrong_size', 'right_size', 'wrong_trigger', 'strong_trigger', 'wrong_buyer', 'right_buyer', 'no_trigger', 'stale_trigger', 'poor_product_fit', 'strong_product_fit', 'not_now', 'other', 'duplicate', 'bad_data', 'wrong_contact', 'already_customer', 'already_contacted', 'test']::text[]),
  constraint bdf_note_shape check (note is null or char_length(note) between 1 and 280),
  constraint bdf_not_empty check (cardinality(reasons) > 0 or note is not null),
  constraint bdf_via_valid check (via in ('at_decision', 'later', 'question_answer')),
  constraint bdf_idempotency_shape check (length(idempotency_key) between 8 and 250),
  constraint bdf_idempotent unique (workspace_id, idempotency_key)
);
create index if not exists brain_decision_feedback_ws_decision on public.brain_decision_feedback (workspace_id, decision_event_id, given_at desc);

alter table public.brain_decision_feedback enable row level security;
revoke all on public.brain_decision_feedback from public, anon, authenticated, service_role;
grant select on public.brain_decision_feedback to authenticated, service_role;
drop policy if exists brain_decision_feedback_member_read on public.brain_decision_feedback;
create policy brain_decision_feedback_member_read on public.brain_decision_feedback
  for select to authenticated using (public.has_workspace_access(auth.uid(), workspace_id));

-- ─────────────────────────────────────────────────────────── the one writer
-- p_payload: { decision_event_ids: uuid[] (1..20), reasons: text[], note: text|null, via: text }
-- One row per decision (a question's answer covers several). Returns {outcome, ids?, replayed?, reason?}:
--   ok | invalid | not_found | session_invalid | not_member | forbidden_role
create or replace function public.brain_decision_feedback_record(
  p_workspace_id uuid,
  p_actor_id uuid,
  p_session_id uuid,
  p_payload jsonb,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_auth text;
  v_ids uuid[];
  v_reasons text[];
  v_note text := nullif(btrim(coalesce(p_payload->>'note', '')), '');
  v_via text := lower(btrim(coalesce(p_payload->>'via', '')));
  v_found integer;
  v_out uuid[] := '{}';
  v_id uuid;
  v_event record;
  v_n integer := 0;
begin
  if p_workspace_id is null or not exists (select 1 from public.workspaces w where w.id = p_workspace_id) then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'unknown workspace');
  end if;
  v_auth := public.company_brain_memory_authorize(p_workspace_id, p_actor_id, p_session_id, 'edit');
  if v_auth <> 'ok' then
    return jsonb_build_object('outcome', v_auth);
  end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 200 then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'idempotency key required');
  end if;
  if jsonb_typeof(p_payload->'decision_event_ids') <> 'array' or jsonb_typeof(coalesce(p_payload->'reasons', '[]'::jsonb)) <> 'array' then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'malformed feedback');
  end if;
  begin
    select array_agg(distinct x::uuid) into v_ids from jsonb_array_elements_text(p_payload->'decision_event_ids') x;
  exception when invalid_text_representation then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'decision ids must be uuids');
  end;
  select coalesce(array_agg(distinct lower(btrim(x))), '{}') into v_reasons
    from jsonb_array_elements_text(coalesce(p_payload->'reasons', '[]'::jsonb)) x where btrim(x) <> '';
  if v_ids is null or cardinality(v_ids) not between 1 and 20
     or cardinality(v_reasons) > 4
     or not (v_reasons <@ array['wrong_industry', 'right_industry', 'wrong_location', 'right_location', 'too_small', 'too_large', 'wrong_size', 'right_size', 'wrong_trigger', 'strong_trigger', 'wrong_buyer', 'right_buyer', 'no_trigger', 'stale_trigger', 'poor_product_fit', 'strong_product_fit', 'not_now', 'other', 'duplicate', 'bad_data', 'wrong_contact', 'already_customer', 'already_contacted', 'test']::text[])
     or v_via not in ('at_decision', 'later', 'question_answer')
     or (cardinality(v_reasons) = 0 and v_note is null)
     or (v_note is not null and char_length(v_note) > 280) then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'malformed feedback');
  end if;
  -- Contact data never enters the Brain (mirrors lisa/persistence.ts containsContactData, conservatively).
  if v_note is not null and (v_note ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}'
     or v_note ~ '(\+\d{1,3}[\s.-]?)?(\(\d{2,4}\)[\s.-]?|\d{2,4}[\s.-])\d{3,4}[\s.-]\d{3,5}'
     or v_note ~ '\+\d{9,14}') then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'a note cannot contain contact details');
  end if;

  select count(*) into v_found from public.brain_decision_events e where e.workspace_id = p_workspace_id and e.id = any(v_ids);
  if v_found <> cardinality(v_ids) then
    return jsonb_build_object('outcome', 'not_found', 'reason', 'no such decision in this workspace');
  end if;
  -- Each reason must be able to explain each decision's outcome.
  if exists (
    select 1 from public.brain_decision_events e, unnest(v_reasons) r
     where e.workspace_id = p_workspace_id and e.id = any(v_ids)
       and ((e.outcome = 'rejected' and r in ('right_industry', 'right_location', 'right_size', 'strong_trigger', 'right_buyer', 'strong_product_fit'))
         or (e.outcome = 'accepted' and r in ('wrong_industry', 'wrong_location', 'too_small', 'too_large', 'wrong_size', 'wrong_trigger', 'wrong_buyer', 'no_trigger', 'stale_trigger', 'poor_product_fit', 'not_now')))
  ) then
    return jsonb_build_object('outcome', 'invalid', 'reason', 'a reason does not fit that decision');
  end if;

  if exists (select 1 from public.brain_decision_feedback f where f.workspace_id = p_workspace_id and left(f.idempotency_key, length(p_idempotency_key) + 1) = p_idempotency_key || ':') then
    select array_agg(f.id order by f.idempotency_key) into v_out from public.brain_decision_feedback f
     where f.workspace_id = p_workspace_id and left(f.idempotency_key, length(p_idempotency_key) + 1) = p_idempotency_key || ':';
    return jsonb_build_object('outcome', 'ok', 'ids', to_jsonb(v_out), 'replayed', true);
  end if;
  for v_event in select e.id from public.brain_decision_events e where e.workspace_id = p_workspace_id and e.id = any(v_ids) order by e.id loop
    v_n := v_n + 1;
    insert into public.brain_decision_feedback (workspace_id, decision_event_id, reasons, note, given_by, via, idempotency_key)
    values (p_workspace_id, v_event.id, v_reasons, v_note, p_actor_id, v_via, p_idempotency_key || ':' || lpad(v_n::text, 2, '0'))
    returning id into v_id;
    v_out := v_out || v_id;
  end loop;
  return jsonb_build_object('outcome', 'ok', 'ids', to_jsonb(v_out), 'replayed', false);
end;
$$;
revoke all on function public.brain_decision_feedback_record(uuid, uuid, uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.brain_decision_feedback_record(uuid, uuid, uuid, jsonb, text) to service_role;
-- Retention follows the decision (on delete cascade): brain_decision_events_prune removes both.
