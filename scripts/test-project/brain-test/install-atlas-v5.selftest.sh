#!/usr/bin/env bash
# OFFLINE SELF-TEST for install-atlas-v5.sh. Never touches a hosted project: psql, pg_dump and
# supabase are fakes on PATH that answer from a state file and record every call. The function
# deploy is a recording stub (ATLAS_DEPLOY_STUB): nothing is bundled or uploaded.
#
#   scripts/test-project/brain-test/install-atlas-v5.selftest.sh
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; SCRIPT="$here/install-atlas-v5.sh"
REF=jekgwafobrzamoupehnn
NW=b808bdab-224a-4dff-84e1-35273cd2b2d7   # Northwind Field Services (discovery)
LAB=88def1a7-a9b8-4445-9ea1-f42aece359bb  # LISA Fixture Lab (synthetic only)
T="$(mktemp -d "${TMPDIR:-/tmp}/atlas-v5-selftest.XXXXXX")"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"; LOG="$T/calls.log"; STATE="$T/state"

# Fake psql: answers by query pattern from $STATE (key=value lines); a -f migration "installs" it.
cat > "$T/bin/psql" <<'EOF'
#!/usr/bin/env bash
echo "psql $*" >> "$FAKE_LOG"
get() { grep -E "^$1=" "$FAKE_STATE" | tail -1 | cut -d= -f2-; }
set_() { echo "$1=$2" >> "$FAKE_STATE"; }
for a in "$@"; do case "$a" in
  *20261027120000_provider_connections.sql) set_ t_workspace_provider_connections 1; set_ t_provider_usage_ledger 1; set_ f_provider_usage_reserve 1; exit 0 ;;
  *20261031120000_lead_pipeline_checkpoints.sql) set_ t_lead_pipeline_checkpoints 1; exit 0 ;;
  *20261108120000_lead_pipeline_one_lead_per_company.sql) set_ i_lead_candidates_pipeline_account_uniq 1; set_ f_lead_pipeline_persist_lead 1; exit 0 ;;
esac; done
sql=""; while [ $# -gt 0 ]; do [ "$1" = -c ] && sql="$2"; shift; done
# A simulated pooler timeout on reads that name a given object.
fail="$(grep -E '^fail=' "$FAKE_STATE" | tail -1 | cut -d= -f2)"
[ -n "$fail" ] && case "$sql" in *"$fail"*) echo "psql: error: timeout expired" >&2; exit 2 ;; esac
val() { v="$(get "$1")"; echo "${v:-$2}"; }
case "$sql" in
  *"table_schema='cron'"*) val cron_table 0 ;;
  *"from cron.job"*) val cron_active 0 ;;
  *"column_name='active'"*) echo 1 ;;
  *"information_schema.tables where table_schema='public' and table_name='"*) t="$(echo "$sql" | sed -E "s/.*table_name='([a-z_]+)'.*/\1/")"; val "t_$t" 1 ;;
  *"pg_indexes"*) t="$(echo "$sql" | sed -E "s/.*indexname='([a-z_]+)'.*/\1/")"; val "i_$t" 1 ;;
  *"p.proname='"*) t="$(echo "$sql" | sed -E "s/.*p.proname='([a-z_]+)'.*/\1/")"; val "f_$t" 1 ;;
  *"pg_extension"*) val vault 1 ;;
  *"provision_workspace_for_user"*) echo 1 ;;
  *"current_database"*) echo postgres ;;
  *"server_version"*) echo "15.8" ;;
  *"select name from public.workspaces"*) echo "Workspace" ;;
  *"from public.workspaces where id"*) echo 1 ;;
  *"provider <> 'fixture'"*) echo 0 ;;
  *"string_agg"*) echo "none" ;;
  *"select count(*) from public."*) t="$(echo "$sql" | sed -E 's/.*from public\.([a-z_]+).*/\1/')"; val "n_$t" 3 ;;
  *) echo 1 ;;
esac
EOF
# Fake pg_dump: a data dump writes COPY blocks with the state's row counts (short_* writes fewer).
cat > "$T/bin/pg_dump" <<'EOF'
#!/usr/bin/env bash
echo "pg_dump $*" >> "$FAKE_LOG"
[ "${1:-}" = --version ] && { echo "pg_dump (PostgreSQL) 15.8"; exit 0; }
out=""; data=0; tables=""
while [ $# -gt 0 ]; do case "$1" in -f) out="$2"; shift ;; --data-only) data=1 ;; -t) tables="$tables ${2#public.}"; shift ;; esac; shift; done
: > "$out"
[ $data = 1 ] || { echo "-- schema" > "$out"; exit 0; }
for t in $tables; do
  n="$(grep -E "^n_$t=" "$FAKE_STATE" | tail -1 | cut -d= -f2)"; n="${n:-3}"
  short="$(grep -E "^short_$t=" "$FAKE_STATE" | tail -1 | cut -d= -f2)"; [ -n "$short" ] && n="$short"
  echo "COPY public.$t (id) FROM stdin;" >> "$out"; i=0; while [ $i -lt "$n" ]; do i=$((i+1)); echo "row$i" >> "$out"; done; echo '\.' >> "$out"
done
EOF
cat > "$T/bin/supabase" <<'EOF'
#!/usr/bin/env bash
echo "supabase $*" >> "$FAKE_LOG"
case "$1 $2" in
  "projects list") echo "  | org | $FAKE_REF | Brain TEST |" ;;
  "secrets list") printf '  NAME | DIGEST\n  -----|-------\n'; for n in $FAKE_SECRETS; do echo "  $n | x"; done ;;
  "functions list") printf '  ID | NAME | SLUG | STATUS | VERSION | UPDATED\n  ---\n  1 | lead-pipeline | lead-pipeline | ACTIVE | 3 | 2026-11-30\n' ;;
esac
exit 0
EOF
chmod +x "$T/bin/"*
printf 'brain_test_deploy_functions() { echo "supabase functions deploy (stub) $*" >> "$FAKE_LOG"; }\n' > "$T/deploy-stub.sh"

pass=0; fail=0
ok() { echo "PASS  $1"; pass=$((pass+1)); }
ko() { echo "FAIL  $1"; fail=$((fail+1)); sed 's/^/      /' "$T/out" | tail -6; }
fresh() { : > "$STATE"; for kv in "$@"; do echo "$kv" >> "$STATE"; done; }
MISSING="t_workspace_provider_connections=0 t_provider_usage_ledger=0 f_provider_usage_reserve=0 t_lead_pipeline_checkpoints=0 i_lead_candidates_pipeline_account_uniq=0 f_lead_pipeline_persist_lead=0"
run() { # run <secrets> <args...>
  : > "$LOG"; local secrets="$1"; shift
  PATH="$T/bin:$PATH" FAKE_LOG="$LOG" FAKE_STATE="$STATE" FAKE_SECRETS="$secrets" FAKE_REF="$REF" TMPDIR="$T" \
    TEST_DB_URL="${DB_URL:-postgresql://postgres.$REF@pooler.example:5432/postgres}" PGPASSFILE="$T/pgpass" SUPABASE_ACCESS_TOKEN=fake \
    ATLAS_DEPLOY_STUB="$T/deploy-stub.sh" bash "$SCRIPT" "$@" > "$T/out" 2>&1
}
mutated() { grep -Eq '^psql .* -f |^supabase secrets set|^supabase functions deploy|^pg_dump .*--data-only' "$LOG"; }
GOOD="OPENAI_API_KEY SUPABASE_URL LISA_V2_ENABLED LISA_FIXTURE_MODE LISA_FIXTURE_WORKSPACES"
BOTH=(--discovery-workspace "$NW" --synthetic-workspace "$LAB")

# ── plan (offline) ──
fresh; run "" "${BOTH[@]}"
[ $? = 0 ] && [ ! -s "$LOG" ] && grep -q "LeadOcean-only" "$T/out" && ok "plan: prints, calls nothing hosted" || ko "plan"
grep -q "LEAD_PIPELINE_ENABLED=true" "$T/out" && ! grep -Eq "(LEAD_PIPELINE|PROVIDER_DISCOVERY|PROVIDER_LEADOCEAN)_ENABLED=enabled" "$T/out" && ok "plan: boolean switches are =true" || ko "boolean values"
grep -q "LEAD_PIPELINE_WORKSPACES=$NW,$LAB" "$T/out" && grep -q "PROVIDER_DISCOVERY_WORKSPACES=$NW " "$T/out" && grep -q "ATLAS_SYNTHETIC_ONLY_WORKSPACES=$LAB" "$T/out" \
  && ok "plan: Northwind discovers (LeadOcean); Fixture Lab is synthetic-only; both may plan" || ko "workspace split"
grep -Eq "PROVIDER_APIFY|APIFY_API_TOKEN=|PROVIDER_APOLLO_ENABLED=" "$T/out" && ko "plan sets no Apify/Apollo" || ok "plan: sets no Apify or Apollo flag"

# ── argument refusals ──
fresh; run "" --discovery-workspace "$NW" --synthetic-workspace "$NW"; [ $? != 0 ] && [ ! -s "$LOG" ] && ok "same workspace for both roles is refused (isolation)" || ko "same workspace"
fresh; run "" --discovery-workspace not-a-uuid; [ $? != 0 ] && [ ! -s "$LOG" ] && ok "a bad workspace id is refused before anything" || ko "bad id"
fresh; run "" "${BOTH[@]}" --execute; [ $? != 0 ] && ! mutated && grep -q "needs --confirm" "$T/out" && ok "--execute without --confirm is refused" || ko "confirm"
for p in ohsdatpvfdjdemstoiuj tlvnfrxzjhsjgdofwehb luvostyizefajbltukkc; do
  fresh; DB_URL="postgresql://postgres.$p@pooler.example:5432/postgres?x=$REF" run "$GOOD" "${BOTH[@]}" --preflight
  [ $? != 0 ] && ! mutated && ok "a database URL naming $p is refused" || ko "protected $p"
done
fresh; DB_URL="postgresql://postgres.otherref@pooler.example:5432/postgres" run "$GOOD" "${BOTH[@]}" --preflight
[ $? != 0 ] && ok "a database URL for another project is refused" || ko "other project"

# ── preflight (read-only) ──
fresh $MISSING; run "$GOOD" "${BOTH[@]}" --preflight
[ $? = 0 ] && ! mutated && grep -q "preflight: READY" "$T/out" && ok "preflight: read-only (no migration, dump, deploy or secret write) and READY" || ko "preflight read-only"
grep -q "LISA  \[LISA_V2_ENABLED LISA_FIXTURE_MODE LISA_FIXTURE_WORKSPACES" "$T/out" && ok "preflight reports LISA flag NAMES (never values)" || ko "LISA names"
grep -q "default_transaction_read_only=on" "$SCRIPT" && ok "preflight queries run in read-only transactions" || ko "read-only transactions"
for bad in APIFY_API_TOKEN PROVIDER_APIFY_DISCOVERY_ENABLED PROVIDER_APOLLO_ENABLED LEAD_PIPELINE_COMPANY_SEARCH LISA_V2_SCHEDULE_ENABLED; do
  fresh $MISSING; run "$GOOD $bad" "${BOTH[@]}" --execute --confirm $REF
  [ $? != 0 ] && ! mutated && grep -q "$bad" "$T/out" && ok "refuses with $bad set, before any change" || ko "refuse $bad"
done
fresh $MISSING cron_table=1 cron_active=1; run "$GOOD" "${BOTH[@]}" --execute --confirm $REF
[ $? != 0 ] && ! mutated && grep -q "schedule exists" "$T/out" && ok "an active LISA/monitoring schedule refuses the install" || ko "cron"
fresh $MISSING; run "SUPABASE_URL" "${BOTH[@]}" --execute --confirm $REF
[ $? != 0 ] && ! mutated && grep -q "no OPENAI_API_KEY" "$T/out" && ok "no model key: not ready, nothing changed" || ko "no model key"
fresh t_workspace_provider_connections=1 t_provider_usage_ledger=0 f_provider_usage_reserve=1 t_lead_pipeline_checkpoints=0 i_lead_candidates_pipeline_account_uniq=0 f_lead_pipeline_persist_lead=0
run "$GOOD" "${BOTH[@]}" --execute --confirm $REF
[ $? != 0 ] && ! mutated && grep -q "partially installed" "$T/out" && ok "a half-installed migration stops the install" || ko "partial migration"

fresh $MISSING fail=lead_pipeline_checkpoints; run "$GOOD" "${BOTH[@]}" --preflight
[ $? != 0 ] && ! mutated && grep -q "could not read whether 20261031120000_lead_pipeline_checkpoints" "$T/out" && ! grep -q "partially installed" "$T/out" \
  && ok "a read that times out is reported UNREADABLE (never 'partial' or 'missing'); nothing changed" || ko "unreadable read"

# ── execute ──
fresh $MISSING; run "$GOOD" "${BOTH[@]}" --execute --confirm $REF
[ $? = 0 ] && ok "execute (stand-ins): completes" || ko "execute completes"
order="$(grep -Eo '^(pg_dump -w|psql .*-f [^ ]*\.sql|supabase functions deploy|supabase secrets set)' "$LOG" | sed -E 's#psql .*/##; s#^pg_dump.*#pg_dump#' | uniq | tr '\n' ',')"
[ "$order" = "pg_dump,20261027120000_provider_connections.sql,20261031120000_lead_pipeline_checkpoints.sql,20261108120000_lead_pipeline_one_lead_per_company.sql,supabase functions deploy,supabase secrets set," ] \
  && ok "order: verified backup → missing migrations → functions → flags" || ko "order was: $order"
grep -q "^pg_dump .*--data-only.*-t public.company_brain_memory.*-t public.signal_events.*-t public.lead_candidates" "$LOG" \
  && ok "backup covers DATA (Brain, memory, signals, leads), not only the schema" || ko "data backup tables"
grep -q "verified: .* tables, row counts match" "$T/out" && ok "backup verified row-for-row before any change" || ko "backup verified"
set_line="$(grep '^supabase secrets set' "$LOG")"
echo "$set_line" | grep -q "LISA_" && ko "never writes LISA_* flags" || ok "never writes LISA_* flags"
echo "$set_line" | grep -q LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED && ko "terms flag only on the owner's statement" || ok "terms flag only on the owner's statement"
grep -q "ok: signals, Brain, memory" "$T/out" && ok "protected record counts re-checked after install" || ko "protected counts"
! grep -Eq "ohsdatpvfdjdemstoiuj|tlvnfrxzjhsjgdofwehb|luvostyizefajbltukkc" "$LOG" && ok "every call names Brain TEST only" || ko "Brain TEST only"

# rerun: everything installed → no migration applied twice
run "$GOOD" "${BOTH[@]}" --execute --confirm $REF
[ $? = 0 ] && ! grep -q "^psql .* -f " "$LOG" && grep -q "none missing" "$T/out" && ok "rerun: applies no migration twice" || ko "rerun"

# a backup that does not match the live rows: nothing changes
fresh $MISSING n_signal_events=5 short_signal_events=4; run "$GOOD" "${BOTH[@]}" --execute --confirm $REF
[ $? != 0 ] && grep -q "backup verification: signal_events" "$T/out" && ! grep -Eq "^psql .* -f |^supabase secrets set|^supabase functions deploy" "$LOG" \
  && ok "a backup that does not match the live rows stops everything" || ko "backup verification failure"

fresh $MISSING; run "$GOOD" "${BOTH[@]}" --execute --confirm $REF --leadocean-terms-confirmed
grep '^supabase secrets set' "$LOG" | grep -q " LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true" && ok "--leadocean-terms-confirmed sets the terms flag" || ko "terms flag"
fresh $MISSING; run "$GOOD" --synthetic-workspace "$LAB" --execute --confirm $REF
grep '^supabase secrets set' "$LOG" | grep -Eq "PROVIDER_LEADOCEAN_ENABLED|PROVIDER_DISCOVERY_WORKSPACES" && ko "synthetic-only enables no provider" || ok "a synthetic-only install enables no discovery provider"

echo "$pass passed, $fail failed"; [ $fail = 0 ]
