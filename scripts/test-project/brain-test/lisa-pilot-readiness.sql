-- READ-ONLY. Brain TEST (jekgwafobrzamoupehnn). Northwind LISA pilot readiness: the exact workspace
-- name (the top-up guard needs it), the credit balance, and every grant ever made. No writes.
--   cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf \
--     scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X \
--     -f scripts/test-project/brain-test/lisa-pilot-readiness.sql
\pset pager off
select id, name as exact_workspace_name from public.workspaces
 where id in ('b808bdab-224a-4dff-84e1-35273cd2b2d7', '88def1a7-a9b8-4445-9ea1-f42aece359bb');
select workspace_id, balance_credits, reserved_credits, balance_credits - reserved_credits as available
  from public.workspace_credit_balances
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7';
select created_at, idempotency_key, kind, status, estimated_credits, actual_credits, left(reason, 80) as reason
  from public.credit_transactions
 where workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7' and kind = 'grant'
 order by created_at desc limit 10;
