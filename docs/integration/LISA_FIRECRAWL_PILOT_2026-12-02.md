# LISA first real-data pilot: Firecrawl, expansion and funding (prepared 2026-12-02; NOT enabled)

**Status:** prepared only. No key is set, no workspace is allowlisted and no live call has been made. **Stop before Gate 3.**

## Scope (owner-specified)

| Limit | Value | How it is enforced |
|---|---|---|
| Workspace | a new, separate, non-fixture **LISA Pilot** workspace | `LISA_PROVIDER_WORKSPACES` lists it alone. The Fixture Lab never uses a live provider, even if listed. Northwind is not LISA-enabled. |
| Target | US B2B manufacturing and distribution, 10–200 employees | The pilot Company Brain (below) |
| Signals | expansion and funding | The one-time plan's categories |
| Searches | ≤ 12 | `LISA_RUN_MAX_REQUESTS=12`, reserved before every call |
| Candidates | ≤ 30 | `LISA_RUN_MAX_CANDIDATES=30`; collection stops at 30 |
| Provider budget | ≤ $1.00 total | `LISA_RUN_MAX_USD=1.00`. The worst-case estimate is checked **before** the run; an over-cap or expired price refuses it. |
| Frequency | one-time scan only | `frequency: once` (Activate is refused for one-time plans); `LISA_V2_SCHEDULE_ENABLED` unset; no cron |
| Apify / job postings | **none** | `LISA_JOBS_PROVIDER` and `LISA_APIFY_API_TOKEN` stay unset |
| ATLAS execution | **none automated** | The pilot workspace is not in `LEAD_PIPELINE_WORKSPACES`, so lead-pipeline refuses it. Delegation is off. |
| Outreach | **none** | No sending or publishing capability is enabled |

**What the plan will actually search.** This is the deployed planner's output for this target. One request per query, news and web results, 90-day window:
1. `Manufacturing company raises funding growth capital United States`
2. `Distribution company raises funding growth capital United States`
3. `Manufacturing company opens new plant facility United States`
4. `Distribution company opens new plant facility United States`
5. `Manufacturing new distribution center warehouse opening United States`

**Estimated cost:**
- **5 requests**, **20 Firecrawl credits** (2 per 10 results per source; news + web);
- worst case **$0.10** at the highest documented rate ($0.005/credit);
- **$0** on Firecrawl's Free plan (1,000 credits per month);
- model cost $0.

## Gate 0: hosted fixture acceptance passed

`LISA_HOSTED_ACCEPTANCE_V6_2026-12-02.md` §7, including the §7.1 database check.

## Gate 1: owner approves this scope and budget

## Step A: create the LISA Pilot account and workspace (no provider involved)

A workspace is provisioned when an account signs up: exactly one per account, idempotently. The pilot therefore uses a **second Brain TEST account**.

1. In a **private / incognito** window (so your current session stays signed in), open `http://localhost:8081/auth`.
2. Choose **Sign up**. Use an address you control, for example a plus-alias of your own (`yourname+lisa-pilot@yourdomain`), and a new password. If Brain TEST asks for email confirmation, confirm from the inbox.
3. The onboarding wizard opens for the **new, empty** workspace. Check the profile menu: it shows the active workspace and its UUID. It must **not** be `b808bdab-…` (Northwind) or `88def1a7-…` (Fixture Lab). **Copy the UUID**; it is `PILOT_WS` below.
4. Company Brain setup. If the wizard offers to analyse a website or profile, **skip it**: that step uses the shared Firecrawl/Apify keys, which are deliberately unset. Enter these values by hand:

| Field | Value |
|---|---|
| Company | `LISA Pilot (internal test workspace)` |
| Your goal | `Find US B2B manufacturers and distributors with 10–200 employees that are expanding or recently raised funding.` |
| Industries | `Manufacturing`, `Distribution` |
| Geography | `United States` |
| Company size | `10–200` employees |
| Business models | `B2B` |
| Buying signals | `Expansion: new plant, facility or distribution center`; `Funding: new round or growth capital` |
| Buying triggers | `Facility expansion`, `New funding` |
| Required evidence | `Source URL`, `Event date` |
| Industries to avoid | `Consumer retail`, `Cryptocurrency` |
| Disqualifiers / Reject if | `Consumer retail business`, `Not headquartered in the United States` |
| Buyer personas (optional) | `VP Operations`, `Plant Manager` |
| Jobs to watch | leave empty (no job-posting provider in this pilot) |
| Competitors, Brand voice, Content | leave empty |

5. Finish onboarding.

**Read-only check** (prints the account's workspaces, Brain status and data inventory; changes nothing):
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test workspaces --email "yourname+lisa-pilot@yourdomain"
```
Expect:
- one workspace, with your UUID;
- `onboarding_completed = t`;
- target industries `["Manufacturing", "Distribution"]`;
- data inventory `EMPTY` apart from the Brain.

Use the exact pilot address you signed up with.

## Step B: read-only readiness before any provider setting

**1. Secret names on the project.** Names only; values are never shown:
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets list --project-ref jekgwafobrzamoupehnn | awk -F'|' 'NR>2 {gsub(/ /,"",$1); if ($1 ~ /^(LISA_|FIRECRAWL_API_KEY|APIFY_API_TOKEN|LEAD_PIPELINE_WORKSPACES|ATLAS_SYNTHETIC_ONLY_WORKSPACES)/) print "  " $1}'
```
Expect only `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES`, `LEAD_PIPELINE_WORKSPACES` and `ATLAS_SYNTHETIC_ONLY_WORKSPACES`. There must be **no** `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN`, `LISA_FIRECRAWL_API_KEY`, `LISA_PROVIDER_WORKSPACES`, `LISA_JOBS_PROVIDER` or `LISA_V2_SCHEDULE_ENABLED`.

**2. ATLAS is unaffected.** Read-only:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
Expect `preflight: READY`.

**3. In the app, signed in as the pilot account:** the Signals page shows "Provider status unavailable (the signal engine is not reachable or not enabled)". That is correct, because the pilot workspace is not yet LISA-enabled.

## Gate 2: owner approves configuration (enables the provider for the pilot workspace only)

## Step C: Firecrawl configuration (after Gate 2)

1. **Firecrawl account.** Sign up at firecrawl.dev, Free plan (1,000 credits per month; no card needed for Free). In the Firecrawl dashboard → **API Keys**, create a key named `agentory-lisa-pilot` and copy it.
2. **Store it as a LISA-only secret in Supabase.** Never in chat, a file or shell history:
   - Supabase dashboard → project **jekgwafobrzamoupehnn** → **Edge Functions** → **Secrets** → **Add new secret**.
   - Name `LISA_FIRECRAWL_API_KEY`; value: the key; Save.
   - **Do not** create `FIRECRAWL_API_KEY`. That shared name would also reach Radar, chat and the Brain draft generator.
3. **Scope and caps.** Run once, with your pilot UUID on the first line. The command refuses if the value is not a UUID or is one of the two protected workspaces:
```bash
PILOT_WS=PASTE_THE_PILOT_WORKSPACE_UUID_HERE
```
```bash
cd ~/agentory-brain-test && echo "$PILOT_WS" | grep -Eq '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' && [ "$PILOT_WS" != b808bdab-224a-4dff-84e1-35273cd2b2d7 ] && [ "$PILOT_WS" != 88def1a7-a9b8-4445-9ea1-f42aece359bb ] && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES="88def1a7-a9b8-4445-9ea1-f42aece359bb,$PILOT_WS" LISA_PROVIDER_WORKSPACES="$PILOT_WS" LISA_RUN_MAX_REQUESTS=12 LISA_RUN_MAX_USD=1.00 LISA_RUN_MAX_CANDIDATES=30 || echo "refused: PILOT_WS must be the pilot workspace UUID"
```

**Not changed:**
- `LISA_FIXTURE_WORKSPACES` (still the Fixture Lab only);
- the ATLAS flags;
- the spend ceiling;
- delegation (off).

The Fixture Lab keeps fixture mode, because a fixture workspace never uses a live provider.

## Step D: read-only readiness after configuration (still no live call)

1. **Secret names** (Step B.1 command). Now also expect `LISA_FIRECRAWL_API_KEY`, `LISA_PROVIDER_WORKSPACES`, `LISA_RUN_MAX_REQUESTS`, `LISA_RUN_MAX_USD` and `LISA_RUN_MAX_CANDIDATES`. Still **no** `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN`, `LISA_JOBS_PROVIDER` or `LISA_V2_SCHEDULE_ENABLED`.
2. **ATLAS preflight** (Step B.2). Still `READY`.
3. **App, pilot account → Signals.** The plans panel reads exactly:
   **"News & web search: available · Job postings: off · per-run cap: 12 requests, $1.00 · scheduled runs off"**
   If it says "not configured" or "not authorized", stop and check the secret name and `PILOT_WS`.
4. **App, Fixture Lab account → Signals.** Still "Fixture mode: synthetic test data only…".
5. **Draft the plan** (no provider call; drafting never calls a provider). In the pilot workspace's LISA panel, Watch mode:
   > Create a one-time monitoring plan for US B2B manufacturing and distribution companies with 10–200 employees that are expanding or recently raised funding. Do not run it yet.

   Expect a draft:
   - frequency **one-time scan**;
   - watching **Expansion, Funding**;
   - target Manufacturing, Distribution · United States · 10–200;
   - excludes Consumer retail and Cryptocurrency.

   **Approve** it. Do **not** press Run once.
6. **Draft plan, read-only from the database:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace "$PILOT_WS" --plans
```
Expect one `approved`, `once` plan with `kind = icp`, `target_industries ["Manufacturing","Distribution"]`, an empty `target_problem` and **no enabled monitoring subject**.

**Stop here.** The only remaining step is Gate 3, the single live **Run once**, which needs a separate owner approval.

## Gate 3: owner approves the single live Run once (not part of this preparation)

When approved: press **Run once** on the approved pilot plan exactly once.
- Before anything is claimed, the run is refused if the worst-case estimate exceeds 12 requests or $1.00, or if a price has expired.
- Afterwards, scan history shows requests, credits, provider USD and cost per verified signal.
- Evaluation follows `docs/lisa/REAL_INTELLIGENCE_2026-12-01.md` §9. Every stored event is labelled correct / wrong company / wrong event / wrong date / not an event / duplicate; the metrics are precision, false-positive rate, duplicate rate, date accuracy, yield and cost per useful signal. No recall claims.

## Close-out and emergency stop

**Close the pilot** (removes the key's authorization; restores LISA to the Fixture Lab only):
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets unset --project-ref jekgwafobrzamoupehnn LISA_FIRECRAWL_API_KEY LISA_PROVIDER_WORKSPACES LISA_RUN_MAX_REQUESTS LISA_RUN_MAX_USD LISA_RUN_MAX_CANDIDATES && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES=88def1a7-a9b8-4445-9ea1-f42aece359bb
```

**Emergency stop at any time.** Every scan is refused before anything is claimed or charged:
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_EMERGENCY_STOP=true
```

## Notes

- **Installer refusal:** while pilot settings exist, the LISA installer refuses to run, by design (it refuses LISA provider names). Close the pilot first.
- **Optional pre-pilot redeploy:** the acceptance fixes on `fix/v6-acceptance-minor` (`7a2648cb`) are not required for the pilot. They do make the evaluation easier: LISA lists every evidence URL and reports new versus merged counts. To deploy them first (separate approval; `pilot-chat`, `daily-brief`, `lead-pipeline`, then restart the frontend from the same commit):
```bash
cd ~/agentory-brain-test && git fetch origin fix/v6-acceptance-minor && scripts/test-env/brain-test deploy-fn --ref 7a2648cbadc9e05e70e628f1294cca54639b9db1 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```
