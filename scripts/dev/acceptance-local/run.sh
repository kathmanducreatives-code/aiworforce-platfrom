#!/usr/bin/env bash
# LOCAL ACCEPTANCE: the real app, the unmodified lead-pipeline function, PostgREST and a throwaway
# Postgres built from the repository's schema. Providers are simulated; nothing hosted is reachable.
#   POSTGREST_BIN=… scripts/dev/acceptance-local/run.sh      → http://127.0.0.1:8110
# Sign in from the browser console (no password): see README.md. Ctrl-C removes everything.
set -euo pipefail
root="$(cd "$(dirname "$0")/../../.." && pwd)"; bin="${POSTGREST_BIN:-$(command -v postgrest)}"
UI="${ACCEPTANCE_UI_PORT:-8110}"; PG=55470; REST=55471; export GATEWAY_PORT=55472 FUNCTION_PORT=55473 LC_ALL=C
export ACCEPTANCE_WORKSPACE=bbbbbbbb-0000-4000-8000-000000000001
tmp="$(mktemp -d)"; pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null || true; done; pg_ctl -D "$tmp/pg" -m fast stop >/dev/null 2>&1 || true; rm -rf "${tmp:?}"; }
trap cleanup EXIT INT TERM
initdb -D "$tmp/pg" -U postgres -A trust >/dev/null
pg_ctl -D "$tmp/pg" -o "-p $PG -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -l "$tmp/pg.log" -w start >/dev/null
db="postgres://postgres@127.0.0.1:$PG/postgres"; export PGOPTIONS="-c client_min_messages=error"
"$root/tests/db-contract/bootstrap.sh" "$db" >/dev/null
psql "$db" -Xq -c "drop view if exists vault.decrypted_secrets"
for f in tests/db-contract/provider-connections/vault_shim.sql supabase/migrations-held/20261027120000_provider_connections.sql supabase/migrations-held/20261031120000_lead_pipeline_checkpoints.sql; do
  psql "$db" -Xq -v ON_ERROR_STOP=1 --single-transaction -f "$root/$f" >/dev/null; done
secret="$(openssl rand -hex 32)"
PGRST_DB_URI="$db" PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$secret" PGRST_DB_MAX_ROWS=1000 PGRST_DB_EXTRA_SEARCH_PATH=public,extensions \
  PGRST_SERVER_HOST=127.0.0.1 PGRST_SERVER_PORT=$REST "$bin" >"$tmp/rest.log" 2>&1 & pids+=($!)
for _ in $(seq 60); do curl -fsS -o /dev/null "http://127.0.0.1:$REST/" 2>/dev/null && break; sleep 0.25; done
export DB_CONTRACT_REST_URL="http://127.0.0.1:$REST" DB_CONTRACT_JWT_SECRET="$secret" DB_CONTRACT_PG_URL="$db"
cd "$root"
deno run --node-modules-dir=none --no-check --allow-env --allow-read --allow-net=127.0.0.1 scripts/dev/acceptance-local/gateway.ts & pids+=($!)
service="$(deno eval --node-modules-dir=none --no-check 'import { mintJwt } from "./tests/db-contract/lib/harness.ts"; console.log(await mintJwt("service_role")); Deno.exit(0)')"
W=$ACCEPTANCE_WORKSPACE
env SUPABASE_URL="http://127.0.0.1:$GATEWAY_PORT" SUPABASE_ANON_KEY=local-anon SUPABASE_SERVICE_ROLE_KEY="$service" LEAD_PIPELINE_ENABLED=true LEAD_PIPELINE_WORKSPACES=$W \
  PROVIDER_DISCOVERY_ENABLED=true PROVIDER_DISCOVERY_WORKSPACES=$W PROVIDER_APIFY_DISCOVERY_ENABLED=true PROVIDER_LEADOCEAN_ENABLED=true LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true \
  AGENTORY_MISSION_CONTRACT_V4=enabled deno run --node-modules-dir=none --no-check --allow-env --allow-read --allow-net=127.0.0.1 scripts/dev/acceptance-local/function.ts & pids+=($!)
env VITE_SUPABASE_URL="http://127.0.0.1:$GATEWAY_PORT" VITE_SUPABASE_PUBLISHABLE_KEY=local-publishable VITE_SUPABASE_PROJECT_ID=local VITE_STRATEGY_DISCOVERY=true VITE_STRATEGY_DISCOVERY_MOCK= \
  npx vite --host 127.0.0.1 --port "$UI" --strictPort & pids+=($!)
wait
