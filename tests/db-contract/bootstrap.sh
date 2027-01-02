#!/usr/bin/env bash
# Build a DISPOSABLE database for the database-contract lane.
#
#   tests/db-contract/bootstrap.sh <postgres-url>
#
# Applies, in order: the Supabase platform shim (sql/00_supabase_shim.sql),
# the held schema baseline, every migration in supabase/migrations/, the held
# Lead V2 queue migrations, the held billing fix, the held smoke admission,
# then the held Phase 3c client schema. The held files are applied HERE ONLY — to a throwaway database
# this lane creates and destroys. They are not approved for production
# (supabase/migrations-held/README.md) and nothing in this lane can reach
# production: the URL must point at localhost, which is checked below.
set -euo pipefail
url="${1:?usage: bootstrap.sh <postgres-url>}"
case "$url" in
  postgres://*@127.0.0.1:*|postgres://*@localhost:*|postgresql://*@127.0.0.1:*|postgresql://*@localhost:*) ;;
  *) echo "refusing: the contract lane only builds a database on localhost" >&2; exit 2 ;;
esac
root="$(cd "$(dirname "$0")/../.." && pwd)"
held="$root/supabase/migrations-held"
# The held Lead V2 queue chain, in dependency order (see the held README).
held_v2=(
  20260910140000_lead_mission_v2_claim.sql
  20260915120000_sweep_skips_v2_queue_tasks.sql
  20261003120000_lead_mission_v2_continuations_not_retries.sql
  20261011120000_lead_mission_v2_productive_continuation_no_backoff.sql
  20261019120000_lead_mission_v2_exhausted_lease_terminal.sql
)
# The held billing fix: refunded credit keys are re-armed, not replayed.
held_billing=(
  20261015130000_credits_rearm_settled_key.sql
)
# The held smoke admission: one durable authorization per queue row. Depends on
# the V2 chain above.
held_admission=(
  20261015140000_discovery_smoke_admission.sql
)
# The held Company Brain Phase 3c client schema: canonical clients, grant
# generations, one Brain per client (#174, proposal; not approved).
held_client=(
  20261024160000_client_company_brain.sql
  # Backend's canonical membership writers (#174 O3 A, §9.4); need the triggers above.
  20261025140000_workspace_member_writers.sql
  # The direct-write boundary: application roles change memberships only through those writers.
  20261025160000_workspace_members_app_surface.sql
)
# DB_CONTRACT_OMIT_HELD names ONE file to leave out: a held file, or a file in
# supabase/migrations/ by its basename. It is for tests/db-contract/mutation.sh,
# which proves the credit, admission and membership tests fail without their
# migrations; nothing else sets it.
omit="${DB_CONTRACT_OMIT_HELD:-}"
apply() {
  psql "$url" -X -q -v ON_ERROR_STOP=1 --single-transaction -f "$1" >/dev/null \
    || { echo "FAILED applying ${1#$root/}" >&2; exit 1; }
  echo "applied ${1#$root/}"
}
apply "$root/tests/db-contract/sql/00_supabase_shim.sql"
apply "$held/20260816120000_baseline_schema.sql"
for f in $(ls "$root/supabase/migrations/"*.sql | sort); do
  if [ "$(basename "$f")" = "$omit" ]; then echo "omitted ${f#$root/} (mutation proof)"; continue; fi
  apply "$f"
done
for f in "${held_v2[@]}" "${held_billing[@]}" "${held_admission[@]}" "${held_client[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done
# The held lead-graph ownership fix (OWN-01): every parent reference in the
# lead graph is composite on (workspace_id, id). Independent of the chains above.
held_ownership=(
  20261025120000_lead_graph_same_workspace_parents.sql
)
for f in "${held_ownership[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done
# PostgREST reads its schema cache once at start; nothing else to reload here.
echo "database ready"
# The held task commit boundary (#179: EXEC-PLAN / EXEC-REVOKE): a task's plan
# is in its workspace and its principal is a current member, checked in the
# writing transaction. Independent of the chains above. (Placed after the
# message above so it merges cleanly with the other held loops.)
held_execution=(
  20261025130000_tasks_commit_boundary.sql
  20261025150000_task_plans_parent_identity.sql
)
for f in "${held_execution[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# The held Company Brain V1 memory schema: profile revisions, memory items,
# history, agent proposals and the idempotency ledger, written only through
# SECURITY DEFINER functions (docs/plans/company-brain/V1_TEST_DEPLOYMENT.md).
# Depends on 20261024120000_company_brain_authorized_writer (in migrations/).
held_memory=(
  20261110120000_company_brain_memory.sql
  # Company Brain V2 · B2.2: provenance on every profile revision (needs the table above).
  20261122120000_company_brain_provenance.sql
  # Company Brain V2 · B2.3: agents may propose decisions (still reviewed by a person).
  20261122130000_company_brain_memory_activation.sql
  # Strategic intelligence P5: decision events for learning (needs company_brain_memory_authorize).
  20261224120000_brain_decision_events.sql
  # Strategic intelligence F1: optional reasons and notes on decisions (needs the decision events).
  20261225120000_brain_decision_feedback.sql
)
for f in "${held_memory[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# The held LISA V2 signal engine: atomic event + evidence recording with a
# server-side verification recount, the human lifecycle transition (in-
# transaction authorization), scan-run leases and per-subject watch state.
# Additive; depends on the signal_events tables and company_brain_write_authorization.
held_lisa=(
  20261111120000_lisa_signal_engine.sql
  # Phase 5 agent collaboration ledger (depends on the LISA engine above).
  20261112120000_agent_collaboration.sql
)
for f in "${held_lisa[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# Workforce V2 security: signal tables and approvals become read-only for
# browser roles (server-side writers only). Depends on the tables above.
held_security=(
  20261113120000_workforce_v2_security.sql
  # The model-spend view stops bypassing RLS and leaves browser roles.
  20261114120000_lead_model_calls_view_lockdown.sql
)
for f in "${held_security[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# R1.2.1: a conversation's workspace is set once, by a member, and never moved
# (trigger on public.conversations). Independent of the chains above.
held_conversations=(
  20261121120000_conversation_workspace_guard.sql
)
for f in "${held_conversations[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# Signals recovery (2026-11-28): reviewable monitoring plans, then the canonical signal store
# (reviews of signal_events, legacy backfill). Depends on monitoring_subjects, signal_events and
# the security chain above.
held_signals=(
  20261128140000_signals_monitoring_plans.sql
  20261128150000_signals_canonical_reviews.sql
  # Monitoring plans: approve/activate refused when the target contradicts its own exclusions.
  20261129120000_monitoring_plan_target_guard.sql
  # Workspace provisioning: one workspace under concurrent sign-in calls; deterministic default.
  20261129130000_workspace_provisioning_idempotent.sql
  # LISA real-world engine: plan lifecycle (cancel/resume/degraded), schedule bookkeeping, recount.
  20261201120000_lisa_real_intelligence.sql
)
for f in "${held_signals[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# M-1 (2026-12-13): the atomic per-key pipeline writer (pipeline_patch + trigger-maintained
# pipeline_versions) and the commercial-assessment primitives. Depends on accounts, lead_candidates
# and lead_execution_calls (baseline + migrations above). HELD: contract lane only.
held_m1=(
  20261213120000_pipeline_store_commercial_assessments.sql
)
for f in "${held_m1[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# Phase A (2026-12-29): content roles, version-specific approval and the review record. Depends on the content
# migrations (20260910120000 .. 20260911150000) and signal_events. HELD: contract lane only.
held_content=(
  20261229120000_content_approval_integrity.sql
)
for f in "${held_content[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# Alexandria (2026-12-30): purchases on the existing usage ledger. provider_connections comes first (it creates that
# ledger and reads the lane's empty Vault view; its own key tests are in provider-connections/). HELD: contract lane only.
held_alexandria=(
  20261027120000_provider_connections.sql
  20261230120000_alexandria_purchases.sql
)
for f in "${held_alexandria[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done

# Shared research: the evidence store (2027-01-01), then purchases and dollars (2027-01-02, needs Alexandria). HELD: contract lane only.
held_research=(
  20270101120000_research_evidence.sql
  20270102120000_research_spending.sql
)
for f in "${held_research[@]}"; do
  if [ "$f" = "$omit" ]; then echo "omitted $f (mutation proof)"; continue; fi
  apply "$held/$f"
done
