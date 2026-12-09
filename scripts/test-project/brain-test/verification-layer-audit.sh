#!/usr/bin/env bash
# READ-ONLY audit of the hosted verification layer on Brain TEST (jekgwafobrzamoupehnn), Northwind only.
# Prints: deployed function versions, which verification settings are PRESENT (names only, never values),
# applied/held migrations, Northwind leads with their gaps, evidence tables, provider ledger, run plans.
# Nothing is written: the database part runs in one READ ONLY transaction; the CLI part only lists.
# Usage (repo root, owner's Mac):  scripts/test-project/brain-test/verification-layer-audit.sh
set -euo pipefail
REF=jekgwafobrzamoupehnn
WS=b808bdab-224a-4dff-84e1-35273cd2b2d7
root="$(cd "$(dirname "$0")/../../.." && pwd)"
echo "== checkout $(git -C "$root" rev-parse --short HEAD) ($(git -C "$root" rev-parse --abbrev-ref HEAD))"

tok="$(security find-generic-password -s agentory.brain-test.supabase-token -a "$REF" -w 2>/dev/null || true)"
if [ -n "$tok" ]; then
  echo "== deployed functions (version, updated)"
  SUPABASE_ACCESS_TOKEN="$tok" supabase functions list --project-ref "$REF" 2>&1 \
    | grep -Ei "lead-pipeline|run-agent|run-lead-action|pilot-chat|provider-|lisa-monitor|firecrawl-scrape|resume-stalled|enqueue-lead|unlock-founders|NAME" || true
  echo "== verification settings PRESENT (names only)"
  names="$(SUPABASE_ACCESS_TOKEN="$tok" supabase secrets list --project-ref "$REF" 2>/dev/null | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1!="") print $1}')"
  for k in LEAD_PIPELINE_ENABLED LEAD_PIPELINE_WORKSPACES AGENTORY_MISSION_CONTRACT_V4 PROVIDER_DISCOVERY_ENABLED PROVIDER_DISCOVERY_WORKSPACES \
           PROVIDER_LEADOCEAN_ENABLED LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED PROVIDER_APIFY_DISCOVERY_ENABLED APIFY_API_TOKEN \
           LEAD_PIPELINE_BUSINESS_MODEL_CHECK DISCOVERY_EVIDENCE_CACHE_ENABLED LEAD_PIPELINE_COMPANY_SEARCH LEAD_PIPELINE_SIGNALS_ENABLED \
           LEAD_PIPELINE_PHONES_ENABLED LEAD_PIPELINE_PERSIST_TX LEAD_PIPELINE_SYNC_RUNS LEAD_STRICT_REQUIREMENTS_ENABLED ATLAS_SYNTHETIC_ONLY_WORKSPACES \
           FIRECRAWL_API_KEY FIRECRAWL_USD_PER_CREDIT EVIDENCE_ENRICHMENT LEAD_V2_WEB_VERIFICATION LEAD_V2_CLAIM_VERIFIERS LEAD_V2_SPECS \
           OPENAI_API_KEY LISA_V2_ENABLED LISA_PROVIDER_WORKSPACES LISA_FIRECRAWL_API_KEY LISA_APIFY_API_TOKEN AGENT_COLLAB_ENABLED; do
    if echo "$names" | grep -qx "$k"; then echo "  $k: set"; else echo "  $k: -"; fi
  done
else
  echo "(no Brain TEST CLI token in Keychain: functions and settings skipped. Run: scripts/test-env/brain-test store-keys)"
fi

echo "== database (read only)"
# BRAIN TEST ONLY: agentory-test-env defaults to ATLAS TEST's config; pin Brain TEST's, and refuse any URL not naming $REF.
export AGENTORY_TEST_CONF="$HOME/.config/agentory/brain-test-db.conf"
[ -f "$AGENTORY_TEST_CONF" ] || { echo "missing $AGENTORY_TEST_CONF (the Brain TEST database settings)" >&2; exit 2; }
"$root/scripts/test-env/agentory-test-env" run -- bash -c 'case "$TEST_DB_URL" in *'"$REF"'*) ;; *) echo "refusing: TEST_DB_URL is not Brain TEST ('"$REF"')" >&2; exit 2 ;; esac
  { echo "begin read only;"; cat; echo "rollback;"; } | psql -w "$TEST_DB_URL" -X -q -v ON_ERROR_STOP=1 -P pager=off' <<SQL
\echo '-- migrations relevant to verification (applied versions)'
select to_regclass('supabase_migrations.schema_migrations') is not null as has_mig \gset
\if :has_mig
select version from supabase_migrations.schema_migrations
 where version in ('20260903090000','20260916120000','20261015120000','20261027120000','20261031120000','20261101120000','20261108120000','20261111120000','20261201120000')
 order by version;
\endif
\echo '-- verification tables present'
select t, to_regclass('public.'||t) is not null present from unnest(array['company_web_evidence','discovery_evidence_cache','provider_usage_ledger',
  'workspace_provider_connections','lead_pipeline_checkpoints','provider_purchase_claims','signal_events','lisa_scan_runs']) t;
\echo '-- Northwind provider connections (metadata only)'
select to_regclass('public.workspace_provider_connections') is not null as has_conn \gset
\if :has_conn
select provider, status, key_fingerprint is not null has_key, last_verified_at::timestamp(0), usage->>'remaining' remaining, left(coalesce(last_error,''),80) last_error
  from workspace_provider_connections where workspace_id = '$WS';
\endif
\echo '-- Northwind lead_pipeline leads: statuses, plan, gaps, record, business model'
select lc.created_at::timestamp(0) created, a.name, a.domain, (a.linkedin_url is not null) li, lc.status,
       lc.raw->'agentory_pipeline'->'statuses'->>'qualification' q, lc.raw->'agentory_pipeline'->'statuses'->>'screening' screening,
       lc.raw->'agentory_pipeline'->'provenance'->'providers' providers, lc.plan_id,
       lc.raw->'agentory_pipeline'->'canonical_record' record, lc.raw->'agentory_pipeline'->'business_model'->>'status' bm,
       lc.raw->'agentory_pipeline'->'qualification'->'gaps' gaps
  from lead_candidates lc join accounts a on a.id = lc.account_id
 where lc.workspace_id = '$WS' and lc.lead_type = 'lead_pipeline' order by lc.created_at desc limit 20;
\echo '-- the hard checks the engine stored (criterion, result, reason) for the latest 10'
select a.name, ch->>'criterion_id' criterion, ch->>'dimension' dim, ch->>'result' result, left(ch->>'reason',140) reason
  from (select * from lead_candidates where workspace_id = '$WS' and lead_type = 'lead_pipeline' order by created_at desc limit 10) lc
  join accounts a on a.id = lc.account_id
  cross join jsonb_array_elements(coalesce(lc.raw->'agentory_pipeline'->'qualification'->'checks','[]'::jsonb)) ch
 order by a.name, criterion;
\echo '-- run plans for those leads (strategy, approval, spend recorded in the plan)'
select tp.id, tp.created_at::timestamp(0), tp.status, left(tp.user_instruction,120) instruction, tp.plan->'lead_pipeline'->>'plan_hash' plan_hash
  from task_plans tp where tp.workspace_id = '$WS' and tp.plan ? 'lead_pipeline' order by tp.created_at desc limit 5;
\echo '-- any OTHER lead engines that wrote Northwind leads (lead_type counts)'
select lead_type, status, count(*) from lead_candidates where workspace_id = '$WS' group by 1,2 order by 1,2;
\echo '-- provider usage ledger (credits) for Northwind, all time'
select to_regclass('public.provider_usage_ledger') is not null as has_ledger \gset
\if :has_ledger
select provider, state, count(*) calls, sum(credits_reserved) reserved, sum(coalesce(credits_actual,0)) actual, min(created_at)::date first, max(created_at)::date last
  from provider_usage_ledger where workspace_id = '$WS' group by 1,2 order by 1,2;
\endif
\echo '-- evidence caches for Northwind'
select to_regclass('public.discovery_evidence_cache') is not null as has_cache \gset
\if :has_cache
select count(*) company_records_cached, max(observed_at)::timestamp(0) newest from discovery_evidence_cache where workspace_id = '$WS';
\endif
select to_regclass('public.company_web_evidence') is not null as has_web \gset
\if :has_web
select provider, status, count(*) pages, count(distinct domain) domains, max(fetched_at)::timestamp(0) newest from company_web_evidence where workspace_id = '$WS' group by 1,2;
\endif
\echo '-- LISA / signal events tied to the same companies (account or domain subject)'
select se.signal_type, se.signal_category, se.origin, se.lifecycle_status, se.subject_key, se.observed_at::date, a.name
  from signal_events se join accounts a on a.workspace_id = se.workspace_id
   and (se.account_id = a.id or lower(se.subject_key) = lower(a.domain))
 where se.workspace_id = '$WS' and exists (select 1 from lead_candidates lc where lc.account_id = a.id and lc.lead_type = 'lead_pipeline')
 limit 20;
SQL
echo "== done (read only)"
