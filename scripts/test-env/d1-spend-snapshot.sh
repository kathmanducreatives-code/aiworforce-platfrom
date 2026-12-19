#!/usr/bin/env bash
# D1 acceptance run · READ-ONLY spend snapshot for Northwind on Brain TEST.
#
#   scripts/test-env/d1-spend-snapshot.sh [<since ISO, e.g. 2026-12-19T06:30:00Z>]
#
# Prints, without writing anything or printing any secret:
#   * the model-spend meter (lead_model_calls, 30 days, actual else estimate — the same rule as
#     authorizeModelSpend) against the ceiling, and the headroom;
#   * platform credits, LISA runs, provider ledger rows and LeadOcean credits since <since>;
#   * new signal_events (with date basis) and lead_candidates (with signal_id) since <since>;
#   * lead-pipeline model calls NOT in the meter: gpt_call_telemetry lines from the function logs
#     since <since> (at most 24 h back), with their priced cost.
# Database access is `begin read only … rollback` through the session's roq.sh wrapper (psql with
# the Keychain password); logs through the Management API with the Keychain token (analytics:read).
set -euo pipefail
WS="b808bdab-224a-4dff-84e1-35273cd2b2d7"; REF="jekgwafobrzamoupehnn"; CEILING="${D1_CEILING_USD:-0.50}"
SINCE="${1:-$(date -u -v-1H +%Y-%m-%dT%H:%M:00Z)}"
ROQ="${ROQ:-/private/tmp/claude-501/s/208693225681/scratchpad/roq.sh}"
[ -x "$ROQ" ] || [ -f "$ROQ" ] || { echo "roq.sh not found (set ROQ=)" >&2; exit 2; }
sql="$(mktemp -t d1snap).sql"
cat > "$sql" <<EOF
\\echo == model-spend meter (30 d) vs ceiling $CEILING
select round(sum(coalesce(actual_cost_usd, estimated_cost_usd))::numeric,4) spent_usd,
       round(($CEILING - sum(coalesce(actual_cost_usd, estimated_cost_usd)))::numeric,4) headroom_usd,
       count(*) filter (where started_at >= '$SINCE') calls_since,
       round(coalesce(sum(coalesce(actual_cost_usd, estimated_cost_usd)) filter (where started_at >= '$SINCE'),0)::numeric,5) usd_since
  from lead_model_calls where workspace_id='$WS' and started_at > now() - interval '30 days';
\\echo == platform credits
select balance_credits, reserved_credits from workspace_credit_balances where workspace_id='$WS';
select kind, status, count(*), sum(coalesce(actual_credits, reserved_credits)) credits from credit_transactions where workspace_id='$WS' and created_at >= '$SINCE' group by 1,2;
\\echo == LISA runs since
select run_key, status, credits, model_usd, provider_calls, counts->'cost' cost, counts->>'persist_failed' persist_failed, started_at from lisa_scan_runs where workspace_id='$WS' and started_at >= '$SINCE' order by started_at;
\\echo == provider ledger since (LeadOcean records / Apify)
select provider, state, count(*), sum(credits_reserved) reserved, sum(credits_actual) actual from provider_usage_ledger where workspace_id='$WS' and created_at >= '$SINCE' group by 1,2;
select stage, provider_id, status, count(*), round(sum(coalesce(settled_usd, actual_cost_usd, estimated_cost_usd))::numeric,4) usd from lead_execution_calls where workspace_id='$WS' and created_at >= '$SINCE' group by 1,2,3;
select provider, status, usage->>'remaining' remaining from workspace_provider_connections where workspace_id='$WS';
\\echo == new signals since (date basis must be source_reported only with a source date)
select id, occurred_at_basis, occurred_at::date occurred, normalized_value->'lisa'->>'date_precision' date_prec,
       normalized_value->'lisa'->>'approximate_date' approx, normalized_value->'lisa'->'company'->>'domain' co_domain,
       left(normalized_value->'lisa'->'company'->>'name',40) company, normalized_value->'lisa'->'assessment'->>'prospect_status' prospect, source_url
  from signal_events where workspace_id='$WS' and created_at >= '$SINCE' order by created_at;
\\echo == new or updated leads since (hand-off leads must carry signal_id)
select l.id, l.status, l.signal_id, l.plan_id, left(a.name,40) account, a.domain, l.created_at >= '$SINCE' is_new,
       l.raw->'agentory_pipeline'->'company_verification'->>'verdict' verdict
  from lead_candidates l left join accounts a on a.id=l.account_id
 where l.workspace_id='$WS' and (l.created_at >= '$SINCE' or l.updated_at >= '$SINCE') order by l.created_at;
EOF
bash "$ROQ" "$sql" 2>&1 | grep -v '^TEST database'
rm -f "$sql"

echo "== lead-pipeline model calls not in the meter (function logs since $SINCE, max 24 h)"
T="$(security find-generic-password -s agentory.brain-test.supabase-token -a "$REF" -w)"
END="$(date -u +%Y-%m-%dT%H:%M:00Z)"
curl -sS -G -H "Authorization: Bearer $T" "https://api.supabase.com/v1/projects/$REF/analytics/endpoints/logs" \
  --data-urlencode "sql=SELECT timestamp, event_message FROM logs WHERE source='function_logs' AND position(event_message,'gpt_call_telemetry') > 0 ORDER BY timestamp" \
  --data-urlencode "iso_timestamp_start=$SINCE" --data-urlencode "iso_timestamp_end=$END" | python3 -c '
import json, re, sys
d = json.load(sys.stdin)
if "error" in d: print("logs error:", d["error"]); sys.exit(0)
rows = d.get("result", []); total = 0.0; n = 0
for r in rows:
    m = r.get("event_message", "")
    j = m[m.find("{"):] if "{" in m else ""
    try: t = json.loads(j)
    except Exception: t = {}
    c = t.get("estimated_cost_usd") or (t.get("usage") or {}).get("estimated_cost_usd") or 0
    try: c = float(c)
    except Exception: c = 0.0
    total += c; n += 1
    print(" ", r.get("timestamp"), t.get("stage") or t.get("role") or "?", t.get("model") or "?", "ok" if t.get("ok", True) else "failed", f"${c:.5f}")
print(f"  calls={n} priced_total=${total:.5f}")
'
