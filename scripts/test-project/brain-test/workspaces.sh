#!/usr/bin/env bash
# BRAIN TEST · WORKSPACES — read-only diagnostic, and the guarded provisioning fix.
#
#   scripts/test-env/brain-test workspaces --email <account-email>               # READ-ONLY report
#   scripts/test-env/brain-test workspaces --email <account-email> --install --confirm jekgwafobrzamoupehnn
#
# Target FIXED: jekgwafobrzamoupehnn (Brain TEST). Every other ref is refused.
#
# The report (read-only; no row is written) shows, for the account:
#   every workspace it belongs to, with creation time, membership role and time, the creator,
#   the Company Brain row (onboarding_completed, setup_status, whether a profile is saved), and a
#   per-workspace DATA INVENTORY (conversations, messages, monitoring plans, signals, leads, tasks,
#   memory, LISA scan runs) used to classify duplicates as EMPTY or HAS DATA; the LISA secret
#   NAMES on the project (values are never readable); and which workspace the provisioning
#   function would return as the default.
#
# --install applies the HELD migration 20261129130000_workspace_provisioning_idempotent (one
# transaction): a per-user advisory lock around provision_workspace_for_user's check-and-insert,
# and a deterministic default (onboarded Brain first). It replaces a function body only: no row
# is changed, created or deleted, and duplicates are left exactly as they are.
# Rollback: supabase/migrations-held/rollback/20261129130000_workspace_provisioning_idempotent.down.sql
set -euo pipefail
REF=jekgwafobrzamoupehnn
email=""; install=0; confirm=""
while [ $# -gt 0 ]; do case "$1" in
  --email) email="${2:-}"; shift 2 ;;
  --install) install=1; shift ;;
  --confirm) confirm="${2:-}"; shift 2 ;;
  *) echo "unknown argument: $1" >&2; exit 2 ;;
esac; done
refuse() { echo "refusing: $*" >&2; exit 1; }
echo "$email" | grep -Eq '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' || refuse "--email must be the account's email address"
root="$(cd "$(dirname "$0")/../../.." && pwd)"; held="$root/supabase/migrations-held"
MIG=20261129130000_workspace_provisioning_idempotent
[ -f "$held/$MIG.sql" ] && [ -f "$held/rollback/$MIG.down.sql" ] || refuse "missing $MIG (or its rollback)"
[ -n "${TEST_DB_URL:-}" ] && [ -n "${PGPASSFILE:-}" ] || refuse "run through: scripts/test-env/brain-test workspaces … (it provides the Keychain-scoped DB access)"
case "$TEST_DB_URL" in *"$REF"*) ;; *) refuse "TEST_DB_URL does not name $REF" ;; esac
case "$TEST_DB_URL" in *ohsdatpvfdjdemstoiuj*|*tlvnfrxzjhsjgdofwehb*|*luvostyizefajbltukkc*) refuse "TEST_DB_URL names a protected project" ;; esac
q() { psql -w "$TEST_DB_URL" -X -At -v ON_ERROR_STOP=1 -c "$1"; }
show() { psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -P pager=off -c "$1"; }
lit="$(printf "%s" "$email" | sed "s/'/''/g")"

uid="$(q "select id from auth.users where lower(email) = lower('$lit')")"
[ -n "$uid" ] || refuse "no Brain TEST user with that email"
echo "Brain TEST ($REF) · account $email · user $uid"

# Counts a table's rows for a workspace only if the table exists (so the report works on any schema).
count_expr() { # $1 table, $2 workspace expression
  if [ "$(q "select to_regclass('public.$1') is not null")" = t ]; then echo "(select count(*) from public.$1 x where x.workspace_id = $2)"; else echo "null::bigint"; fi
}
msgs="null::bigint"
if [ "$(q "select to_regclass('public.messages') is not null and to_regclass('public.conversations') is not null")" = t ]; then
  msgs="(select count(*) from public.messages mm join public.conversations cc on cc.id = mm.conversation_id where cc.workspace_id = w.id)"
fi

echo; echo "== workspaces for this account (read-only)"
show "
  select w.id as workspace_id, w.name, w.created_at as workspace_created, m.role, m.created_at as member_since,
         (w.created_by = '$uid') as created_by_this_user,
         b.onboarding_completed, b.profile->>'setup_status' as setup_status,
         (b.profile is not null and b.profile <> '{}'::jsonb) as profile_saved,
         coalesce(b.profile->'target_customer'->'industries', '[]'::jsonb) as target_industries
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    left join public.company_brain b on b.workspace_id = w.id
   where m.user_id = '$uid'
   order by w.created_at, w.id"

echo "== data inventory per workspace (read-only; EMPTY = nothing a person created there)"
show "
  select w.id as workspace_id,
         $(count_expr conversations w.id) as conversations,
         $msgs as messages,
         $(count_expr monitoring_plans w.id) as monitoring_plans,
         $(count_expr monitoring_subjects w.id) as monitoring_subjects,
         $(count_expr signal_events w.id) as signal_events,
         $(count_expr signals w.id) as legacy_signals,
         $(count_expr lead_candidates w.id) as leads,
         $(count_expr tasks w.id) as tasks,
         $(count_expr company_brain_memory w.id) as brain_memory,
         $(count_expr lisa_scan_runs w.id) as lisa_scan_runs,
         case when coalesce(b.onboarding_completed, false) then 'HAS DATA (onboarded)'
              when (b.profile is not null and b.profile <> '{}'::jsonb) then 'HAS DATA (profile)'
              when coalesce($(count_expr conversations w.id), 0) + coalesce($(count_expr monitoring_plans w.id), 0)
                 + coalesce($(count_expr signal_events w.id), 0) + coalesce($(count_expr lead_candidates w.id), 0)
                 + coalesce($(count_expr tasks w.id), 0) + coalesce($(count_expr company_brain_memory w.id), 0) > 0 then 'HAS DATA'
              else 'EMPTY' end as assessment
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    left join public.company_brain b on b.workspace_id = w.id
   where m.user_id = '$uid'
   order by w.created_at, w.id"

echo "== other members of these workspaces (read-only)"
show "
  select m.workspace_id, count(*) filter (where m.user_id <> '$uid') as other_members
    from public.workspace_members m
   where m.workspace_id in (select workspace_id from public.workspace_members where user_id = '$uid')
   group by m.workspace_id order by m.workspace_id"

echo "== default the provisioning function would return (read-only)"
if [ "$(q "select position('pg_advisory_xact_lock' in prosrc) > 0 from pg_proc where proname = 'provision_workspace_for_user'")" = t ]; then
  echo "  provisioning fix: INSTALLED"
else
  echo "  provisioning fix: NOT installed (concurrent first sign-ins can still create duplicates)"
fi
show "
  select m.workspace_id as default_workspace
    from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
    left join public.company_brain b on b.workspace_id = m.workspace_id
   where m.user_id = '$uid'
   order by coalesce(b.onboarding_completed, false) desc, (w.created_by = '$uid') desc, m.created_at asc, m.workspace_id asc
   limit 1"

if [ -n "${SUPABASE_ACCESS_TOKEN:-}" ] && command -v supabase >/dev/null; then
  echo "== LISA secret NAMES on the project (values are not readable; the installer set them to one workspace)"
  supabase secrets list --project-ref "$REF" 2>/dev/null | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1 ~ /^LISA_/) print "  " $1}' || echo "  (could not list secret names)"
fi
echo
echo "In the app (non-production only): the profile menu shows the active workspace and its UUID,"
echo "and the browser console has window.__agentoryWorkspace = { workspaceId, selectionReason, workspaces }."

[ $install = 1 ] || { echo; echo "read-only report done. To install the provisioning fix: add --install --confirm $REF (after approval)."; exit 0; }
[ "$confirm" = "$REF" ] || refuse "--install needs --confirm $REF"
if [ "$(q "select position('pg_advisory_xact_lock' in prosrc) > 0 from pg_proc where proname = 'provision_workspace_for_user'")" = t ]; then
  echo "== $MIG already installed — nothing to do"; exit 0
fi
before="$(q "select count(*) from public.workspaces")/$(q "select count(*) from public.workspace_members")/$(q "select count(*) from public.company_brain")"
echo "== applying $MIG (one transaction; function body only)"
psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$held/$MIG.sql" >/dev/null
after="$(q "select count(*) from public.workspaces")/$(q "select count(*) from public.workspace_members")/$(q "select count(*) from public.company_brain")"
[ "$before" = "$after" ] || refuse "row counts changed during install ($before → $after); stop and report"
[ "$(q "select position('pg_advisory_xact_lock' in prosrc) > 0 from pg_proc where proname = 'provision_workspace_for_user'")" = t ] || refuse "verification failed"
echo "done. workspaces/members/brains unchanged ($after). Duplicates were NOT touched."
