# D1 acceptance run: budget, approvals, stop rules and stage log (2026-12-19)

- **Where:** Brain TEST `jekgwafobrzamoupehnn`, Northwind workspace `b808bdab-…`.
- **Deployed:** lead-pipeline v21 and lisa-monitor v26, both at `a1ab8baa`. pilot-chat v36 at `6b869e7` (Account 1).
- **Monitor (read-only):** `scripts/test-env/d1-spend-snapshot.sh <since>`, run after every stage.
- **Restrictions:** D2 stays offline, atomic writes stay off, no contact enrichment, no outreach,
  no recurring monitoring.

## Baseline (read-only, 06:4x UTC)

| Item | Value |
|---|---|
| Model meter (30 days, `lead_model_calls`) | **$0.2534** of $0.50, **headroom $0.2466**. 161 calls, 0 unpriced. Next roll-off: 12-28 (−$0.0111). |
| Platform credits | 36, 0 reserved |
| LeadOcean | connected, 953 records left |
| Apify | **not connected** (needed only for stage 3) |
| Plan `613fe2de` | draft, once, expansion, plants only (`manufacturing_confirmed`), `lisa-instructions-2`. Bound: 2 searches, 6 reads, 8 credits, provider $0.07, model $0.03. Unchanged from the snapshot taken before compaction. |
| Signals / leads | 17 signals, 10 leads (0 with `signal_id`), 4 earlier LISA runs (last 12-09) |
| Runtime check | D1 rehearsal + stored-record tests pass on `a1ab8baa` (11/11). |

## Budget, recalculated

**Only chat consumes the $0.2466 headroom.** `authorizeModelSpend` meters `lead_model_calls`, and
only pilot-chat and the other chat functions write there. LISA, the ATLAS hand-offs and
verification never touch the ceiling; each has its own hard cap (below).

| Stage | Hard bound | Counted by the ceiling? | How it is measured |
|---|---|---|---|
| 1 LISA scan | Firecrawl ≤ 14 credits ≈ **$0.07**, model ≤ **$0.03**, run total ≤ **$0.12** (`LISA_RUN_MAX_TOTAL_USD`), **≤ 8 platform credits** | no | `lisa_scan_runs` (credits, `model_usd`, `counts.cost`), credit balance |
| 2 hand-off #1 | Model ≤ **$0.013** per plan: the interpreter (gpt-5.6-luna, 4,000 output tokens) costs ≤ $0.0056 and the advisor ≤ $0.0010, each with one transient retry. LeadOcean ≤ **5 records**. Apify **$0**. | no | LeadOcean in `provider_usage_ledger`. Model: **unrecorded on `a1ab8baa`**; recorded in the logs after A2c. |
| 2 hand-offs #2–5 | ≤ **$0.053** model, ≤ **20 records** (+ $0.013 for each re-plan) | no | as above |
| 3 verification (≤ 5) | Apify ≤ **$0.25**, model ≤ **$0.10** (the approval's caps; hard limits $1 / $0.50) | no | Apify run receipts. Model is only an estimate (calls × $0.01, `actual: null`). |
| 5 ORION | ≤ **$0.12** reserved (2 turns at 3× the worst observed turn, $0.0194) | **yes** | the meter, after each turn |

- **Worst case for the whole pilot:** ≈ **$0.66**, plus 8 platform credits and ≤ 25 LeadOcean records.
  Of that, only ORION's ≤ $0.12 counts against the $0.2466 headroom.
- **Ceiling reserve:** stop all chat when headroom falls below **$0.06**. That is 3× the worst
  observed turn and more than one route-capped call ($0.05). The ceiling is checked before each turn,
  so this keeps one turn of margin.
- **Usable for chat:** $0.2466 − $0.06 = **$0.1866**. Every operator chat turn during the pilot draws
  from this same pool.
- **ORION is re-measured after its first turn.** Account 1's ORION revision `c2b0c9d` (not yet
  deployed) may regenerate a non-conforming answer, which adds calls. If turn 1 costs more than
  $0.06, stop and recalculate before turn 2.

## Approvals for each stage (each separate; nothing runs without it)

1. **Stage 1, the first paid scan.** You approve plan `613fe2de` in the UI, then press **Run once**.
   Maximum: 2 searches, 6 source reads, **8 platform credits, ≤ $0.12** provider + model.
2. **Before stage 2, optional A2c.** Redeploy lead-pipeline from `b50a22fa` so hand-off model calls
   are logged. It is log only, with no behaviour change. Rollback is `a1ab8baa`.
   - Without A2c, hand-off model spend stays a hard bound, not a measurement.
3. **Stage 2, hand-off #1 only.** Approve one `qualify_company` plan (`requested_count` 1, ≤ 5
   LeadOcean records, Apify $0).
4. **Stage 2, hand-offs #2–5.** These are approved one at a time, and only after hand-off #1 passes
   its acceptance checks.
5. **Stage 3.** Needs A3 (Apify connected); see the guide below. You approve one verify plan.
6. **Stage 5.** One ORION turn, then re-measure before the next.

## Stop rules (any one of these stops the run; nothing is retried automatically)

- **Unexpected cost:** an estimate over its cap; `cost_cap` or `budget_refused`; credits dropping by
  more than the run reports; LeadOcean records above the approved number; an Apify receipt above its
  cap.
- **Failures:** a provider error; `persist_failed` > 0.
- **Bad evidence:**
  - a signal with no original https source;
  - a `source_reported` date whose `date_precision` is `approximate`;
  - a company domain equal to the source host or a wire service.
- **Broken hand-off records:** a hand-off lead without `signal_id`; any write outside Northwind.
- **Capability blockers:** `apify_not_connected`, `handoff_unavailable` or `approvals_unavailable`.
- **Ceiling:** headroom below $0.06 before any chat turn.

## Connecting Apify to Northwind (A3), without exposing the key

1. **Create the key at Apify,** signed in to **your own** Apify account (console.apify.com →
   Settings → API & Integrations).
   - Create a **new** token named, for example, `agentory-northwind-test`.
   - If Apify offers a scoped token, restrict it to the actors verification uses:
     `harvestapi/linkedin-company` and `apify/website-content-crawler`.
   - The full allowlist the pipeline accepts adds `harvestapi/linkedin-company-search`,
     `harvestapi/linkedin-job-search`, `harvestapi/linkedin-company-posts` and
     `harvestapi/linkedin-profile-posts`.
   - Agentory's connection check reads `/v2/users/me`. If a scoped token fails that check, keep the
     scope and also allow reading account info. If that isn't offered, use an unscoped token and set
     a low monthly usage limit in Apify's billing settings, for example $5.
2. **Copy the token straight into Agentory.** In the local TEST UI (`http://localhost:8101`),
   signed in as the Northwind owner, go to Settings → Integrations → Lead data providers → **Apify**
   → Connect, and paste it there. The key goes server-side into Vault. Only a fingerprint is stored
   in `workspace_provider_connections`, and Agentory never displays it again.
3. **Never paste the key anywhere else:** not into chat, not into a file or terminal, not into a
   project secret. `APIFY_API_TOKEN` stays unset.
4. **Tell me when it is connected.** I check read-only that the Northwind row shows `apify` /
   `connected` with a fingerprint, and that no other workspace has gained a connection.
5. **Rollback:** Disconnect in the same screen, then revoke the token at Apify.

## Stage log

| Stage | Approved | Ran | Result | Spend (measured) | Headroom after |
|---|---|---|---|---|---|
| 0 baseline | — | 2026-12-19 | ready | — | $0.2466 |
| 1 LISA scan | 06:39 UTC (plan `613fe2de`, Run once) | 06:39:26–38, `ok` | 10 hits → 1 new signal (PG Technologies, unqualified, no date, 0 facts). **STOP:** its source is a `google.com/goto` redirect, not the original article. | 4 platform credits (36→32); provider $0.03; model ≤ $0.003 (worst case; the one read call failed with `http_error`); total $0.033 | $0.2466 (unchanged) |
| 1b LISA scan (re-run after A2d) | 06:48 UTC | 06:53:13–25, `ok` | 10 hits: 6 dropped `redirect_not_original` (fix works), 2 `not_an_event`, 1 `below_significance`, 1 new signal (Lockheed Martin, publisher URL, `source_reported` 2026-10-14 day). Unqualified (outside 10–200 employees). The fact reading failed again (`http_error`). | 3 platform credits (32→29); provider $0.025; model ≤ $0.0029 (worst case); total $0.028 | $0.2466 (unchanged) |
| 1c LISA scan (after A2e) | 07:14 UTC | 07:14:50–15:27, `ok` | Fact reading works: 4 model calls, 0 failures, 26 facts kept, 3 rejected; 4 redirects dropped. 3 new signals, all `unqualified` (ICP fit pending: employee count unknown): Johnson & Johnson (jnj.com newsroom, `source_reported` 2026-12-01 day, 17 facts), Eaton and Fuyao Glass (both from one globalxetfs.com roundup, date `unknown`, 0 facts). | 6 platform credits (29→23); provider $0.04; model **$0.0061 measured** (13,463 in / 2,261 out tokens); total $0.046 | $0.2466 (unchanged) |
| 1d LISA scan (after A2f) | 07:29 UTC | 07:33:09–39, `ok` | The small-company searches work: 3 new signals from small manufacturers. **AmericanMaid Plastics** (plasticsnews.com, Fort Scott KS plant, `source_reported` 2026-11-10 day; US geography and industry confirmed), **Brunk Industries** (dced.pa.gov, $31.7M, 64 jobs, `source_reported` 2026-08-12 day; metal forming), **Gould Industries** (a Facebook video post, date `unknown`, weak). All `unqualified` only because the employee count is unknown. 0 model failures, 18 facts kept. | 4 platform credits (23→19); provider $0.03; model **$0.0029 measured** (2 calls, now also in the function logs); total $0.033 | $0.2466 (unchanged) |
| 2 hand-off #1 (AmericanMaid) | A2g + hand-off 08:40 UTC | 2 `strategy_plan` calls, both **blocked**, nothing bought | Plan 1: the query clause "after its expansion signal" was read as an uncheckable requirement (fixed in `72677d0f`, frontend, live via the local UI). Plan 2: the company itself (`known_companies` → `identity`) has no approved tool to prove it. Only Apify capabilities prove identity and size, and Apify is not connected (A3). | model **$0.0014 measured** (2 × mission_compilation, A2c logging); 0 credits; 0 LeadOcean; 0 Apify | $0.2466 (unchanged) |
| 2b hand-off #1 retry (Apify connected) | 13:14 UTC | 3 `strategy_plan` calls (planning only), all `not_approvable` (HTTP 422); nothing bought | The live mission interpreter files a name-only company as unsupported REQUIRED items ("AmericanMaid Plastics Inc.", "as a customer" / "Qualify … against our ICP"), so no `known_companies` requirement exists for Apify to prove. Not a provider problem: Apify is connected and enabled. | model **$0.0017 measured** (3 × mission_compilation); 0 credits (19); LeadOcean 953 (0 used); Apify $0 | $0.2466 (unchanged) |
| 2 hand-off #1 | | | | | |
| 2 hand-offs #2–5 | | | | | |
| 3 verification | | | | | |
| 5 ORION | | | | | |

### Stage 1 findings (2026-12-19)

- **Source URLs are Google News redirects.** 8 of the 10 search hits had a `https://www.google.com/goto?url=…`
  URL (Firecrawl news results). The saved signal stores that redirect as `source_url`, so the stop rule
  "a signal with no original https source" applies. No hit carried a date, so `occurred_at_basis` is
  correctly `unknown`.
- **Reading was weak:** 3 pages planned, 2 read (1 blocked, 1 too little text). The one extraction
  call failed (`http_error`), so no facts were kept. The model spend is the worst-case estimate.
- **Nothing to hand off:** the only new signal is `unqualified`, and its source is not the original.
  Stage 2 is not started.
- **Fix needed before the next scan (offline, then a lisa-monitor redeploy that needs approval):**
  refuse or resolve aggregator redirect URLs (`google.com/goto`, `news.google.com`) before a hit can
  become a signal, and prefer the web results that carry the publisher's URL.

### A2d: lisa-monitor redeploy with the redirect fix (needs approval)

- **Code:** `5bf1a5fb`. Redirect links are unwrapped when they carry the publisher URL; otherwise they are
  dropped as `redirect_not_original` before they can become a signal.
  Tests: `tests/edge-functions/_shared/lisa/d1RedirectSource.test.ts`.
- **Deploy:** `brain-test deploy-fn --ref 5bf1a5fb --confirm jekgwafobrzamoupehnn lisa-monitor`.
  Rollback: `--ref a1ab8baa`.
- **Expected effect on the next scan:** most Firecrawl news results are dropped, because they are
  opaque Google links. The scan then leans on the web results, which carry publisher URLs. It may
  find fewer signals for the same 8 credits.
- **The existing signal `34855bc3` (PG Technologies) keeps its redirect source.** The database is
  read-only for me. It is unqualified and must not be handed off.
- **A2d applied 2026-12-19 06:46:58 UTC:** lisa-monitor v27 runs `5bf1a5fb` (deploy-status CURRENT).
  An unauthenticated request gets 401; a request with the publishable key gets the function's own 400
  `workspace_id must be a uuid`, so it boots. No secret was changed. lead-pipeline stays at `a1ab8baa`
  (A2c not approved).

### Stage 1b finding: every hosted source reading has been refused since 2026-12-09

- **Cause:** `sharedFactModel` wrapped `EXTRACTION_SCHEMA` (already `{name, schema}`) a second time. The
  request carried `json_schema.schema = {name, schema: {…}}`, which is not a JSON Schema, so OpenAI
  answered non-2xx and LISA counted `model_failures.http_error`.
- **Effect:** no hosted LISA signal has ever had extracted facts, so every one is `unqualified`, and
  ATLAS has nothing qualified to take. The fixture tests inject their own FactModel, so none of them
  built this request.
- **Fix:** `2956c4ab` sends the schema itself. lisa-monitor also passes a logger to the fact model (log only).
  Test `d1FactModelSchema.test.ts` captures the real request body and checks it against strict
  structured-output rules; it fails on the old code.
- **A2e (needs approval):** `brain-test deploy-fn --ref 2956c4ab --confirm jekgwafobrzamoupehnn lisa-monitor`.
  Rollback: `--ref 5bf1a5fb`.
- **Cost impact:** a reading that is no longer refused is billed. The bound is unchanged:
  `max_model_usd` $0.03 per run, which the run meters before each call.
- **A2e applied 2026-12-19 07:13:24 UTC:** lisa-monitor v28 runs `2956c4ab` (deploy-status CURRENT).
  An unauthenticated request gets 401; a request with the publishable key gets the function's own 400,
  so it boots. No secret was changed. Rollback: `--ref 5bf1a5fb`.

### Stage 1c: fact reading fixed; nothing in the ICP yet

- **The A2e fix is confirmed live:** `model_failures` {}, `facts_kept` 26, and the model cost is
  measured, not a worst-case estimate.
- **The J&J company domain is correct.** `jnj.com` equals the source host because the source is the
  company's own newsroom (`source_type` company_site). That is not the publisher-domain case the stop
  rule targets.
- **Every result is a large enterprise.** The two generic queries ("manufacturer announces new
  manufacturing plant United States", "… expands production capacity …") surface Lockheed, J&J, Eaton
  and Fuyao, all far above the plan's 10–200 employees. LISA marks them unqualified because the
  employee count is unknown; ATLAS would reject them on size.
- **Stage 2 decision:** handing off one of these (e.g. J&J) would test the hand-off interface: a lead
  with `signal_id`, ≤ 5 LeadOcean records, model ≤ $0.013. The expected verdict is "outside ICP". A
  qualified small-manufacturer hand-off needs better-targeted queries first.

### A2f: small-company expansion queries (needs approval)

- **Code:** `d0ec685c`. For a target with ≤ 500 employees (plan `613fe2de` is 10–200), expansion
  searches become:
  - "manufacturer to invest million create jobs new facility economic development United States"
  - "family-owned OR privately held manufacturer expands plant adds jobs United States"

  These **replace** the two generic queries, so the plan still makes **2 searches**: the stored plan
  has no `max_searches`, and its approved bound was counted from this list. Large and unsized targets
  keep the V2.2 queries.
- **Tests:** `d1SmallTargetQueries.test.ts` (this plan's exact target; count never grows). The D1
  rehearsal still bounds the run to ≤ 2 searches, ≤ 6 reads and ≤ 8 credits.
- **Deploy:** `brain-test deploy-fn --ref d0ec685c --confirm jekgwafobrzamoupehnn lisa-monitor`.
  Rollback: `--ref 2956c4ab`.
- **No plan change:** queries are built at run time from the plan's target.
- **A2f applied 2026-12-19 07:26:57 UTC:** lisa-monitor v29 runs `d0ec685c` (deploy-status CURRENT).
  An unauthenticated request gets 401; a request with the publishable key gets the function's own 400,
  so it boots. No secret was changed. Rollback: `--ref 2956c4ab`.

### Stage 2 proposal: hand-off #1

- **Candidate: AmericanMaid Plastics,** signal `fbe1521b`.
  - **Source:** trade press, an original article dated by the source.
  - **Confirmed:** US geography and industry.
  - **Only gap ATLAS can close:** employee count.
- **Runner-up: Brunk Industries** (`73749b8c`, a Pennsylvania DCED release).
- **Bound:** Qualify with ATLAS, `requested_count` 1, ≤ 5 LeadOcean records, Apify $0, model ≤ $0.013.
  - The model spend is measured only if A2c (lead-pipeline logging at `b50a22fa` or later) is
    deployed first.
- **Acceptance checks:**
  - the lead carries `signal_id` = `fbe1521b-…`;
  - LeadOcean records ≤ 5;
  - the verdict reflects the employee count found;
  - nothing is written outside Northwind;
  - no enrichment or outreach.
- **A2c applied 2026-12-19 07:48:03 UTC:** lead-pipeline v22 runs `b50a22fa` (deploy-status CURRENT;
  unauthenticated → 401 at the gateway, publishable key → the function's own 401). It now logs every
  model call. No secret was changed. Rollback: `--ref a1ab8baa`.

### Stage 2 blocked: the hand-off accepts only verified signals

- **The rule:** `buildSignalAtlasHandoff` refuses anything that is not corroborated, self-reported or
  provider-verified (`isVerifiedSignal`). AmericanMaid, Brunk and Gould are `single_source` (one
  third-party article), so the server answers `not_verified` before any plan or spend.
- **The only verified new signal** is J&J (self-reported via its own newsroom), and it is outside the
  10–200 ICP.
- **Not changed:** loosening the rule is a policy decision.
- **Options:**
  1. hand off J&J as an interface-only test;
  2. allow `single_source` when LISA read the original article and kept grounded facts (code +
     lead-pipeline redeploy);
  3. scan for self-reported small-manufacturer news (company newsrooms) or wait for corroboration.

### A2g: hand-off from a grounded single source (needs approval)

- **Code:** `abc5ca6d`. `handoffEligible()` accepts a verified signal as before. It also accepts a
  `single_source` signal, but only when all of these hold:
  - LISA read that signal's own source (not a redirect) within 180 days;
  - the source is `independent_reporting` or `official_announcement`;
  - grounded facts name the company and the event.
- **Labelling:** `isVerifiedSignal` is unchanged. The hand-off now says `verified: false`,
  `basis: grounded_single_source`.
- **Eligible now:** AmericanMaid (`fbe1521b`) and Brunk (`73749b8c`). Gould (unread Facebook post)
  stays refused.
- **Tests:** `d1GroundedSingleSourceHandoff.test.ts`; 424 hand-off-related tests and the D1 suites pass.
- **Deploy:** `brain-test deploy-fn --ref abc5ca6d --confirm jekgwafobrzamoupehnn lead-pipeline`.
  Rollback: `--ref b50a22fa`. This build also carries the LISA fixes already live in lisa-monitor
  (shared code).
- **pilot-chat:** also builds hand-offs (specialistTurns.ts). It is Account 1's and is not redeployed
  here, so ORION/chat keeps the old rule until Account 1 deploys.
- **A2g applied 2026-12-19 08:40:47 UTC:** lead-pipeline v23 runs `abc5ca6d` (CURRENT; it boots).
  Rollback: `--ref b50a22fa`.

### Stage 2 needs Apify (A3)

- **Why:** qualifying a named company requires proof of `identity`; size needs `size_band`.
  - In `strategy.ts`, only `apify.linkedin_company_record` proves both.
  - `apify.linkedin_job_search`, `apify.linkedin_company_search` and `apify.linkedin_post_search`
    prove identity.
  - LeadOcean proves neither, so no hand-off can be planned until the owner connects Apify (A3).
- **Next:** with Apify connected, re-plan with limits of 5 LeadOcean records and Apify ≤ $0.25 (the
  approval caps). Review the plan, then approve.
- **A3a applied 2026-12-19:** `PROVIDER_APIFY_DISCOVERY_ENABLED=true` on jekgwafobrzamoupehnn via the
  Management API (HTTP 201). There are now 40 secrets; the stored digest `b5bea41b6c62` = "true".
  provider-connections, lead-pipeline and lisa-monitor answer with their own responses, so they boot;
  lead-pipeline is still CURRENT at `abc5ca6d` (v24, version bump only).
  - **Effect:** allowlisted workspaces may connect their **own** Apify key, and lead-pipeline may plan
    Apify steps for them. There is no deployment token.
  - **Rollback:** set it to false or delete it.
  - **Still to do:** the owner connects the Northwind Apify key in the test app (A3).

### Stage 2b blocker: named-company qualification by name only (Account 1's interpreter)

- **Apify is connected for Northwind** (13:11:49 UTC, fingerprint present; no other workspace gained a
  connection). `PROVIDER_APIFY_DISCOVERY_ENABLED` is on (A3a).
- **The interpreter rejects every wording tried**, all carrying `signal_id` fbe1521b:
  - "Qualify AmericanMaid Plastics Inc. against our ICP after its expansion signal"
  - "Qualify AmericanMaid Plastics Inc. against our ICP"
  - "Qualify AmericanMaid Plastics Inc. as a customer"

  Each time it returns REQUIRED `unsupported` items that approval refuses (`approvability()` in
  missionContract/contract.ts). In the repo's tests, a named company reaches `known_companies`
  (identity proof) only with a domain or LinkedIn company URL. LISA's source does not state
  AmericanMaid's domain.
- **Not changed:** request understanding and mission planning are Account 1's.
- **Options:**
  1. Account 1 makes the interpreter map a name-only named company (or the hand-off's company) to
     `known_companies`.
  2. With Account 1's agreement, lead-pipeline adds the hand-off company as a structural
     `known_companies` requirement from the server-rebuilt signal, so no query text needs interpreting.
  3. Supply a verified domain or LinkedIn URL for AmericanMaid, which needs a source that states it;
     no guessing.

### Combined candidate verified (2026-12-23): `6c93d839` (origin/claude/named-company-qualification)

- **Includes the structured hand-off.** `51565526` is an ancestor, and `signalHandoff.ts` is unchanged.
  `structuredCompanyOf` reads `qualification_target`:
  - a domain counts as an identifier only for basis `linked_account` or `company_site`;
  - an unverified domain is an alias only;
  - `known.*` is not used.
- **Earlier D1 fixes are untouched:** redirect, fact-model schema, small-target queries, grounded
  single source, telemetry, card wording.
- **Tests:**
  - 43/43 D1 and named-company tests pass, including Account 1's D1–D5.
  - lead-pipeline and lisa-monitor type-check cleanly.
  - Full edge suite: 10977 passed, 6 failed, all in size-band authority tests. The fixture's
    NOW 2026-09-24 plus the 90-day validity ran out at 2026-12-23 12:00 UTC, and the failing path reads
    the real clock. They fail identically on `51565526`, so they're test-date problems, not regressions.
  - Frontend: 938 passed, 5 failed. These are node-only `.cjs` tests, identical on both commits.
- **Hosted inputs, checked offline:**
  - Real AmericanMaid row: grounded_single_source, `name_only`, all five fields to research.
  - The card's query takes the deterministic path with no model call.
  - Northwind Brain gives a REQUIRED size 10–200, Manufacturing/…, United States, so the plan is not
    identity-only.
- **Deploy:** lead-pipeline only (lisa-monitor uses none of the changed files; pilot-chat is Account 1's
  and stays). Deploy at `6c93d839`; roll back to `abc5ca6d`. Not deployed yet.
- **Deployed 2026-12-23 12:25:23 UTC (owner approved):** lead-pipeline v25 at `6c93d839`. deploy-status
  CURRENT (same bundle). The no-auth and publishable-key calls return the function's own 401.
  Rollback: `brain-test deploy-fn --ref abc5ca6d --confirm jekgwafobrzamoupehnn lead-pipeline`.

### Stage 2c: AmericanMaid plan READY (2026-12-23 ~12:29 UTC, planning only)

- **Request:** `strategy_plan` with signal `fbe1521b`, query "Qualify AmericanMaid Plastics Inc. as a customer",
  `max_apify_usd` 0.25, `max_leadocean_records` 5. Response: HTTP 200, status **ready**, approval token issued.
  Plan hash: `cc8ee973a3c85ce44d3cd6cd4590cc22a23801cfd40b444d9d8423a1fa85768c`.
- **Steps (Apify only; Auto chose it, LeadOcean gets 0):**
  1. `apify.company_lookup`: search by name, ≤5 candidate records, est. $0.02005. Only an exact same-name
     record counts; two same-name companies are ambiguous and neither is chosen.
  2. `apify.linkedin_company_record`: ≤1 record, est. $0.00405. Gives identity, HQ location and the
     declared size band.

  Worst case: Apify **$0.0241** of the $0.25 cap; LeadOcean 0 records.
- **Required checks:** the company's identity (proven by name), and company size 10–200 (workspace rule).
- **Preferences** (they rank results and never reject): United States, the Manufacturing/Distribution/Field
  Services/Contracting industries, B2B. **Exclusions:** consumer retail, crypto.
- **Hand-off:** grounded_single_source, `verified:false`, mode proposal (not a fixture).
- **Spend for planning:** 2 × `lead_pipeline_strategy_advice`, $0.0003 measured. No interpretation model
  call (the deterministic hand-off path). Meter 30 d $0.2534, headroom $0.2466. Credits 19. LeadOcean 953.
  Since the deploy: 0 provider calls, 0 ledger rows, 0 leads, 0 signals.
- **Next:** paid execution waits for the owner's approval of this plan hash.

### Stage 2d: AmericanMaid paid run, owner approved (2026-12-23 12:41 UTC): Apify refused the start

- **Request:** `strategy_run` with plan hash `cc8ee973…768c`, approval apify_usd 0.0241, leadocean_records 0,
  signal `fbe1521b`. Response: HTTP 409 `execution_failed` at step 1 `apify.company_lookup`:
  "company lookup failed (ApifyRefusal); counted at its worst case, not retried". Step 2 never ran.
- **Spend:**
  - Apify, **actual $0**. The ledger reserved 2005 units ($0.02005), then marked it `released` with
    credits_actual null. `charges` is empty: no Apify run was created.
  - The run report shows $0.02005 "estimate": `failedChargeUsd` reports every non-`RunFailed` error at its
    worst case, which is conservative. The ledger is authoritative.
  - LeadOcean 0 (953 left). Credits 19 (no transactions). Model meter $0.2534 (headroom $0.2466).
  - No leads, signals or accounts written; no other workspace touched; no contacts or outreach.
- **Cause, narrowed but not known:** the reservation was made and then released, which in
  `apifyRuns.ts` means Apify answered the start **definitively with an error**
  (`apify refused the start (<status>): <message>`). Allowlist, reviewed build and input keys passed
  first. `namedCompanyLookup.ts` keeps only `e.name`, so the status and message were lost; function logs
  hold only "booted". Likely causes, none confirmed:
  - an account limit or plan on the owner's Apify account;
  - the token's permissions;
  - build `0.0.46` of `harvestapi/linkedin-company` no longer being startable.
- **Not retried.**
