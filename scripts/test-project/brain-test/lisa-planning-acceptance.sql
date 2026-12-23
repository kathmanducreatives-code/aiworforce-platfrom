-- READ-ONLY. LISA planning tests 1–6 acceptance on Brain TEST — now graded by routing-acceptance.sql.
-- Routing correction round 2 (2026-12-18) replaced this script's own prompt patterns, which missed
-- reworded and @-mentioned prompts (and read lisa_scan_runs.created_at, which does not exist), with the
-- single classification in routing-acceptance.sql. This file is kept so existing commands still work;
-- it runs the same report (families L1–L6, M6, S1, S2, S12, V, DM, SB; first attempt graded, retries
-- reported separately; NOT TESTED / NOT FOUND for missing turns). Read-only transaction, rolled back.
--   export SINCE="2026-12-18T14:15:13Z"
--   AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- \
--     bash -c 'psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v since="$SINCE" -f scripts/test-project/brain-test/lisa-planning-acceptance.sql'
\ir routing-acceptance.sql
