#!/usr/bin/env bash
# M-1 ON BRAIN TEST — guarded migration, flag and rollback (M0, architecture rev 3 §7).
# PREPARED; EVERY CHANGING STEP NEEDS ITS OWN OWNER APPROVAL. Run through the wrapper, which supplies the
# Keychain-scoped database URL and CLI token:
#
#   scripts/test-env/brain-test m1                                   # READ-ONLY preflight (default)
#   scripts/test-env/brain-test m1 --postflight                      # READ-ONLY post-apply verification
#   scripts/test-env/brain-test m1 --execute --confirm jekgwafobrzamoupehnn
#        approval 1: verified backup → migration in ONE transaction → schema reload → postflight
#   scripts/test-env/brain-test deploy-fn --ref <m0-commit> --confirm jekgwafobrzamoupehnn lead-pipeline
#        approval 2 (existing tool): code only; the flag is still off, so behaviour is unchanged
#   scripts/test-env/brain-test m1 --enable-flag --ref <m0-commit> --confirm jekgwafobrzamoupehnn
#        approval 3: gates below, then LEAD_PIPELINE_ATOMIC_WRITES=enabled
#   scripts/test-env/brain-test m1 --disable-flag --confirm jekgwafobrzamoupehnn
#   scripts/test-env/brain-test m1 --rollback --confirm jekgwafobrzamoupehnn
#        refused while the flag is set; drops M-1, keeps account data and the spend ledger
#
# Target FIXED: jekgwafobrzamoupehnn. Production, ATLAS TEST and AgriDrone are refused. No provider is
# called, no cron is created, Northwind is not written (the migration writes no row).
#
# --enable-flag gates (each refuses; nothing is changed):
#   * the post-apply verification is all OK;
#   * no function that still writes accounts/lead_candidates.raw the legacy way is deployed
#     (run-agent, run-lead-action, provider-discovery: read-modify-write of raw from a stale read —
#     the trigger keeps agentory_pipeline when a writer DROPS it, not when it sends a stale copy);
#   * lead-pipeline is deployed exactly as built from --ref, and --ref contains the fail-closed probe;
#   * the held transactional persist flag is irrelevant (the atomic store never uses that RPC).
set -euo pipefail
REF=jekgwafobrzamoupehnn
MIG=20261213120000_pipeline_store_commercial_assessments
MIG_SHA=76ae338a7c7e7c61e60c524a3e869d6b0a3f72958bec4d08e3134ecf79ac6a0f
DOWN_SHA=53ccd6e0154e1fc73ddce66e1aaf1b7199c2023cef4d4c68745f3162822d5a0b
LEGACY_RAW_WRITERS="run-agent run-lead-action provider-discovery"
mode=preflight; confirm=""; ref=""
while [ $# -gt 0 ]; do case "$1" in
  --postflight) mode=postflight; shift ;;
  --execute) mode=execute; shift ;;
  --enable-flag) mode=enable; shift ;;
  --disable-flag) mode=disable; shift ;;
  --rollback) mode=rollback; shift ;;
  --confirm) confirm="${2:-}"; shift 2 ;;
  --ref) ref="${2:-}"; shift 2 ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac; done
refuse() { echo "refusing: $*" >&2; exit 1; }
root="$(cd "$(dirname "$0")/../../.." && pwd)"; held="$root/supabase/migrations-held"; here="$root/scripts/test-project/brain-test"
[ -n "${TEST_DB_URL:-}" ] && [ -n "${PGPASSFILE:-}" ] || refuse "run through: scripts/test-env/brain-test m1 … (it provides the Keychain-scoped DB access)"
case "$TEST_DB_URL" in *"$REF"*) ;; *) refuse "TEST_DB_URL does not name $REF" ;; esac
case "$TEST_DB_URL" in *ohsdatpvfdjdemstoiuj*|*tlvnfrxzjhsjgdofwehb*|*luvostyizefajbltukkc*) refuse "TEST_DB_URL names a protected project" ;; esac
sha() { shasum -a 256 "$1" | awk '{print $1}'; }
[ "$(sha "$held/$MIG.sql")" = "$MIG_SHA" ] || refuse "$MIG.sql is not the reviewed file (checksum differs)"
[ "$(sha "$held/rollback/$MIG.down.sql")" = "$DOWN_SHA" ] || refuse "the rollback is not the reviewed file (checksum differs)"
q() { psql -w "$TEST_DB_URL" -X -At -v ON_ERROR_STOP=1 -c "$1"; }
check() {  # run a read-only check file; fail on any STOP row
  local out; out="$(psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$here/$1")" || refuse "$1 failed to run"
  echo "$out"
  ! echo "$out" | grep -Eq '\|[[:space:]]*STOP[[:space:]]*\|' || refuse "$1 reported STOP (see above); nothing further was changed"
}
need_confirm() { [ "$confirm" = "$REF" ] || refuse "this step changes Brain TEST: add --confirm $REF after the owner approves"; }
need_cli() {
  [ -n "${SUPABASE_ACCESS_TOKEN:-}" ] || refuse "no Brain TEST CLI token (brain-test store-keys)"
  supabase projects list 2>/dev/null | grep -q "$REF" || refuse "the CLI token cannot see $REF"
}
secret_names() { supabase secrets list --project-ref "$REF" | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1!="") print $1}'; }
flag_set() { secret_names | grep -qx LEAD_PIPELINE_ATOMIC_WRITES; }
applied() { [ "$(q "select (to_regclass('public.pipeline_field_owners') is not null)::int")" = 1 ]; }

case "$mode" in
  preflight)
    echo "== M-1 preflight on $REF (read-only)"; check m1-preflight.sql
    echo "ok: every prerequisite OK. Applying needs the owner's approval: --execute --confirm $REF" ;;
  postflight)
    echo "== M-1 post-apply verification on $REF (read-only)"; check m1-postapply.sql ;;
  execute)
    need_confirm
    applied && refuse "M-1 is already applied (run --postflight)"
    check m1-preflight.sql >/dev/null
    echo "== preflight OK"
    command -v pg_dump >/dev/null || refuse "pg_dump is required for the backup"
    pgd="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"; srv="$(q "show server_version" | grep -oE '^[0-9]+')"
    [ "$pgd" = "$srv" ] || refuse "pg_dump major version $pgd does not match the server ($srv); nothing was changed"
    backup="${M1_BACKUP_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/brain-test-m1-backup.XXXXXX")}"; mkdir -p "$backup"; chmod 700 "$backup"
    [ -z "$(ls -A "$backup")" ] || refuse "backup directory $backup is not empty; use a new one (nothing was changed)"
    : > "$backup/counts-before.txt"
    pg_dump -w "$TEST_DB_URL" --schema-only --schema=public --no-owner -f "$backup/public-schema.sql"
    pg_dump -w "$TEST_DB_URL" --data-only --no-owner -t public.accounts -t public.lead_candidates -f "$backup/accounts-leads.sql"
    for t in accounts lead_candidates; do
      n="$(q "select count(*) from public.$t")"
      got="$(awk -v t="COPY public.$t " 'index($0,t)==1{on=1;next} on&&$0=="\\."{on=0} on{c++} END{print c+0}' "$backup/accounts-leads.sql")"
      [ "$got" = "$n" ] || refuse "backup verification: $t has $n rows live but $got in the dump; nothing was changed"
      echo "$t=$n" >> "$backup/counts-before.txt"
    done
    echo "== backup verified → $backup ($(tr '\n' ' ' < "$backup/counts-before.txt"))"
    psql -w "$TEST_DB_URL" -X -q --single-transaction -v ON_ERROR_STOP=1 -f "$held/$MIG.sql" || refuse "the migration failed and was rolled back by its transaction; nothing changed"
    q "notify pgrst, 'reload schema'" >/dev/null
    for t in accounts lead_candidates; do
      [ "$t=$(q "select count(*) from public.$t")" = "$(grep -m1 "^$t=" "$backup/counts-before.txt")" ] || refuse "$t row count changed during the migration (M-1 is applied; review, then --rollback)"
    done
    check m1-postapply.sql
    echo "ok: M-1 applied and verified. lead-pipeline deploy and the flag are separate approvals." ;;
  enable)
    need_confirm; need_cli
    [ -n "$ref" ] || refuse "--enable-flag needs --ref <the commit lead-pipeline was deployed from>"
    sha_ref="$(git -C "$root" rev-parse --verify --quiet "$ref^{commit}")" || refuse "unknown commit $ref (git fetch first)"
    git -C "$root" grep -q "atomicWritesReady(admin)" "$sha_ref" -- supabase/functions/lead-pipeline/index.ts \
      || refuse "$ref has no fail-closed M-1 probe in lead-pipeline; deploy the M0 revision first"
    applied || refuse "M-1 is not applied"
    check m1-postapply.sql >/dev/null; echo "== post-apply verification OK"
    listing="$(supabase functions list --project-ref "$REF")" || refuse "could not list Brain TEST functions"
    for fn in $LEGACY_RAW_WRITERS; do
      echo "$listing" | awk -F'|' '{gsub(/ /,"",$3); print $3}' | grep -qx "$fn" \
        && refuse "$fn is deployed: it rewrites accounts/lead_candidates.raw from a stale read; delete it (Brain TEST only) or keep the flag off"
    done
    echo "== no legacy raw writer deployed ($LEGACY_RAW_WRITERS)"
    status="$("$here/deploy-status.sh" "$sha_ref" lead-pipeline)" || refuse "deploy-status failed"
    echo "$status"
    echo "$status" | grep -q "every listed function already matches" || refuse "lead-pipeline is not deployed exactly as built from $ref"
    flag_set && refuse "LEAD_PIPELINE_ATOMIC_WRITES is already set"
    supabase secrets set LEAD_PIPELINE_ATOMIC_WRITES=enabled --project-ref "$REF" >/dev/null
    echo "ok: LEAD_PIPELINE_ATOMIC_WRITES=enabled on $REF. Off again: --disable-flag --confirm $REF" ;;
  disable)
    need_confirm; need_cli
    flag_set || { echo "LEAD_PIPELINE_ATOMIC_WRITES is not set; nothing to do"; exit 0; }
    supabase secrets unset LEAD_PIPELINE_ATOMIC_WRITES --project-ref "$REF" >/dev/null
    echo "ok: flag removed; lead-pipeline writes the legacy way again (no redeploy needed)" ;;
  rollback)
    need_confirm; need_cli
    flag_set && refuse "LEAD_PIPELINE_ATOMIC_WRITES is set: run --disable-flag first (code calling M-1 must be off)"
    applied || refuse "M-1 is not applied; nothing to roll back"
    psql -w "$TEST_DB_URL" -X -q --single-transaction -v ON_ERROR_STOP=1 -f "$held/rollback/$MIG.down.sql" || refuse "the rollback failed and was undone by its transaction"
    q "notify pgrst, 'reload schema'" >/dev/null
    check m1-postrollback.sql
    echo "ok: M-1 rolled back. Account data and the spend ledger were kept. lead-pipeline from the M0 revision"
    echo "    stays safe with the flag off; redeploy the previous revision with deploy-fn if wanted." ;;
esac
