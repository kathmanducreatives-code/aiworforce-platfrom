#!/usr/bin/env bash
# OFFLINE SELF-TEST for install-atlas-v5.sh (LeadOcean-only profile). Never touches a hosted
# project: psql, pg_dump and supabase are fakes on PATH that record every call; node is real
# (the function bundler runs for real, nothing is uploaded).
#
#   scripts/test-project/brain-test/install-atlas-v5.selftest.sh [--no-bundle]
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; SCRIPT="$here/install-atlas-v5.sh"
REF=jekgwafobrzamoupehnn; WS=11111111-2222-4333-8444-555555555555
T="$(mktemp -d "${TMPDIR:-/tmp}/atlas-v5-selftest.XXXXXX")"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"; LOG="$T/calls.log"
cat > "$T/bin/psql" <<'EOF'
#!/usr/bin/env bash
echo "psql $*" >> "$FAKE_LOG"
for a in "$@"; do case "$a" in *.sql) exit 0 ;; esac; done
echo 1
EOF
cat > "$T/bin/pg_dump" <<'EOF'
#!/usr/bin/env bash
echo "pg_dump $*" >> "$FAKE_LOG"
while [ $# -gt 0 ]; do [ "$1" = -f ] && { echo "-- schema" > "$2"; }; shift; done
EOF
cat > "$T/bin/supabase" <<'EOF'
#!/usr/bin/env bash
echo "supabase $*" >> "$FAKE_LOG"
case "$1 $2" in
  "projects list") echo "  | jekgwafobrzamoupehnn | Brain TEST" ;;
  "secrets list") printf '  NAME | DIGEST\n  -----|-------\n'; for n in $FAKE_SECRETS; do echo "  $n | x"; done ;;
esac
exit 0
EOF
chmod +x "$T/bin/"*
[ "${1:-}" = --no-bundle ] && { printf 'brain_test_deploy_functions() { echo "supabase functions deploy (stub) $*" >> "$FAKE_LOG"; }\n' > "$T/deploy-stub.sh"; }

pass=0; fail=0
ok() { echo "PASS  $1"; pass=$((pass+1)); }
ko() { echo "FAIL  $1"; fail=$((fail+1)); }
run() { # run <secrets> <args...>; stdout+stderr → $T/out, calls → $LOG
  : > "$LOG"; local secrets="$1"; shift
  PATH="$T/bin:$PATH" FAKE_LOG="$LOG" FAKE_SECRETS="$secrets" TMPDIR="$T" \
    TEST_DB_URL="${DB_URL:-postgresql://postgres.$REF@pooler.example:5432/postgres}" PGPASSFILE="$T/pgpass" SUPABASE_ACCESS_TOKEN=fake \
    bash "$SCRIPT" "$@" > "$T/out" 2>&1
}
mutated() { grep -Eq '^psql .*\.sql|^supabase secrets set|^supabase functions deploy' "$LOG"; }

# Bundling is real unless --no-bundle: swap in the stub by shadowing the sourced helper.
if [ -f "$T/deploy-stub.sh" ]; then
  cp "$SCRIPT" "$T/install.sh"; sed -i.bak "s#\. \"\$root/scripts/test-project/brain-test/deploy-functions.sh\"#. \"$T/deploy-stub.sh\"#" "$T/install.sh"
  sed -i.bak "s#^root=.*#root=\"$(cd "$here/../../.." && pwd)\"; held=\"\$root/supabase/migrations-held\"#" "$T/install.sh"; SCRIPT="$T/install.sh"
fi

run "" --workspace "$WS"
[ $? = 0 ] && [ ! -s "$LOG" ] && grep -q "LeadOcean only" "$T/out" && ok "dry run: prints the plan, calls nothing" || ko "dry run"
grep -q "PROVIDER_APIFY" "$T/out" && ko "dry run names no Apify flag to set" || ok "dry run names no Apify flag to set"

run "" --workspace not-a-uuid --execute --confirm $REF
[ $? != 0 ] && [ ! -s "$LOG" ] && ok "a bad workspace id is refused before anything" || ko "bad workspace id"

run "" --workspace "$WS" --execute
[ $? != 0 ] && ! mutated && grep -q "needs --confirm" "$T/out" && ok "--execute without --confirm is refused" || ko "--execute without --confirm"

DB_URL="postgresql://postgres.otherprojectref@pooler.example:5432/postgres" run "" --workspace "$WS" --execute --confirm $REF
[ $? != 0 ] && ! mutated && ok "a database URL for another project is refused" || ko "other project URL"

for bad in APIFY_API_TOKEN PROVIDER_APIFY_DISCOVERY_ENABLED LEAD_PIPELINE_COMPANY_SEARCH PROVIDER_APOLLO_ENABLED LEAD_PIPELINE_PHONES_ENABLED; do
  run "SUPABASE_URL $bad" --workspace "$WS" --execute --confirm $REF
  [ $? != 0 ] && ! mutated && grep -q "$bad" "$T/out" && ok "preflight refuses with $bad set, before any change" || ko "preflight with $bad"
done

run "SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY" --workspace "$WS" --execute --confirm $REF
code=$?
set_line="$(grep '^supabase secrets set' "$LOG")"
[ $code = 0 ] && ok "execute (stand-ins): completes" || { ko "execute completes"; sed 's/^/    /' "$T/out"; }
for f in LEAD_PIPELINE_ENABLED=true "LEAD_PIPELINE_WORKSPACES=$WS" PROVIDER_DISCOVERY_ENABLED=true "PROVIDER_DISCOVERY_WORKSPACES=$WS" PROVIDER_LEADOCEAN_ENABLED=true AGENTORY_MISSION_CONTRACT_V4=enabled; do
  echo "$set_line" | grep -qE -- "( )$f( |$)" && ok "sets $f" || ko "sets $f"
done
echo "$set_line" | grep -Eq "APIFY|APOLLO|PHONES|SIGNALS|EVIDENCE_CACHE|COMPANY_SEARCH" && ko "sets no Apify/Apollo/phones/signals/cache flag" || ok "sets no Apify/Apollo/phones/signals/cache flag"
echo "$set_line" | grep -q LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED && ko "terms flag only on the owner's statement" || ok "terms flag only on the owner's statement"
echo "$set_line" | grep -q "=enabled .*_ENABLED=enabled\|LEAD_PIPELINE_ENABLED=enabled\|PROVIDER_DISCOVERY_ENABLED=enabled" && ko "boolean switches use a value they read as on" || ok "boolean switches use a value they read as on"
[ "$(grep -c '^pg_dump' "$LOG")" = 2 ] && grep -q "^pg_dump .*--data-only.*-t public.company_brain_memory.*-t public.lead_candidates" "$LOG" \
  && ok "backup covers workspace DATA (Brain, memory, leads), not only the schema" || ko "data backup"
grep -q "supabase_vault" "$LOG" && ok "preflight checks Supabase Vault (provider key storage)" || ko "vault preflight"
order="$(grep -Eo '^(pg_dump|psql .*-f [^ ]*\.sql|supabase functions deploy [a-z-]*|supabase functions deploy \(stub\)|supabase secrets set)' "$LOG" | sed -E 's#psql .*/##; s#^(supabase functions deploy).*#\1#' | uniq | tr '\n' ',')"
[ "$order" = "pg_dump,20261027120000_provider_connections.sql,20261031120000_lead_pipeline_checkpoints.sql,20261108120000_lead_pipeline_one_lead_per_company.sql,supabase functions deploy,supabase secrets set," ] \
  && ok "order: backup → migrations → functions → flags" || ko "order was: $order"
grep -q "deploy.*--project-ref $REF\|deploy (stub) $REF" "$LOG" && ! grep -Eq "ohsdatpvfdjdemstoiuj|tlvnfrxzjhsjgdofwehb" "$LOG" && ok "every call names Brain TEST only" || ko "Brain TEST only"

run "SUPABASE_URL" --workspace "$WS" --execute --confirm $REF --leadocean-terms-confirmed
grep '^supabase secrets set' "$LOG" | grep -q " LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true" && ok "--leadocean-terms-confirmed sets the terms flag" || ko "terms flag with --leadocean-terms-confirmed"

echo "$pass passed, $fail failed"; [ $fail = 0 ]
