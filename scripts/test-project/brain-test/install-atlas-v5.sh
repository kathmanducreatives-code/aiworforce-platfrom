#!/usr/bin/env bash
# ATLAS V5 on Brain TEST — LeadOcean-only discovery readiness, synthetic-only fixture workspace.
# PREPARED; RUN ONLY WITH THE OWNER'S APPROVAL.
#
#   scripts/test-env/brain-test atlas-v5 --discovery-workspace <northwind-uuid> --synthetic-workspace <fixture-lab-uuid>
#                                             # PLAN (default): offline, prints exactly what would happen
#   … --preflight                             # READ-ONLY hosted preflight: changes nothing
#   … --execute --confirm jekgwafobrzamoupehnn [--leadocean-terms-confirmed]
#                                             # the guarded install, only after the owner approves
#
# PROFILE (2026-12-01, integration/unified-brain-atlas-v5):
#   * Discovery workspace (Northwind): ATLAS plans; LeadOcean is the only discovery provider. A real
#     LeadOcean run still needs the owner's commercial-terms confirmation, a stored workspace key and a
#     signed plan approval — none of which this install provides.
#   * Synthetic workspace (LISA Fixture Lab): ATLAS plans and qualifies from recorded fixture signals
#     only; lead-pipeline refuses every run there before any provider (ATLAS_SYNTHETIC_ONLY_WORKSPACES).
#   * Apify, Apollo, company search, phones and signals enrichment stay OFF and are refused if present.
#   * LISA's own flags (LISA_*) are read, reported and never changed. No cron job is created; an
#     active LISA / monitoring schedule refuses the install.
#   * Migrations: ONLY the missing ones (each detected by its own objects); a half-installed one stops
#     the install. Safe to re-run.
#   * Docker-free (one-file bundles, --use-api). Target fixed: jekgwafobrzamoupehnn. Production
#     (ohsdatpvfdjdemstoiuj), ATLAS TEST (tlvnfrxzjhsjgdofwehb) and AgriDrone (luvostyizefajbltukkc)
#     are refused.
#   * Backup BEFORE any change: secret names, public schema, and the DATA of every table the install or
#     its first runs can touch — verified row-for-row against the live counts. Records that must
#     survive (signals, Brain, memory, workspaces, memberships) are re-counted after the install.
#
# Rollback (in order):
#   supabase secrets unset --project-ref jekgwafobrzamoupehnn LEAD_PIPELINE_ENABLED LEAD_PIPELINE_WORKSPACES \
#     PROVIDER_DISCOVERY_ENABLED PROVIDER_DISCOVERY_WORKSPACES PROVIDER_LEADOCEAN_ENABLED \
#     LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED ATLAS_SYNTHETIC_ONLY_WORKSPACES AGENTORY_MISSION_CONTRACT_V4
#   supabase functions delete lead-pipeline --project-ref jekgwafobrzamoupehnn   (same for provider-connections)
#   rollback/*.down.sql for the migrations THIS run applied (listed in <backup>/applied.txt), newest first.
#   Data: <backup>/workspace-data.sql is a verified data-only dump of the affected tables.
set -euo pipefail
REF=jekgwafobrzamoupehnn
PROTECTED='ohsdatpvfdjdemstoiuj|tlvnfrxzjhsjgdofwehb|luvostyizefajbltukkc'
refuse() { echo "refusing: $*" >&2; exit 1; }
UUID='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'

disc=""; synth=""; mode=plan; confirm=""; terms=0
while [ $# -gt 0 ]; do case "$1" in
  --discovery-workspace|--workspace) disc="${2:-}"; shift 2 ;;
  --synthetic-workspace) synth="${2:-}"; shift 2 ;;
  --preflight) mode=preflight; shift ;;
  --execute) mode=execute; shift ;;
  --confirm) confirm="${2:-}"; shift 2 ;;
  --leadocean-terms-confirmed) terms=1; shift ;;
  *) refuse "unknown argument $1" ;;
esac; done
[ -n "$disc$synth" ] || refuse "name at least one workspace: --discovery-workspace <uuid> and/or --synthetic-workspace <uuid>"
for w in $disc $synth; do echo "$w" | grep -Eq "$UUID" || refuse "workspace ids must be UUIDs ($w)"; done
[ -z "$disc" ] || [ "$disc" != "$synth" ] || refuse "the discovery and synthetic workspaces must be different (they are isolated)"

root="$(cd "$(dirname "$0")/../../.." && pwd)"; held="$root/supabase/migrations-held"
MIGRATIONS="20261027120000_provider_connections 20261031120000_lead_pipeline_checkpoints 20261108120000_lead_pipeline_one_lead_per_company"
for m in $MIGRATIONS; do [ -f "$held/$m.sql" ] && [ -f "$held/rollback/$m.down.sql" ] || refuse "missing $m (or its rollback)"; done
FORBIDDEN_SECRETS='^(APIFY_API_TOKEN|PROVIDER_APIFY_DISCOVERY_ENABLED|LEAD_PIPELINE_COMPANY_SEARCH|PROVIDER_APOLLO_ENABLED|APOLLO_COMMERCIAL_TERMS_CONFIRMED|LEAD_PIPELINE_PHONES_ENABLED|LEAD_PIPELINE_SIGNALS_ENABLED|DISCOVERY_EVIDENCE_CACHE_ENABLED|LISA_V2_SCHEDULE_ENABLED)$'
csv() { local IFS=,; echo "$*"; }
ALL_WS="$(csv $disc $synth)"
FLAGS=(LEAD_PIPELINE_ENABLED=true "LEAD_PIPELINE_WORKSPACES=$ALL_WS" AGENTORY_MISSION_CONTRACT_V4=enabled)
if [ -n "$disc" ]; then FLAGS+=(PROVIDER_DISCOVERY_ENABLED=true "PROVIDER_DISCOVERY_WORKSPACES=$disc" PROVIDER_LEADOCEAN_ENABLED=true); fi
if [ -n "$synth" ]; then FLAGS+=("ATLAS_SYNTHETIC_ONLY_WORKSPACES=$synth"); fi
if [ $terms = 1 ] && [ -n "$disc" ]; then FLAGS+=(LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true); fi

echo "ATLAS V5 on Brain TEST ($REF) — LeadOcean-only discovery; synthetic-only fixture workspace"
echo "  discovery workspace: ${disc:-none}    synthetic-only workspace: ${synth:-none}"
echo "  migrations (only those missing): $MIGRATIONS"
echo "  functions:  lead-pipeline provider-connections"
echo "  flags:      ${FLAGS[*]}"
[ $terms = 1 ] || echo "  LeadOcean commercial terms NOT confirmed: planning works; a LeadOcean connection (and so any real run) is refused"
echo "  NOT set (refused if present): Apify, Apollo, company search, phones, signals enrichment, evidence cache, LISA schedules"
echo "  LISA_* flags: read and reported, never changed. No cron job is created."
echo "  paid calls: none from the install."
if [ $mode = plan ]; then echo "plan only. Read-only hosted check: add --preflight. Install (after approval): --execute --confirm $REF"; exit 0; fi
if [ $mode = execute ] && [ "$confirm" != "$REF" ]; then refuse "--execute needs --confirm $REF"; fi

# ── hosted access (preflight and execute) ───────────────────────────────────
[ -n "${TEST_DB_URL:-}" ] && [ -n "${PGPASSFILE:-}" ] || refuse "run through: scripts/test-env/brain-test atlas-v5 … (it provides the Keychain-scoped DB access)"
case "$TEST_DB_URL" in *"$REF"*) ;; *) refuse "TEST_DB_URL does not name $REF" ;; esac
if echo "$TEST_DB_URL" | grep -Eq "$PROTECTED"; then refuse "TEST_DB_URL names a protected project"; fi
for t in psql pg_dump supabase node; do command -v "$t" >/dev/null || refuse "$t is required"; done
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || refuse "no Brain TEST CLI token (brain-test store-keys)"
supabase projects list 2>/dev/null | grep -q "$REF" || refuse "the CLI token cannot see $REF"
# Reads run in READ ONLY transactions; only the migration step writes.
# A failed read is NEVER a value: it is retried (the Brain TEST pooler drops connections under load),
# then reported as UNREADABLE ("?"), and any decision that needs it refuses.
q() {
  local out i
  for i in 1 2 3; do
    if out="$(PGCONNECT_TIMEOUT=20 PGOPTIONS="-c default_transaction_read_only=on" psql -w "$TEST_DB_URL" -X -At -v ON_ERROR_STOP=1 -c "$1" 2>/dev/null)"; then
      printf '%s\n' "$out"; return 0
    fi
    sleep $((i * 3))
  done
  echo "?"; echo "  WARNING: could not read Brain TEST after 3 attempts: ${1:0:90}" >&2; return 0
}
num() { case "$1" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }
has_table() { q "select count(*) from information_schema.tables where table_schema='public' and table_name='$1'"; }
has_fn() { q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='$1'"; }
has_index() { q "select count(*) from pg_indexes where schemaname='public' and indexname='$1'"; }
# A migration's state from its own objects: installed | missing | partial (never re-applied when partial).
mig_state() {
  local a b c
  case "$1" in
    20261027120000_provider_connections) a=$(has_table workspace_provider_connections); b=$(has_table provider_usage_ledger); c=$(has_fn provider_usage_reserve) ;;
    20261031120000_lead_pipeline_checkpoints) a=$(has_table lead_pipeline_checkpoints); b=$a; c=$a ;;
    20261108120000_lead_pipeline_one_lead_per_company) a=$(has_index lead_candidates_pipeline_account_uniq); b=$(has_fn lead_pipeline_persist_lead); c=$b ;;
  esac
  for v in "$a" "$b" "$c"; do case "$v" in 0|1) ;; *) echo unreadable; return ;; esac; done
  [ "$a$b$c" = 111 ] && { echo installed; return; }
  [ "$a$b$c" = 000 ] && { echo missing; return; }
  echo partial
}
PROTECT_TABLES="workspaces workspace_members company_brain company_brain_memory company_brain_revisions signal_events lisa_scan_runs monitoring_plans"
BACKUP_TABLES="$PROTECT_TABLES accounts contacts lead_candidates task_plans outreach_drafts workspace_credit_balances credit_transactions"
counts() { local t n; for t in $1; do [ "$(has_table "$t")" = 1 ] || continue; n=$(q "select count(*) from public.$t"); num "$n" || refuse "could not count $t; nothing more was changed"; echo "$t=$n"; done; return 0; }
cron_active() {
  [ "$(q "select count(*) from information_schema.tables where table_schema='cron' and table_name='job'")" = 1 ] || { echo 0; return; }
  local active="true"
  [ "$(q "select count(*) from information_schema.columns where table_schema='cron' and table_name='job' and column_name='active'")" = 1 ] && active="active"
  q "select count(*) from cron.job where $active and (command ilike '%lisa%' or command ilike '%monitoring%' or command ilike '%radar-scan%' or command ilike '%lead-pipeline%')"
}
secret_names() { supabase secrets list --project-ref "$REF" | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1!="") print $1}'; }
inlist() { echo "'$(echo "$ALL_WS" | sed "s/,/','/g")'"; }

echo "== preflight (read-only)"
echo "  project: $REF  database: $(q 'select current_database()')  server: $(q 'show server_version')"
v=$(has_fn company_brain_provenanced_write); num "$v" || refuse "could not read the Brain V2 schema state; nothing was changed"
[ "$v" -ge 1 ] || refuse "Brain V2 schema missing (run: brain-test build)"
v=$(q "select count(*) from pg_extension where extname = 'supabase_vault'"); num "$v" || refuse "could not read the Vault extension state; nothing was changed"
[ "$v" -ge 1 ] || refuse "Supabase Vault is not enabled (provider keys are stored there)"
for w in $disc $synth; do
  v=$(q "select count(*) from public.workspaces where id = '$w'"); num "$v" || refuse "could not read workspace $w; nothing was changed"
  [ "$v" = 1 ] || refuse "workspace $w does not exist on Brain TEST"
  echo "  workspace $w: $(q "select name from public.workspaces where id='$w'") — members $(q "select count(*) from public.workspace_members where workspace_id='$w'"), owners/admins $(q "select count(*) from public.workspace_members where workspace_id='$w' and role in ('owner','admin')"), signals $(q "select count(*) from public.signal_events where workspace_id='$w'") (fixture $(q "select count(*) from public.signal_events where workspace_id='$w' and provider='fixture'")), Brain rows $(q "select count(*) from public.company_brain where workspace_id='$w'"), approved memories $(q "select count(*) from public.company_brain_memory where workspace_id='$w' and approval_status='approved'")"
done
if [ -n "$synth" ] && [ "$(q "select count(*) from public.signal_events where workspace_id='$synth' and provider <> 'fixture'")" != 0 ]; then
  echo "  WARNING: the synthetic workspace holds non-fixture signals; it stays synthetic-only regardless"
fi
echo "  migrations:"
todo=""
for m in $MIGRATIONS; do
  s=$(mig_state "$m"); echo "    $m: $s"
  [ "$s" = unreadable ] && refuse "could not read whether $m is installed (connection failures); nothing was changed — retry the preflight"
  [ "$s" = partial ] && refuse "$m is partially installed; stop and inspect"
  if [ "$s" = missing ]; then todo="$todo $m"; fi
done
echo "    workspace provisioning fix (20261129130000): $( [ "$(q "select count(*) from pg_proc where proname='provision_workspace_for_user' and prosrc ilike '%pg_advisory_xact_lock%'")" -ge 1 ] && echo installed || echo missing)"
echo "  functions (name, version, updated):"
supabase functions list --project-ref "$REF" 2>/dev/null | awk -F'|' 'NR>2 && NF>4 {for(i=1;i<=NF;i++) gsub(/^ +| +$/,"",$i); print "    " $3 " v" $5 " " $6}' | head -20
names="$(secret_names)"
bad="$(echo "$names" | grep -E "$FORBIDDEN_SECRETS" || true)"
echo "  secret NAMES (values are never read):"
echo "    ATLAS [$(echo "$names" | grep -E '^(LEAD_PIPELINE|PROVIDER|LEADOCEAN|AGENTORY_MISSION|ATLAS_)' | tr '\n' ' ')]"
echo "    LISA  [$(echo "$names" | grep -E '^LISA_' | tr '\n' ' ')]"
echo "    model/limits [$(echo "$names" | grep -E '^(OPENAI|ANTHROPIC|AGENTORY_.*(CEIL|LIMIT|BUDGET|SPEND)|.*_CEILING.*)' | tr '\n' ' ')]"
if [ "$(has_table workspace_credit_balances)" = 1 ]; then
  echo "  execution credits: $(q "select coalesce(string_agg(workspace_id::text || '=' || balance_credits || ' (reserved ' || reserved_credits || ')', ', '), 'none') from public.workspace_credit_balances where workspace_id::text in ($(inlist))")"
else echo "  execution credits: no credit table"; fi
cr=$(cron_active); echo "  active LISA/monitoring/discovery cron jobs: $cr"
num "$cr" || problems_read=" (schedules unreadable)"
echo "  backup readiness: pg_dump $(pg_dump --version | awk '{print $3}') vs server $(q 'show server_version' | awk '{print $1}'); TMPDIR $(df -h "${TMPDIR:-/tmp}" | awk 'NR==2{print $4}') free"
problems=""
[ -z "$bad" ] || problems="$problems; forbidden secrets set: $(echo "$bad" | tr '\n' ' ')"
[ "$cr" = 0 ] || problems="$problems; an active LISA/monitoring/discovery schedule exists${problems_read:-}"
echo "$names" | grep -qx OPENAI_API_KEY || problems="$problems; no OPENAI_API_KEY (planning cannot interpret requests)"
echo "  missing migrations to apply:${todo:- none}"
if [ -z "$problems" ]; then echo "  preflight: READY"; else echo "  preflight: NOT READY${problems}"; fi
[ $mode = preflight ] && exit 0
[ -z "$problems" ] || refuse "preflight is not ready${problems}"

# ── execute ─────────────────────────────────────────────────────────────────
backup="$(mktemp -d "${TMPDIR:-/tmp}/brain-test-atlas-v5-backup.XXXXXX")"; chmod 700 "$backup"
echo "== backup → $backup"
echo "$names" > "$backup/secret-names.txt"
pg_dump -w "$TEST_DB_URL" --schema-only --schema=public --no-owner -f "$backup/public-schema.sql"
tables=""; for t in $BACKUP_TABLES; do [ "$(has_table "$t")" = 1 ] && tables="$tables -t public.$t"; done
# shellcheck disable=SC2086
pg_dump -w "$TEST_DB_URL" --data-only --no-owner $tables -f "$backup/workspace-data.sql"
counts "$BACKUP_TABLES" > "$backup/counts-before.txt"
# VERIFIED: every table's row count in the dump equals its live count (a schema-only or empty dump fails).
while IFS='=' read -r t n; do
  got="$(awk -v t="COPY public.$t " 'index($0,t)==1{on=1;next} on&&$0=="\\."{on=0} on{c++} END{print c+0}' "$backup/workspace-data.sql")"
  [ "$got" = "$n" ] || refuse "backup verification: $t has $n rows live but $got in the dump; nothing was changed"
done < "$backup/counts-before.txt"
echo "  verified: $(wc -l < "$backup/counts-before.txt" | tr -d ' ') tables, row counts match the live database"

echo "== migrations (missing only)"
: > "$backup/applied.txt"
for m in $todo; do
  echo "  applying $m"; psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$held/$m.sql" >/dev/null
  [ "$(mig_state "$m")" = installed ] || refuse "verification: $m did not install cleanly (see $backup)"
  echo "$m" >> "$backup/applied.txt"
done
[ -n "$todo" ] || echo "  none missing"

echo "== functions"
. "${ATLAS_DEPLOY_STUB:-$root/scripts/test-project/brain-test/deploy-functions.sh}"
brain_test_deploy_functions "$REF" lead-pipeline provider-connections

echo "== flags"
supabase secrets set --project-ref "$REF" "${FLAGS[@]}" >/dev/null
names="$(secret_names)"
if echo "$names" | grep -qE "$FORBIDDEN_SECRETS"; then refuse "a forbidden secret appeared; stop and report"; fi

echo "== protected records unchanged"
counts "$PROTECT_TABLES" > "$backup/counts-after.txt"
grep -E "^($(echo "$PROTECT_TABLES" | tr ' ' '|'))=" "$backup/counts-before.txt" | diff - "$backup/counts-after.txt" >/dev/null \
  || refuse "protected record counts changed (compare $backup/counts-before.txt and counts-after.txt)"
echo "  ok: signals, Brain, memory, workspaces and memberships unchanged"
echo "done. Backup: $backup. Discovery: ${disc:-none} (LeadOcean only). Synthetic only: ${synth:-none}. Apify cannot run."
