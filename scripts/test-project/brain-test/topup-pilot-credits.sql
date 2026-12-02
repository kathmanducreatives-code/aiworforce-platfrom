-- GUARDED PILOT TOP-UP — Brain TEST (jekgwafobrzamoupehnn) ONLY. PREPARED, NOT APPLIED.
-- Needs the owner's approval before it is run. Never run on production.
--
-- Why: the Northwind Firecrawl pilot reserves 1 execution credit per LISA search (5 searches = 5
-- credits). grant-test-credits.sql cannot help once Northwind was granted before (its key is used)
-- or still holds 1–4 credits (it refuses top-ups). This script tops the balance UP TO a target.
--
-- Guards, in ONE transaction:
--   * refuses unless the workspace exists AND is named as expected;
--   * target is 5–10; refuses if the balance is already >= 5 (nothing needed);
--   * raises the balance to the target (never above 10) and writes ONE audit row in
--     credit_transactions (kind 'grant', idempotency key brain-test-northwind-pilot-2026-12-03);
--   * re-running changes nothing (the key is unique per workspace).
--
-- Run (after approval), from the repo root:
--   scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 \
--     -v ws=b808bdab-224a-4dff-84e1-35273cd2b2d7 -v ws_name='<exact Northwind workspace name>' -v target=10 \
--     -f scripts/test-project/brain-test/topup-pilot-credits.sql
--   (with AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf, as brain-test does)
-- Undo: delete the credit_transactions row with that key and set balance_credits back to the
-- value printed in the notice.
\set ON_ERROR_STOP on
begin;
select set_config('topup.ws', :'ws', true), set_config('topup.name', :'ws_name', true), set_config('topup.target', :'target', true);
do $topup$
declare
  ws uuid := current_setting('topup.ws')::uuid;
  want_name text := current_setting('topup.name');
  target integer := current_setting('topup.target')::integer;
  key constant text := 'brain-test-northwind-pilot-2026-12-03';
  have integer;
begin
  if target < 5 or target > 10 then raise exception 'refusing: the pilot target is 5–10 credits (got %)', target; end if;
  if not exists (select 1 from public.workspaces where id = ws and name = want_name) then
    raise exception 'refusing: workspace % named "%" does not exist here', ws, want_name;
  end if;
  if exists (select 1 from public.credit_transactions where workspace_id = ws and idempotency_key = key) then
    raise notice 'already topped up (idempotency key %); nothing changed', key; return;
  end if;
  select balance_credits into have from public.workspace_credit_balances where workspace_id = ws;
  have := coalesce(have, 0);
  if have >= 5 then raise notice 'balance is % (>= 5): no top-up needed; nothing changed', have; return; end if;
  insert into public.workspace_credit_balances (workspace_id, balance_credits, reserved_credits)
    values (ws, target, 0)
    on conflict (workspace_id) do update set balance_credits = excluded.balance_credits, updated_at = now();
  insert into public.credit_transactions (workspace_id, idempotency_key, kind, status, estimated_credits, actual_credits, reason, finalized_at)
    values (ws, key, 'grant', 'granted', target - have, target - have,
      format('Brain TEST Northwind pilot top-up %s -> %s, owner-approved', have, target), now());
  raise notice 'topped up % from % to % credits', ws, have, target;
end
$topup$;
commit;
