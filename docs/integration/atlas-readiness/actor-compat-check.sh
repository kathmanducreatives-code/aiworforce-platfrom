#!/usr/bin/env bash
# ATLAS purchase-day actor compatibility check. READ-ONLY: GET requests only. No actor is started,
# nothing is billed, and nothing in the repo or the workspace is changed.
#
# For each of the six allowlisted actors it prints: the publisher's current tagged build vs our
# pinned build (actorBuilds.ts), the pricing model Apify reports, and — when the current tagged build
# IS the pinned build — whether every input field we send is still in that build's schema.
#
# Usage (macOS/Linux; needs curl + jq). The key is read silently and only sent in a header:
#   read -rs APIFY_TOKEN && export APIFY_TOKEN
#   bash docs/integration/atlas-readiness/actor-compat-check.sh
#   unset APIFY_TOKEN
set -euo pipefail
: "${APIFY_TOKEN:?read the workspace Apify key first: read -rs APIFY_TOKEN && export APIFY_TOKEN}"
api() { curl -sS --fail-with-body -H @<(printf 'Authorization: Bearer %s\n' "$APIFY_TOKEN") "https://api.apify.com/v2$1"; }

echo "== token (what Connect/Verify calls: GET /v2/users/me, free)"
api /users/me | jq -r '.data | "  user: \(.username // "?") · plan: \(.plan.id // .plan // "?")"' || echo "  FAILED: Connect/Verify would fail with this key (a token restricted to specific actors may not be allowed to read /users/me)"

# key | actor | pinned build | the input fields lead-pipeline sends (actorBuilds.ts inputKeys)
while IFS='|' read -r key actor pinned fields; do
  [ -z "$key" ] && continue
  echo "== $key  ($actor, pinned $pinned)"
  info="$(api "/acts/${actor%%/*}~${actor#*/}" 2>/dev/null)" || { echo "  NOT ACCESSIBLE with this key (allow this actor on the token, or the plan does not permit it)"; continue; }
  latest_no="$(jq -r '.data.taggedBuilds.latest.buildNumber // "?"' <<<"$info")"
  latest_id="$(jq -r '.data.taggedBuilds.latest.buildId // empty' <<<"$info")"
  echo "  current tagged build: $latest_no $( [ "$latest_no" = "$pinned" ] && echo '(= pinned)' || echo "(pinned $pinned: NOT the latest — fine; our runs keep using $pinned)")"
  jq -r '.data.pricingInfos // [] | if length == 0 then "  pricing: (not reported; compute-billed or free)" else (.[-1] | "  pricing: \(.pricingModel // "?")" + (if .pricingPerEvent then " · events: " + ([.pricingPerEvent.actorChargeEvents // {} | to_entries[] | "\(.key)=$\(.value.eventPriceUsd // "?")"] | join(", ")) else "" end)) end' <<<"$info"
  if [ "$latest_no" = "$pinned" ] && [ -n "$latest_id" ]; then
    schema="$(api "/actor-builds/$latest_id" | jq -r '.data.inputSchema // empty')"
    if [ -n "$schema" ]; then
      have="$(jq -r '(if type == "string" then fromjson else . end) | .properties | keys[]' <<<"$schema" | sort)"
      missing="$(comm -23 <(tr ',' '\n' <<<"$fields" | sort) <(echo "$have"))"
      [ -z "$missing" ] && echo "  input contract: all $(tr ',' '\n' <<<"$fields" | wc -l | tr -d ' ') fields present" || echo "  input contract: MISSING in build $pinned: $missing  → do not run; re-review"
    else echo "  input contract: schema not readable for this build"; fi
  else
    echo "  input contract: pinned build is not the tagged one; its schema was reviewed 2026-11-21. If Apify still has build $pinned, runs are unchanged; if it was removed, the start fails with a 4xx and nothing is bought."
  fi
done <<'EOF'
apify_linkedin_company_details|harvestapi/linkedin-company|0.0.46|companies,searches
apify_linkedin_job_search|harvestapi/linkedin-job-search|0.0.62|jobTitles,locations,maxItems,company,workplaceType,employmentType,experienceLevel,salary,under10Applicants,easyApply,postedLimit,industryIds,functionIds,sortBy,geoIds,page
apify_linkedin_company_search|harvestapi/linkedin-company-search|0.0.21|scraperMode,maxItems,searchQuery,locations,industryIds,companySize,startPage,takePages
apify_linkedin_company_posts|harvestapi/linkedin-company-posts|0.0.54|targetUrls,maxPosts,postedLimit,postedLimitDate,includeQuotePosts,includeReposts,scrapeReactions,maxReactions,scrapeComments,maxComments,commentsPostedLimit,contextCountry
apify_linkedin_profile_posts|harvestapi/linkedin-profile-posts|0.0.86|targetUrls,maxPosts,postedLimit,postedLimitDate,includeQuotePosts,includeReposts,scrapeReactions,maxReactions,scrapeComments,maxComments,commentsPostedLimit,contextCountry
apify_website_content|apify/website-content-crawler|0.3.107|startUrls,crawlerType,maxCrawlDepth,maxCrawlPages,maxResults,saveMarkdown,saveHtml,removeCookieWarnings
EOF
echo "== done. Nothing was started or billed. Change a pin only together with its inputKeys, the simulator and the actorInputBinding / apifyRuns tests."
