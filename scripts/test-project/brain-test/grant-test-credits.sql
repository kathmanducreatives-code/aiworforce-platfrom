-- GUARDED TEST-ONLY CREDIT GRANT — Brain TEST (jekgwafobrzamoupehnn) ONLY. PREPARED, NOT APPLIED.
-- Needs the owner's approval before it is run. Never run on production or ATLAS TEST.
--
-- Why: orchestrate's credit start gate refuses a mission that buys provider data when the
-- workspace holds no credits ("This workspace doesn't have credits yet…"). That blocks the
-- dashboard's "Run first workflow" and chat workflows on Brain TEST. ATLAS strategy discovery
-- does NOT use these credits (it is capped by its own approved LeadOcean record limit).
--
-- What it does, in ONE transaction, idempotently (key brain-test-integration-grant-2026-11-28):
--   * refuses unless the workspace exists and is named as expected;
--   * refuses a grant above 10 credits, or a workspace that already holds credits (no top-ups);
--   * inserts the balance row (or raises 0 → amount) and ONE audit row in credit_transactions
--     (kind 'grant', status 'granted', reason naming this integration test).
-- Re-running it changes nothing (the idempotency key is unique per workspace).
--
-- Run (after approval) through the Keychain-scoped access, from the repo root:
--   scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 \
--     -v ws=<northwind-workspace-uuid> -v ws_name='Northwind Field Services' -v amount=10 \
--     -f scripts/test-project/brain-test/grant-test-credits.sql
--   (with AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf, as brain-test does)
-- Undo: delete the credit_transactions row with that idempotency key and set the balance back to 0.
\set ON_ERROR_STOP on
begin;
select set_config('grant.ws', :'ws', true), set_config('grant.name', :'ws_name', true), set_config('grant.amount', :'amount', true);
do $grant$
declare
  ws uuid := current_setting('grant.ws')::uuid;
  want_name text := current_setting('grant.name');
  amount integer := current_setting('grant.amount')::integer;
  key constant text := 'brain-test-integration-grant-2026-11-28';
  have integer;
begin
  if amount < 1 or amount > 10 then raise exception 'refusing: a test grant is 1–10 credits (got %)', amount; end if;
  if not exists (select 1 from public.workspaces where id = ws and name = want_name) then
    raise exception 'refusing: workspace % named "%" does not exist here', ws, want_name;
  end if;
  if exists (select 1 from public.credit_transactions where workspace_id = ws and idempotency_key = key) then
    raise notice 'already granted (idempotency key %); nothing changed', key; return;
  end if;
  select balance_credits into have from public.workspace_credit_balances where workspace_id = ws;
  if coalesce(have, 0) > 0 then raise exception 'refusing: the workspace already holds % credits (no top-ups)', have; end if;
  insert into public.workspace_credit_balances (workspace_id, balance_credits, reserved_credits)
    values (ws, amount, 0)
    on conflict (workspace_id) do update set balance_credits = excluded.balance_credits, updated_at = now();
  insert into public.credit_transactions (workspace_id, idempotency_key, kind, status, estimated_credits, actual_credits, reason, finalized_at)
    values (ws, key, 'grant', 'granted', amount, amount, 'Brain TEST integration test grant (Company Brain V2 + ATLAS V5), owner-approved', now());
  raise notice 'granted % test credits to %', amount, ws;
end
$grant$;
commit;
