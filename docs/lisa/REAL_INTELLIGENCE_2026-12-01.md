# LISA: real market intelligence engine (2026-12-01)

**Branch:** `claude/lisa-real-intelligence`, based on `claude/brain-v2-integration` @ `76da2f30`. Not merged and not deployed.

**Scope:** LISA's collection engine, providers, verification, cost and monitoring, plus the Signals UI. The parallel ATLAS session owns pilot-chat, sourcing, screening, Lead Library and the Markdown renderer; none of those are changed here.

## Status legend

| Level | Meaning |
|---|---|
| **Implemented** | Code exists on this branch. |
| **Locally tested** | Deno unit tests and the real Postgres/PostgREST contract lane pass in this container. |
| **Hosted fixture verified** | Ran on Brain TEST in fixture mode. *Nothing in this update has reached this level yet* (stopped at the deployment gate). |
| **Real-provider verified** | Ran against Firecrawl or Apify. *Nothing has* (no paid call was made). |
| **Production ready** | *Nothing is.* |

| Area | Implemented | Locally tested | Hosted fixture | Real provider |
|---|---|---|---|---|
| Categories A–F extraction (expansion, hiring postings, funding, leadership, technology, competitor) | ✅ | ✅ | — | — |
| Source classes, wire/syndication handling, URL/name normalization | ✅ | ✅ | — | — |
| Dedupe (deterministic + syndication), legacy-key adoption | ✅ | ✅ (memory store + real DB) | — | — |
| Firecrawl news+web adapter (`tbs`, country, relative dates) | ✅ | ✅ (recorded responses) | — | ❌ |
| Apify jobs adapter (provider-side caps) | ✅ | ✅ (recorded responses) | — | ❌ |
| Cost model, per-run caps, fail-closed pricing, candidate cap | ✅ | ✅ | — | — |
| Recurring lifecycle (DB + pure scheduler), emergency stop | ✅ | ✅ (real DB + 28-day simulations) | — | — |
| Signals UI (sources, explanations, gaps, schedule, cost, providers, fixture banner) | ✅ | ✅ (presenter + source checks) | — | — |

## 1. Provider architecture

```
Company Brain (industries, geography, jobs_to_watch, triggers.hiring, competitors, exclusions)
   │
   ▼  collectors.planQueries (≤ 12 queries/plan, category date windows)      planJobSearch (≤ 3 watched titles, 30 days)
SearchSource ── firecrawlSource  (POST /v2/search, sources news+web, tbs, country)
JobPostingSource ── apifyJobsSource (curious_coder/linkedin-jobs-scraper, run-sync, maxItems + maxTotalChargeUsd)
   │                                   (both are explicit: providerReadiness; there is no fallback provider)
   ▼  RunCostMeter.reserve (worst case) → CallBudget.authorize (credit ledger) → call → settle both
extract / extractJobPosting → buildSignals (normalizeUrl, markSyndication, verify, relevance) → rpcSignalStore
   │                                                     (legacy dedupe key adopted when found)
   ▼
lisa_record_signal → signal_events / signal_event_evidence (canonical, unchanged) → lisa_verification_of recount
```

**Seams.**
- `SearchSource` and `JobPostingSource` are in `supabase/functions/_shared/lisa/types.ts`.
- The fixture source is `fixtureMode.ts`.
- `selectLisaSource` keeps fixture mode exclusive to listed fixture workspaces. A fictional company is never researched live, even if a key is set.

## 2. Capability matrix (inspected in code; prices checked against provider pages)

| Capability | Provider in code | Status for LISA | Notes |
|---|---|---|---|
| Search: web | Firecrawl `/v2/search` (`providers.ts:firecrawlSource`) | **Implemented, missing credentials** (no `FIRECRAWL_API_KEY` on Brain TEST, by design) | Same endpoint Radar uses. |
| Search: news | Firecrawl `sources:[{type:"news"}]` | **Implemented, missing credentials** | Snippet → description; the relative date ("3 months ago") becomes `published_precision: approximate`, and a date stated in the text wins over it. |
| Company website / announcements | Firecrawl web results on the company domain; `sourceType()` → `company_site` | **Partial** | No crawler of company newsrooms. Announcements arrive only through search results. |
| Press releases (wire) | Firecrawl results on PR Newswire, Business Wire, GlobeNewswire… | **Implemented** (classification) | Treated as the company's own word (`press_release`), never as independent. |
| Job postings | Apify `curious_coder/linkedin-jobs-scraper` (`providers.ts:apifyJobsSource`) | **Implemented, flag-disabled + missing credentials** | Needs `LISA_JOBS_PROVIDER=apify` and `APIFY_API_TOKEN`. Reuses ATLAS's URL builder and normalizer read-only. |
| Other job actors (Indeed, Glassdoor, YC, ATS) | `actorRegistry.ts` (ATLAS) | **Not used by LISA** | Owned by ATLAS sourcing. Adding one is a new `JobPostingSource`. |
| Funding databases (Crunchbase, PitchBook…) | — | **Missing provider** | Funding comes from news/wire text only; amount, currency and round only when stated. |
| Leadership (structured) | — | **Missing provider** | From news/wire text only. A vacancy is never an appointment. |
| Technology (technographics) | — | **Missing provider** | Explicit adoption language only, never job-ad skills. |
| Competitor monitoring | Firecrawl queries on Brain competitors | **Implemented** (launch, funding, expansion…) | Competitor `pricing`, `website_change`, `acquisition` and `partnership` are **not implemented** (no page-diff source); they are reported as such and never silently dropped. |
| Fixture | `syntheticFixtureSource` | **Implemented, hosted-verified at 76da2f30** | `.example.test` hosts, 0 credits. Texts reworded so the new syndication check keeps them independent. |

**Verified provider facts** (official pages, read 2026-12-01; recorded in `costModel.ts:PRICE_TABLE` with `verified_on` and `expires_on = 2027-03-01`):

- **Firecrawl `/v2/search`**:
  - Parameters: `query` up to 500 characters; `limit` (default 10, max 100, per source); `sources` web / news / images; `tbs` (`qdr:h/d/w/m/y`, `cdr:`, `sbd:1`); `country` (default US); `location`; `timeout`.
  - Response: `data.web[]` and `data.news[]` (news items carry `snippet` and a relative `date`), plus `creditsUsed`.
  - Cost: **2 credits per 10 results per source, rounded up**, plus 1 credit per page only when scraping (LISA does not scrape).
  - Rate limits: Free 10/min, Hobby 100/min, Standard 500/min.
- **Firecrawl plans**:

  | Plan | Price per month | Credits per month |
  |---|---|---|
  | Free | $0 | 1,000 |
  | Hobby | $19 | 5,000 |
  | Standard | $99 | 100,000 |
  | Growth | $399 | 500,000 |
  | Scale | $749 | 1,000,000 |

  Auto-recharge is $5 per 1,000 credits (Hobby) or per 2,000 (Standard). Credits do not roll over except on Scale. No per-credit list price exists, so LISA uses the **worst documented rate, $0.005/credit**, unless `LISA_FIRECRAWL_USD_PER_CREDIT` is set.
- **Apify `curious_coder/linkedin-jobs-scraper`**: pay per event, **"from $1.00 / 1,000 results"**, so $0.001 per result is a floor, not a ceiling. LISA therefore also sets `maxTotalChargeUsd` on the run. The Apify Free plan includes **$5 of usage per month**.

## 3. Recommended provider configuration (minimal, cost-efficient)

| Need | Choice | Why |
|---|---|---|
| News + web events (expansion, funding, leadership, technology, competitor) | **Firecrawl Free** for the pilot; **Hobby** ($19/mo, 5,000 credits) if it continues | One provider covers news and web with date windows. A 12-query run costs 48 credits, so Free covers about 20 runs a month. |
| Job postings (hiring A/B) | **Apify Free** ($5/mo usage) with `curious_coder/linkedin-jobs-scraper` | Structured postings with `postedAt`. 25 results ≈ $0.025. Already integrated by ATLAS. |
| Funding / technographic databases | **None** for now | Expensive. Evaluate only if the pilot shows news-based funding misses too much (we cannot measure recall; see §9). |
| Model | **None** | The engine is deterministic: `model_usd` = 0 and is reported per run. |

Settings for a live run (not set anywhere today):

- `FIRECRAWL_API_KEY`
- `LISA_JOBS_PROVIDER=apify` and `APIFY_API_TOKEN` (optional)
- `LISA_RUN_MAX_REQUESTS=15`, `LISA_RUN_MAX_USD=1.00`, `LISA_RUN_MAX_CANDIDATES=30`
- `LISA_V2_SCHEDULE_ENABLED` stays **unset**.

## 4. What was implemented (code references)

**Source quality.** `supabase/functions/_shared/lisa/sourceQuality.ts` provides:
- `normalizeUrl`: strips tracking parameters, AMP, `www.`/`m.`, fragments and trailing slashes, and sorts the query string.
- `normalizeCompany`: removes legal suffixes, a leading "The", and treats `&` as "and".
- `isWireService` and `carriesWireMarker`.
- `markSyndication`: compares the whole text with word 3-shingle Jaccard ≥ 0.6, never the headline alone, because outlets reuse release headlines over their own reporting.
- `sourceClass` and `SOURCE_CLASS_LABEL`.

**Extraction** (`extract.ts`):
- **A. Expansion:** plants, distribution centers, offices, R&D, stores, market entry, acquisitions with facilities, and capacity increases. Speculation is dropped ("considering", "may", "reportedly"). The stage (announced, under construction or completed) is read from every facility sentence. "To build" and "will build" are now recognised; before this change they were missed.
- **B. Hiring:** `extractJobPosting` keeps company, title, URL (normalized), posting date, location, employment type, description excerpt and provider job ID. Closed, out-of-window, undated, duplicate and unwatched postings are dropped. Watched titles come from `jobs_to_watch ∪ triggers.hiring`, never from personas (`pipeline.ts:collectContext`).
- **C. Funding:** amount, currency and round only when stated. EUR is never relabelled as USD. An undisclosed amount is recorded as undisclosed, not as a number.
- **D. Leadership:** a confirmed appointment or departure. An open role is dropped as `vacancy_not_appointment`. "X is hiring / searching for" is now attributed to the company, so a vacancy gets that reason instead of `no_company`.
- **E. Technology:** explicit adoption only. A skill mentioned in a job ad is dropped as `skill_mention_not_adoption`.
- **F. Competitor:** queries from the Brain competitor list. Events are `subject_type: competitor` with `competitor|…` dedupe keys, kept apart from prospects. "launches new maintenance platform" is now recognised; before, only proper product names were.

**Verification and identity** (`verify.ts`):
- Wire releases are self-reported.
- Structured postings get the level `provider_structured` (medium confidence).
- Event identity is facility class + place + year, and per-category for the others.
- `legacyDedupeKey` lets `persistence.ts` adopt an event stored under the previous key format, so the hosted Kestrel event is not forked.

**Relevance** (`relevance.ts`): an exclusion with a legal suffix ("Ostrava Metals, Inc.") now excludes "Ostrava Metals". The shared `matchExclusion` used by ATLAS is unchanged.

**Pipeline** (`pipeline.ts`):
- Evidence is de-duplicated by normalized URL.
- Syndication is marked before verification.
- The jobs pass is budgeted.
- The cost meter reserves the worst case before every call and settles on reported credits.
- The emergency stop or a cancellation is checked before every call, and so is the candidate cap.
- A 429 stops the run (no retry storm).
- Counts include `queries_completed`, `job_results`, `merged_sources`, `verified` and `cost`.

**Providers** (`providers.ts`):
- `firecrawlSource` (news + web, `tbs`, country, 401/402/429 named, a 429 charges nothing).
- `parseRelativeDate`.
- `apifyJobsSource`, which sends both `count` and `limitPerSource` (see §10), with `f_TPR` set for the posting window, `maxItems` and `maxTotalChargeUsd`.
- `providerReadiness`, which reports names only, never values.

**Cost model** (`costModel.ts`): `PRICE_TABLE`, `priceFor` (returns `price_expired` or `price_unknown`), `firecrawlSearchCredits`, `estimateRun`, `RunCostMeter` (request and USD caps, reservations, stop) and `costPerVerified`.

**Scheduler** (`scheduler.ts`, pure): `decide`, `applyDecision`, `duePlans` (schedule flag, emergency stop, concurrency, per-period cap), `afterRun` (backoff of 6h × 2^(n−1), capped at the cadence; degraded after 3 failures) and `simulate`.

**Held migration** `supabase/migrations-held/20261201120000_lisa_real_intelligence.sql`, with rollback:
- Plan statuses gain `cancelled` and `degraded`.
- Schedule columns are added.
- `monitoring_plan_decide` gains `cancel` and `resume`. `activate` and `resume` refuse a one-time plan, and the target guard is kept.
- `monitoring_plan_record_run` is service-role only.
- The `lisa_verification_of` recount treats `press_release` as self-reported and gives `provider_structured` its own level. Syndicated copies were already outside the independent count.

**`lisa-monitor` handler** (`supabase/functions/lisa-monitor/handler.ts`):
- `LISA_EMERGENCY_STOP` refuses `scan_now`, `run_plan` and `tick` before any claim.
- A new read-only `status` action.
- A worst-case `cost_cap` check before claiming. A malformed USD cap counts as $0.
- The explicit jobs source.
- `LISA_RUN_MAX_REQUESTS`, `LISA_RUN_MAX_USD` and `LISA_RUN_MAX_CANDIDATES`.

**Signals UI:**
- `src/lib/lisaRealView.ts` is the presenter.
- `CanonicalSignalCard.tsx` shows:
  - sources with their class;
  - why the event has its verification level;
  - "Confidence the event is real", kept apart from ICP relevance;
  - qualification gaps.
- `SignalsFeedList.tsx` shows the banner "Test fixture — no verified real market events" when every signal is a fixture.
- `MonitoringPlansPanel.tsx` shows provider availability, the schedule line, Resume, Cancel plan and scan cost.
- `useMonitoringPlans.ts` adds the new statuses and decisions, and reads `*` so it still works without the migration.

**LISA → ORION** (`collab/lisaToOrion.ts`): adds the new categories. A structured posting travels as `single_source`, so ORION never treats it as confirmed. The shared contract is unchanged.

## 5. Dedupe results (tests 8, 13–16, plus the DB recount)

| Case | Result |
|---|---|
| Same URL with `utm_*` / `fbclid`, `www.`, `/amp`, `#fragment` | One evidence row (`normalizeUrl`). |
| Three outlets with one shared wire text | One origin. Copies are `syndicated`; level `single_source`, not corroborated. |
| Outlets with different headlines and their own reporting | One event, corroborated by 2 independent publishers. |
| "Kestrel Fabrication, Inc." / "The Kestrel Fabrication Co." / "KESTREL FABRICATION LLC" | One company identity. |
| Different events from one company (a new DC in Dayton vs a plant in Toledo) | Separate events (facility class + place). |
| Repeated scan | `new` 1, then `duplicate` 1. One stored event, and review state is kept (same row). |
| Three concurrent passes | One stored event (the DB path is also covered by the existing `lisa_record_signal` contract tests). |
| Same event in two workspaces | Two events (no cross-workspace dedupe). |
| Previous key format (hosted Kestrel event) | Adopted by `legacy_dedupe_key` lookup; not forked. |

**Kestrel re-run.** The fixture replay through the real database (contract test "Recount") stores one event. Wire and syndicated evidence add no independent source.

## 6. Recurring monitoring readiness

**Lifecycle:**
- draft → approved → active ⇄ paused.
- active → degraded after 3 consecutive failures → resume.
- Any non-final state → cancelled.
- draft → rejected.

Activation is explicit (edit role) and only for daily or weekly plans. Every transition goes through `monitoring_plan_decide`, which checks the caller's live role.

**Safeguards:**
- **No external cron.** `tick` needs the service key **and** `LISA_V2_SCHEDULE_ENABLED=true`, which is unset everywhere. The installer refuses to proceed if it is set.
- **Bounded retries:** 6h, then 12h, then degraded; the subject is disabled. A 28-day simulation of an always-failing plan makes exactly 3 attempts.
- **Limits:** per-tick concurrency, a per-period run cap, per-run request, USD and candidate caps, idempotent run keys (`lisa_claim_scan_run`), and the emergency stop.

**Verdict.** The lifecycle is ready for a **locally simulated** schedule. It is **not ready to activate**: no hosted run exists yet, no real-provider data has been seen, and a scheduler caller (tick → `duePlans` → `monitoring_plan_record_run`) still needs wiring and approval.

## 7. Cost model

Each run records the following:
- queries planned, attempted and completed;
- provider requests;
- Firecrawl credits;
- job results;
- candidates (observations);
- rejected items, by reason;
- duplicates;
- events inserted and verified;
- provider USD and model USD (0);
- cost per verified signal.

Credits and USD are separate fields. Provider USD is `null` ("unknown") when a price is unknown; it is never shown as $0.

## 8. Tests

| Suite | Result |
|---|---|
| `tests/edge-functions/_shared/lisa/realIntelligence.test.ts`: required scenarios 1–24 | 24/24 |
| `tests/frontend/signalsRealIntelligence.test.ts`: scenario 25 (Signals UI) | 8/8 |
| `tests/db-contract/lisaRealIntelligence.contract.test.ts` (real Postgres + PostgREST + RLS) | 6/6 |
| `tests/edge-functions/lisaMonitorHandler.test.ts` (+4: emergency stop, status, cost cap, jobs) | 17/17 |
| Full edge suite | **10,486 passed, 0 failed** |
| Full frontend suite (`npm run test:ui` flags) | 844 passed, 1 failed: `signalsPage.test.ts` needs `--allow-env`. This is **pre-existing at 76da2f30** (same failure there); with `--allow-env` it passes 10/10. |
| Full DB contract lane (real Postgres 17 + PostgREST) | **508 passed, 0 failed** |
| `tsc` (app) | 23 errors, the pre-existing baseline (2 new ones in `lisaToOrion.ts` fixed) |
| eslint on changed files | clean |

## 9. Live pilot proposal (prepared, NOT run). Approval gate.

**Workspace:** a **new, non-fixture pilot workspace** on Brain TEST (for example "LISA Pilot"), not Northwind and not the fixture workspace. Its Company Brain:
- target customer: US manufacturing and distribution, B2B, 10–200 employees;
- `jobs_to_watch`: Account Executive, Sales Manager, Plant Manager;
- exclusions: Consumer retail.

**Plan:** one ICP plan, `frequency: once`, categories expansion, hiring, funding and leadership. The query plan is bounded at 12, inside the requested 10–15.

| Item | Bound | Cost |
|---|---|---|
| Firecrawl searches | 12 queries × (news + web) × limit 10 → 4 credits each | **48 credits**. Worst case $0.24 at $0.005/credit; **$0 billed on the Free plan** (1,000/month). |
| Apify job postings | 1 run, max 25 results, `maxTotalChargeUsd` ≈ $0.035 | about $0.025–0.035. **$0 billed within Apify Free's $5/month.** |
| Model | none | $0 |
| Candidates | stop collecting at 30 | — |
| **Worst-case total** | per-run cap **$1.00** (proposed, needs approval) | **≈ $0.28 worst case; $0 minimum viable on free tiers** |

**Expected yield:** 5–10 verified events. This is a goal, not a promise. A result of zero is reported as zero.

**Evaluation (no recall claims):**
1. Export every candidate, stored event and dropped item (with reason) to a reviewable sheet: URL, excerpt, date, class, level and relevance.
2. A person labels each stored event *correct / wrong company / wrong event / wrong date / not an event / duplicate*.
3. Metrics:
   - **precision** = correct ÷ stored;
   - **false-positive rate**;
   - **duplicate rate** = duplicates ÷ stored;
   - **date accuracy** = correct dates ÷ dated events;
   - **yield** = verified ÷ queries;
   - **freshness** = median event age;
   - **cost per useful signal** = provider USD ÷ events labelled correct and relevant.
4. Recall is **not** measured: there is no ground truth set.

**Approval gate.** All of these are required before anything runs:
1. Owner approval of the pilot workspace and the $1.00 cap.
2. The owner creates the keys as **Brain TEST secrets** (never in chat): `FIRECRAWL_API_KEY`, and optionally `APIFY_API_TOKEN` + `LISA_JOBS_PROVIDER=apify`.
3. The installer's forbidden-secret check is lifted **for that one run only**.
4. `LISA_V2_WORKSPACES` lists only the pilot workspace.
5. `LISA_FIXTURE_WORKSPACES` does **not** list it.

## 10. ATLAS compatibility notes

**Nothing ATLAS owns was edited:**
- pilot-chat;
- `monitoringPlan.ts`;
- `signalHandoff.ts`;
- `specialistTurns.ts`;
- `workforceIntelligence.ts`;
- `brainMemoryModel.ts`;
- `curiousCoderJobsInput.ts`;
- `apifyJobsNormalizer.ts`;
- `actorRegistry.ts`;
- the Markdown renderer;
- Lead Library.

**Apify input discrepancy (for the ATLAS owner).** The actor page documents **`limitPerSource`**, but ATLAS's `buildCuriousCoderLinkedInJobsInput` sends **`count`**. LISA sends both and also caps with `maxItems` and `maxTotalChargeUsd`. ATLAS should confirm which field the actor honours, because an ignored `count` would let ATLAS runs return more items than intended (still bounded by `maxItems`).

**Collaboration contract.** `contract.ts` has no `provider_structured` level. LISA maps it to `single_source` in `lisaToOrion.ts`. The ATLAS research handoff RPC (`agent_collaboration`) still accepts only `corroborated` and `self_reported`, so a structured job posting alone is **not** eligible for ATLAS research. Making it eligible would be a contract change to agree with ATLAS.

**Evidence rows.** `lisa_record_signal` sets the per-row `verification_status = self_reported` only for `company_site`; a `press_release` row stays `unverified`. The event-level recount is correct. Changing the row would mean replacing `lisa_record_signal`, which was not done.

**Deployment.** The installer deploys **`lisa-monitor` only**. pilot-chat, run-radar-scan and run-monitoring-scan bundle no file changed here (checked with `deno info`), so no competing pilot-chat is deployed.

**Test-merge with `origin/integration/unified-brain-atlas-v5` @ `6b0f66cdf`** (throwaway worktree, not pushed): merges **cleanly, with no conflicts**. On the merged tree: full edge suite 10,527 passed / 0 failed; full frontend suite (with `--allow-env`) 859 / 0; LISA + signals + collab + workforce + handler suites 412 / 0; `tsc` 23 (baseline).

## 11. Guarded Brain TEST install (requires approval; not run)

Run these on the owner's machine with the Keychain-scoped access the `brain-test` wrapper provides.

1. Read-only preflight and dry run:
   ```bash
   scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb
   ```
2. Install. The previous four migrations are skipped; this applies only `20261201120000_lisa_real_intelligence` in one transaction, deploys `lisa-monitor`, and re-sets the same four workspace-scoped fixture flags. It refuses if `LISA_V2_SCHEDULE_ENABLED`, `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN` or `LISA_JOBS_PROVIDER` is set. Postflight checks the new function, its grants and the schedule columns, and that the Northwind counts are unchanged.
   ```bash
   scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
   ```
3. Restart the local UI:
   ```bash
   scripts/test-env/brain-test ui
   ```
4. Retest in the fixture workspace:
   - The feed shows **"Test fixture — no verified real market events"**.
   - Card details list sources with their classes.
   - The plans panel shows "Fixture mode: synthetic test data only…".
   - Run once on an approved plan charges 0 credits; the Kestrel event stays one event.
   - Cancel works on an approved plan, and Activate is refused for a one-time plan.

**Rollback:**
- `supabase/migrations-held/rollback/20261201120000_lisa_real_intelligence.down.sql`. It refuses while any plan is cancelled or degraded.
- Redeploy the previous `lisa-monitor`.

## 12. Blockers and open items

- **Hosted verification:** waiting on approval of the install above.
- **Live pilot:** waiting on the §9 approval gate and provider keys. No paid call has been made.
- **Recurring activation:** a scheduler caller is not wired, and must not be until hosted and live results exist.
- **Apify input field** (`count` vs `limitPerSource`): ATLAS to confirm.
- **Missing providers** (funding databases, technographics, structured leadership): not needed for the pilot.
- **Competitor pricing and website-change monitoring:** not implemented (needs a page-diff source).
