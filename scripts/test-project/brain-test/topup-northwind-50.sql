-- GUARDED ONE-TIME TOP-UP TO 50 INTERNAL TEST CREDITS — Brain TEST (jekgwafobrzamoupehnn), Northwind ONLY.
-- Owner-approved 2026-12-03 for real-provider testing. Never run on production.
--
-- Credits only. Provider caps are untouched (LISA_RUN_MAX_USD=1.00, 12 requests, 30 candidates, and
-- LeadOcean's own record limit); no function, secret or monitoring setting is changed.
--
-- Guards, in ONE transaction:
--   * the workspace is hard-wired to Northwind (b808bdab-…); it must exist AND carry the given name;
--   * refuses if the balance is already >= 50;
--   * raises balance_credits to exactly 50 (reserved credits untouched) and writes ONE audit row in
--     credit_transactions (kind 'grant', key brain-test-northwind-real-provider-50-2026-12-03);
--   * re-running changes nothing (the key is unique per workspace).
--
-- Run, from the repo root:
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v ws_name='<exact Northwind workspace name>' \
--     -f scripts/test-project/brain-test/topup-northwind-50.sql
-- Undo: delete the credit_transactions row with that key; set balance_credits back to the value in the notice.
\set ON_ERROR_STOP on
begin;
select set_config('topup.name', :'ws_name', true);
do $topup$
declare
  ws constant uuid := 'b808bdab-224a-4dff-84e1-35273cd2b2d7';
  want_name text := current_setting('topup.name');
  target constant integer := 50;
  key constant text := 'brain-test-northwind-real-provider-50-2026-12-03';
  have integer;
begin
  if not exists (select 1 from public.workspaces where id = ws and name = want_name) then
    raise exception 'refusing: Northwind % is not named "%" here (wrong project or name)', ws, want_name;
  end if;
  if exists (select 1 from public.credit_transactions where workspace_id = ws and idempotency_key = key) then
    raise notice 'already topped up (idempotency key %); nothing changed', key; return;
  end if;
  select balance_credits into have from public.workspace_credit_balances where workspace_id = ws for update;
  have := coalesce(have, 0);
  if have >= target then raise notice 'balance is % (>= %): nothing changed', have, target; return; end if;
  insert into public.workspace_credit_balances (workspace_id, balance_credits, reserved_credits)
    values (ws, target, 0)
    on conflict (workspace_id) do update set balance_credits = excluded.balance_credits, updated_at = now();
  insert into public.credit_transactions (workspace_id, idempotency_key, kind, status, estimated_credits, actual_credits, reason, finalized_at)
    values (ws, key, 'grant', 'granted', target - have, target - have,
      format('Brain TEST Northwind real-provider testing top-up %s -> %s, owner-approved', have, target), now());
  raise notice 'topped up Northwind from % to % credits (+%)', have, target, target - have;
end
$topup$;
commit;
