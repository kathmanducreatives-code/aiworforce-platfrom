# ATLAS → Company Brain: integration handoff (2026-12-03)

**Branch:** `origin/claude/atlas-exclusion-refs-canonical`, based on `855919ff` (tip of `fix/v6-acceptance-minor`).
The ATLAS session did not merge, deploy or touch production, `launch/hardening` or LISA settings.

| Commit | What |
|---|---|
| `02ef94591572080fa779fc25186d4236896aac29` | ORION plan-only routing; run-instruction negation; finding B; canonical exclusion refs; local mock readings |
| `88f505a9c2a6b4843c9e63ddfa740210aa55ecd2` | Finding D: "LeadOcean only" in the request selects the LeadOcean-only strategy |
| (this doc) | Handoff only |

**Tests at `88f505a9`:** edge **10,553 passed**, frontend **880 passed**, 0 failed. Run with `--no-check`, as the existing baseline is. Each new test fails without its fix.

## 1. Fixes and where they deploy

| # | Fix | Files | Deploys with |
|---|---|---|---|
| 1 | **ORION plan-only routing.** Rule 3 ("do not execute" on a paid part → ORION answer) no longer applies when the user asks for a **plan** and every paid part is source or monitor. "Explain what is disabled / blocked / limits" and research are unchanged; R1 test 19 is unchanged. | `_shared/orionIntelligence.ts` (**yours**) | pilot-chat |
| 2 | **Run-instruction negation.** "Do not execute it yet" / "don't run anything" is not a company exclusion. Before, it gave *"Which companies or roles should be excluded?"*. "no start-ups", "not post-IPO" and "not crypto" stay exclusions. | `missionContract/coverage.ts` | lead-pipeline |
| 3 | **Finding B.** "matching our Company Brain" is a `brain_reference` (audited) instead of an uncheckable required requirement. With an empty Brain, ATLAS asks. | `missionContract/{semanticClasses,interpret,contract}.ts`, `leadPipeline/contractModeDeps.ts` | lead-pipeline |
| 4 | **Exclusion refs.** `exclusionRefsOf` now reads the top-level `canonical.disqualifiers` (`industries_explicit`, `company_types`, `domains`, `keywords`), so profile exclusions reach ATLAS's qualification check. Before, the hosted Kestrel check said "Exclusions: none". | `_shared/companyBrainAgentViews.ts` (shared) | pilot-chat |
| 5 | **Finding D.** A hashed `MissionContract.providerConstraint` is read from the user's words. lead-pipeline applies it as `leadocean_only`, bound to the plan hash and approval. A conflicting choice → 409 `provider_constraint`; unavailable → blocked with the reason; no fallback; nothing auto-runs. Card label: "chosen from your request". | `missionContract/*`, `leadPipeline/{service,strategy}.ts`, `StrategyDiscoveryPanel.tsx` | lead-pipeline + frontend |
| 6 | Local harness: recorded readings `owner-atlas-plan` and `northwind-pilot` (no model key needed). | `scripts/dev/atlas-local/server.ts` | dev only |

**Hosted needs both functions:**
- pilot-chat: fixes 1 and 4;
- lead-pipeline: fixes 2, 3 and 5.

The frontend label is cosmetic. The plan, hash and approval behaviour are all server-side.

## 2. Acceptance completed: LOCAL, SIMULATED PROVIDER (not hosted, not real-provider)

**Setup:**
- `localhost:8088` at this branch;
- the real ATLAS lead-pipeline handler on 127.0.0.1:8787, reading the **real Northwind Company Brain** (read-only);
- **simulated LeadOcean**, with results in backend memory;
- signed in as `owner@northwind-test.example`, workspace `b808bdab-224a-4dff-84e1-35273cd2b2d7`.

**Request:** "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet."

| Check | Observed |
|---|---|
| LeadOcean-only plan | "LeadOcean only · chosen from your request · up to 10 of 10 records". After fix 5, no click is needed. |
| Apify | "Apify: not used — $0, 0 calls" |
| Company Brain inheritance | B2B preference from the Brain. The request's US, manufacturing and 10–200 outrank the Brain's. Personas are not used as company filters. "'matching our Company Brain' is already covered". |
| Exclusions | "Excluding: Consumer retail (workspace rule)" and "Excluding: **Crypto (approved memory)**" |
| Mandatory vs preferred | Required: HQ United States, manufacturing, 10–200, both exclusions. Preferred: expansion, hiring, B2B. |
| Signed plan approval | Run disabled until "Approve up to 10 LeadOcean records". The approval carries plan hash `e9d3152a…`, 10 records, Apify $0 and a signed token. |
| Mocked execution | **7 simulated records from 6 companies**, within the 10-record cap |
| Duplicate company rows | "Lakeside Fabrication" and "Lakeside Fabrication Inc." (`WWW.LakesideFab.example`) → **one** account ("2 records merged") |
| Rejected | Prairie Freight Supply (distribution) and Keystone Cryptography (security) on industry; Brightway Stores (Consumer retail) and Coinvault (Cryptocurrency) by the Brain exclusions |
| Retained | **2 companies, needs verification** (geography, industry and size are LeadOcean claims) |
| Persistence after reload | **2 accounts, 2 leads (at most 1 per company), 2 contacts** (name and title; no email or phone) |
| Duplicate execution | Replaying the approved run, twice → 409 "ledger refused … provider_cap", nothing bought |
| Forged approval | → 409 "approval token signature does not verify" |
| Provider choice vs request | Choosing Apify on the card for this request → "your request says 'LeadOcean only', but the chosen strategy is apify_only … nothing ran" |

**Not verified here:**
- hosted chat → card for this wording (needs fix 1 deployed);
- hosted Lead Library persistence;
- any real LeadOcean call.

## 3. Finding A: for the Company Brain session (do not need ATLAS changes)

**Failing wording:** "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. **Prepare the discovery plan first.**" It also fails with an "@ATLAS " prefix.

**Recorded on Brain TEST, Northwind:**

| When (UTC) | Model objective | Final route | Reason |
|---|---|---|---|
| 2026-12-02 06:40:47 | `source` | `converse` | `rerouted_from: held_records`, `execution_request_not_a_draft`, `orion-intelligence-v1` |
| 2026-12-02 14:31:24 (with @ATLAS) | `source` | `converse` | same |

`request_understanding_log` stores the parts **after** the reroute (`["converse"]`). The pre-reroute reading includes a `compose` part: the R1.2 rule requires one.

**Reproduction** (`tests/edge-functions/_shared/workforce/orionR12Routing.test.ts` helper `finalRoute`):
- `[source]` → `lead_mission`.
- `[source, compose]` → ORION `execution_request_not_a_draft`.
- With the one-condition patch (skip R1.2 when a paid part exists), `[source, compose]` → **`compose`**, because `objectiveRouter.routeRequest` sends any compose part to drafting first ("writing is its own work").

So the fix belongs in the router: a compose part that only asks to *plan the sourcing itself* is part of the source request. That's your design call. The ATLAS branch deliberately leaves R1.2 and the router unchanged.

**Suggested acceptance test:**
```ts
const { label } = await finalRoute(
  "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first.",
  [part("source", "company", { shape: "records", count: 5 }), part("compose", "company", { shape: "artifact", id: "p2" })]);
assertEquals(label, "lead_mission");
```

Wordings that work with this branch: "… Prepare a discovery plan using LeadOcean only. Do not execute it yet." (fix 1), or no "plan" sentence at all.

## 4. Real LeadOcean pilot readiness (prepared; no live request authorized or made)

Source pages were read on 2026-12-02:
- `leadocean.io/pricing`
- `/legal/terms` (updated 30 Nov 2026)
- `/legal/privacy`
- `api.leadocean.io/openapi.json`

They should be re-read on the pilot day, since terms change.

| Topic | Verified |
|---|---|
| API | `x-api-key` with scopes `search` and `enrich` (403 without). People search `/v1/search` (`/v1/people/search`); company search `/v1/companies/search`; enrichment and phone are separate endpoints; usage `GET /v1/usage`. |
| Billing unit | "One record is one person or one company you receive". A page of 25 = 25. Counts, empty pages and enrichments that find nothing are free; rate-limited requests are not counted. |
| Pricing | **Free $0: 1,000 records, one-off** (API key included, 5 req/s). Solo $97/month. Agency $497/month. Platform $1,997/month (resell/embed). No overage; when the allowance is spent the API returns **402**. |
| Terms | Accepted on signup or the first API call. B2B sales, marketing and research allowed. No raw-record resale (Platform only), no model training on bulk personal data, no consumer-product contact. "Having data from us is not permission to message someone". The customer is an independent controller (deletions). No accuracy warranty. |
| Filters and limits | People: title, seniority, `decisionMaker`, country, state, `hqCountry`, `hqState`, industry (closed enum), NAICS, `employeeRange` (enum) and `minEmployees`/`maxEmployees`, funding, technologies, `emailStatus`, `exclude*`. Page `limit` ≤ 100; depth 10,000; `meta.unsupportedFilters` names ignored filters. `maxPerCompany` exists; **ATLAS doesn't send it**, so several rows from one company each cost a record before ATLAS merges them. |
| **Max cost, 10 records** | **10 LeadOcean records**, the hard cap in the signed approval: on Free, 10 of the one-off 1,000 → $0; on Solo, within the subscription. Apify, Apollo and Firecrawl $0. No Agentory execution credits. |
| Budget enforcement | Provider: the allowance (402), with no spend-cap API. Application: the approval binds the record cap into the plan hash; each billable page reserves records in the usage ledger against the mission cap **before** the call; page size is capped at the records remaining; the mission budget is cumulative (re-approval of the same mission can't exceed it); enrichment and phones are off. |
| Qualification limits | LeadOcean HQ, size, industry and funding are **claims**. Leads stay "needs verification" and are never "qualified" on LeadOcean alone (finding D's review-only). Contacts are name and title only, with no email or phone (no enrichment). Prior observation in the adapter: "LeadOcean: 5 of 17 HQs wrong". |
| Secure connection | (1) Owner confirms terms → installer `--leadocean-terms-confirmed` (sets `LEADOCEAN_COMMERCIAL_TERMS_CONFIRMED`; refuses while Apify or LISA provider keys exist; coordinate with the LISA Firecrawl secrets). (2) LeadOcean key with **search scope only**. (3) UI started with `VITE_PROVIDER_DISCOVERY=true` (public flag) → Settings → Integrations → LeadOcean → Connect → Verify (free `/v1/usage`). Before the terms flag, provider-connections returns 403. The key never goes in chat, files or shell history. |
| Not yet verified | `/v1/usage` response shape (the adapter reads `records.used` and `records.ceiling`); `employeeRange` enum values; whether the OpenAPI still matches the adapter's request contract (last checked 2026-10-30). The free Verify call answers the first. |

**Remaining blockers for the real pilot (owner and Company Brain actions):**
1. Deploy pilot-chat and lead-pipeline from a commit containing this branch.
2. Owner confirms LeadOcean's terms and creates the key.
3. Connect via Integrations.
4. Owner approves the exact 10-record plan.

Finding A only matters if the "Prepare the discovery plan first" wording must work.
