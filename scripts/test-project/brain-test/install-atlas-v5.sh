#!/usr/bin/env bash
# INSTALL THE ATLAS V5 DISCOVERY ENGINE ON BRAIN TEST — for the integrated
# Company Brain + ATLAS test. PREPARED; RUN ONLY WITH THE OWNER'S APPROVAL.
#
#   scripts/test-env/brain-test atlas-v5 --workspace <brain-test-workspace-uuid>            # dry run: prints the plan
#   scripts/test-env/brain-test atlas-v5 --workspace <uuid> --execute --confirm jekgwafobrzamoupehnn \
#       [--leadocean-terms-confirmed]      # only when the owner has confirmed LeadOcean's commercial terms
#
# PROFILE: LEADOCEAN ONLY (2026-11-28, integration/brain-v2-atlas-v5). Discovery runs through
# LeadOcean; Apify is off and cannot be turned on by this script. No paid call is possible from
# the install alone: LeadOcean needs a workspace connection (its key, added by the owner through
# provider-connections) AND a hash-bound plan approval per run, capped by the plan's estimate.
#
# Target FIXED: jekgwafobrzamoupehnn (Brain TEST). Production and ATLAS TEST are
# never touched; ATLAS TEST's own deploy tooling is not used (it is pinned to ATLAS TEST).
#
# What --execute does, in order (stops at the first failure):
#   1. Preflight: Brain V2 schema present (company_brain_provenanced_write), the
#      workspace exists, and no Apify secret or flag on the project (`APIFY_API_TOKEN`,
#      `PROVIDER_APIFY_DISCOVERY_ENABLED`, `LEAD_PIPELINE_COMPANY_SEARCH`): Apify stays
#      impossible, and a later Apify pilot needs its own approval and its own install.
#   2. Migrations (ATLAS session's list, 2026-11-28), each in one transaction, then verified:
#        20261027120000_provider_connections
#        20261031120000_lead_pipeline_checkpoints
#        20261108120000_lead_pipeline_one_lead_per_company
#      (Not applied: the evidence cache and the V2 smoke-admission migrations.)
#   3. Functions: lead-pipeline, provider-connections (explicit --project-ref; one-file bundles via --use-api, no Docker).
#   4. Flags, allowlisted to ONE workspace. Values matter: the pipeline and discovery switches
#      read 1/true/yes/on (`enabled` would read as OFF); the contract switch reads exactly `enabled`.
#        LEAD_PIPELINE_ENABLED=true               LEAD_PIPELINE_WORKSPACES=<uuid>
#        PROVIDER_DISCOVERY_ENABLED=true          PROVIDER_DISCOVERY_WORKSPACES=<uuid>
#        PROVIDER_LEADOCEAN_ENABLED=true          AGENTORY_MISSION_CONTRACT_V4=enabled
#        LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true   ONLY with --leadocean-terms-confirmed (the owner's
#                                                    statement; without it no LeadOcean connection is accepted)
#      Kept UNSET (and refused if present): APIFY_API_TOKEN, PROVIDER_APIFY_DISCOVERY_ENABLED,
#      LEAD_PIPELINE_COMPANY_SEARCH, PROVIDER_APOLLO_ENABLED, APOLLO_COMMERCIAL_TERMS_CONFIRMED,
#      LEAD_PIPELINE_PHONES_ENABLED, LEAD_PIPELINE_SIGNALS_ENABLED, DISCOVERY_EVIDENCE_CACHE_ENABLED.
#      Plan tokens are signed with a key derived from the service-role key (lead-pipeline
#      planSigner): no new secret.
#
# Backup: before step 2 (nothing is changed first), into a local 0700 folder that is printed:
#   the names (never values) of every secret; the public schema; and the DATA of the workspace
#   tables (workspaces, company_brain, company_brain_memory, company_brain_revisions, accounts,
#   contacts, lead_candidates, task_plans, outreach_drafts). Restore one table with
#   psql "$TEST_DB_URL" -c 'truncate …' then psql -f workspace-data.sql (Brain TEST only).
# Rollback (Brain TEST only), in this order:
#   supabase secrets unset --project-ref jekgwafobrzamoupehnn LEAD_PIPELINE_ENABLED LEAD_PIPELINE_WORKSPACES \
#     PROVIDER_DISCOVERY_ENABLED PROVIDER_DISCOVERY_WORKSPACES PROVIDER_LEADOCEAN_ENABLED \
#     LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED AGENTORY_MISSION_CONTRACT_V4
#   supabase functions delete lead-pipeline --project-ref jekgwafobrzamoupehnn   (same for provider-connections)
#   the three migrations' rollback/*.down.sql, in reverse order (one transaction each).
set -euo pipefail
REF=jekgwafobrzamoupehnn
ws=""; execute=0; confirm=""; terms=0
while [ $# -gt 0 ]; do case "$1" in
  --workspace) ws="${2:-}"; shift 2 ;;
  --execute) execute=1; shift ;;
  --confirm) confirm="${2:-}"; shift 2 ;;
  --leadocean-terms-confirmed) terms=1; shift ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac; done
refuse() { echo "refusing: $*" >&2; exit 1; }
echo "$ws" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' || refuse "--workspace must be the Brain TEST workspace UUID"
root="$(cd "$(dirname "$0")/../../.." && pwd)"; held="$root/supabase/migrations-held"
MIGRATIONS="20261027120000_provider_connections 20261031120000_lead_pipeline_checkpoints 20261108120000_lead_pipeline_one_lead_per_company"
for m in $MIGRATIONS; do [ -f "$held/$m.sql" ] && [ -f "$held/rollback/$m.down.sql" ] || refuse "missing $m (or its rollback)"; done
FORBIDDEN_SECRETS='^(APIFY_API_TOKEN|PROVIDER_APIFY_DISCOVERY_ENABLED|LEAD_PIPELINE_COMPANY_SEARCH|PROVIDER_APOLLO_ENABLED|APOLLO_COMMERCIAL_TERMS_CONFIRMED|LEAD_PIPELINE_PHONES_ENABLED|LEAD_PIPELINE_SIGNALS_ENABLED|DISCOVERY_EVIDENCE_CACHE_ENABLED)$'
FLAGS=(LEAD_PIPELINE_ENABLED=true "LEAD_PIPELINE_WORKSPACES=$ws" PROVIDER_DISCOVERY_ENABLED=true "PROVIDER_DISCOVERY_WORKSPACES=$ws"
  PROVIDER_LEADOCEAN_ENABLED=true AGENTORY_MISSION_CONTRACT_V4=enabled)
[ $terms = 1 ] && FLAGS+=(LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED=true)

echo "ATLAS V5 on Brain TEST ($REF), workspace $ws — profile: LeadOcean only"
echo "  migrations: $MIGRATIONS"
echo "  functions:  lead-pipeline provider-connections"
echo "  flags:      ${FLAGS[*]}"
[ $terms = 1 ] || echo "  LeadOcean commercial terms NOT confirmed: planning works, a LeadOcean connection is refused"
echo "  NOT set (refused if present): Apify (token, discovery, company search), Apollo, phones, signals, evidence cache"
echo "  paid calls: none from the install; each run needs the workspace's LeadOcean key and a plan approval"
[ $execute = 1 ] || { echo "dry run only. Add --execute --confirm $REF after the owner approves."; exit 0; }
[ "$confirm" = "$REF" ] || refuse "--execute needs --confirm $REF"
[ -n "${TEST_DB_URL:-}" ] && [ -n "${PGPASSFILE:-}" ] || refuse "run through: scripts/test-env/brain-test atlas-v5 … (it provides the Keychain-scoped DB access)"
case "$TEST_DB_URL" in *"$REF"*) ;; *) refuse "TEST_DB_URL does not name $REF" ;; esac
case "$TEST_DB_URL" in *ohsdatpvfdjdemstoiuj*|*tlvnfrxzjhsjgdofwehb*) refuse "TEST_DB_URL names a protected project" ;; esac
for t in psql pg_dump supabase node; do command -v "$t" >/dev/null || refuse "$t is required"; done
[ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || refuse "no Brain TEST CLI token (brain-test store-keys)"
supabase projects list 2>/dev/null | grep -q "$REF" || refuse "the CLI token cannot see $REF"
q() { psql -w "$TEST_DB_URL" -X -At -v ON_ERROR_STOP=1 -c "$1"; }

echo "== 1. preflight"
[ "$(q "select count(*) from pg_proc where proname = 'company_brain_provenanced_write'")" -ge 1 ] || refuse "Brain V2 schema missing (run: brain-test build)"
[ "$(q "select count(*) from public.workspaces where id = '$ws'")" = 1 ] || refuse "workspace $ws does not exist on Brain TEST"
# provider-connections stores each workspace's LeadOcean key in Supabase Vault (vault.create_secret).
[ "$(q "select count(*) from pg_extension where extname = 'supabase_vault'")" -ge 1 ] || refuse "Supabase Vault is not enabled on Brain TEST (provider keys are stored there)"
names="$(supabase secrets list --project-ref "$REF" | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1!="") print $1}')"
bad="$(echo "$names" | grep -E "$FORBIDDEN_SECRETS" || true)"
[ -z "$bad" ] || { echo "refusing: these must not be set on Brain TEST for this install:"; echo "$bad" | sed 's/^/  /'; exit 1; }
echo "  ok: Brain V2 present, workspace exists, no Apify token or forbidden flag"
echo "$names" | grep -qx OPENAI_API_KEY || echo "  WARNING: no OPENAI_API_KEY secret: planning (request interpretation) will fail until the owner sets one"
backup="$(mktemp -d "${TMPDIR:-/tmp}/brain-test-atlas-v5-backup.XXXXXX")"; chmod 700 "$backup"
echo "$names" > "$backup/secret-names.txt"
pg_dump -w "$TEST_DB_URL" --schema-only --schema=public --no-owner -f "$backup/public-schema.sql"
# DATA, not only structure: every table this install or its first runs can write to, and the
# Company Brain the workspace's ATLAS plans read (Northwind's Brain and memory included). The
# migrations only add tables, one index and one function; this is the restore point if a later
# run writes leads that must be undone. Kept locally (0700), never uploaded.
pg_dump -w "$TEST_DB_URL" --data-only --no-owner \
  -t public.workspaces -t public.company_brain -t public.company_brain_memory -t public.company_brain_revisions \
  -t public.accounts -t public.contacts -t public.lead_candidates -t public.task_plans -t public.outreach_drafts \
  -f "$backup/workspace-data.sql"
[ -s "$backup/workspace-data.sql" ] || refuse "the data backup is empty; nothing was changed"
echo "  backup: $backup (secret names, public schema, workspace data)"

echo "== 2. migrations"
for m in $MIGRATIONS; do
  echo "  applying $m"; psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$held/$m.sql" >/dev/null
done
for t in workspace_provider_connections lead_pipeline_checkpoints; do
  [ "$(q "select count(*) from information_schema.tables where table_schema='public' and table_name='$t'")" = 1 ] || refuse "verification: table $t missing"
done
[ "$(q "select count(*) from pg_indexes where schemaname='public' and indexname='lead_candidates_pipeline_account_uniq'")" = 1 ] || refuse "verification: one-lead-per-company index missing"
echo "  ok: provider_connections + checkpoints tables and the one-lead-per-company index present"

echo "== 3. functions"
# No Docker: one-file bundles, deployed with --use-api (deploy-functions.sh).
. "$root/scripts/test-project/brain-test/deploy-functions.sh"
brain_test_deploy_functions "$REF" lead-pipeline provider-connections

echo "== 4. flags (one workspace)"
supabase secrets set --project-ref "$REF" "${FLAGS[@]}" >/dev/null
names="$(supabase secrets list --project-ref "$REF" | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1!="") print $1}')"
! echo "$names" | grep -qE "$FORBIDDEN_SECRETS" || refuse "a forbidden secret appeared; stop and report"
echo "done. LeadOcean-only planning works for workspace $ws; Apify cannot run (no token, flag off)."
echo "Secret NAMES now set:"; echo "$names" | sed 's/^/  /'
