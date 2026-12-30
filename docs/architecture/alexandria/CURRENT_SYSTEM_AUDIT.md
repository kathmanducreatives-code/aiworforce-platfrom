# Current system audit

Audited: `claude/agentory-canonical` at `d0f678a8`, plus `claude/execution-reliability` at `701f9a27` (Account B's latest) and this branch at `aac6e454`. Paths are under `supabase/functions/` unless noted.

Labels used in all six documents:

- **Verified**: read in code, in a recorded test run, or in Firecrawl's published documentation.
- **Proposed**: designed here, not built.
- **To validate**: an assumption that only a live test or an outside answer can settle.

## Summary

Agentory already has most of the infrastructure this work needs: a provider adapter layer, an approval and spending ledger, record merging, evidence rules, a handoff contract and authorized company research. Alexandria should join these as one more provider. It does not need a new engine.

The measured weakness is evidence. In the 26 December review of hosted data:

| Measure | Result |
|---|---|
| LISA signals judged useful | 5 of 25 |
| Signals with a known company website | 1 of 25 |
| Signals confirmed by a second source | 0 of 25 |
| Signals with no event date | 15 of 25 |
| Signal types found | expansion only |
| ATLAS hosted leads qualified | 0 of 10, all waiting on missing facts |

Source: `docs/benchmarks/lisa-atlas-quality/REPORT.md`.

## Problems to fix before buying new data

### 1. Any signed-in user can join any workspace (security)

Found by Account B. The `members_self_insert` policy on `workspace_members` checks only that the new row names the person adding it. They proved it on Brain TEST in a rolled-back transaction: an outsider became owner and read eight drafts. The policy is also in `migrations-held/20260816120000_baseline_schema.sql:10140`. Production has not been checked.

Purchased evidence is licensed to one customer at a time, so workspace isolation must hold first. The fix is a migration and needs its own approval.

**Status, 30 December 2026: closed on Brain TEST, open elsewhere until checked.** The owner ran `pre.sql`: there is no insert policy on `workspace_members`, and signed-in users may not insert. No branch holds the change that did this, so a database built from the repository still has the hole, and production has not been checked. The change should be committed as a migration by whoever made it.

### 2. Social links can cost up to 40 credits and be recorded as 1

Firecrawl now sends LinkedIn, Instagram, TikTok and X addresses to paid data providers by default, with no setup. Published prices per request: LinkedIn company page 10 to 40 credits, LinkedIn profile 5 to 40, Instagram 8 to 21, TikTok video 10 to 30, X 5. A retry is charged again. ([Scrape docs](https://docs.firecrawl.dev/features/scrape.md#provider-routed-urls), [billing](https://docs.firecrawl.dev/billing.md#provider-routed-urls))

Agentory does not know this:

- `allowedScrapeUrl` (`_shared/firecrawlRequestGuard.ts:18`) blocks private addresses, not these sites. It guards `firecrawl-scrape`, which the Signals page calls with an address the user pastes.
- `scrape_url` (`_shared/toolRegistry.ts:192`) accepts any public web address, and so does the page LISA picks to read (`_shared/lisa/sourceReading.ts`).
- `firecrawlCostModel.ts` counts one credit per page. Nothing reads `metadata.provider.creditsCost`.

**Fixed on this branch, not deployed.** These addresses are refused before anything is sent, in every place that reads a page. LinkedIn job pages stay allowed: Firecrawl does not list them as routed. If a page is served by a paid provider anyway, its stated price is recorded, or 40 credits when no price can be read.

When this was found, no evidence was found that it has happened, and Firecrawl's usage page would show it. It also means third-party licence terms can apply to a request nobody thinks of as Alexandria.

### 3. A LISA search that times out is recorded as free

`_shared/lisa/providers.ts:77-110` returns `credits: 0` for a timeout, a connection error or a server error. The provider may still have charged. The discovery ledger already handles this properly by holding the reservation as `uncertain`.

**Fixed on this branch, not deployed:** a search or job request that breaks after it was sent now counts at its maximum against the run's cost cap. The customer's credit is still returned.

## What exists, and what to do with it

| Area | What is there today (verified) | Decision |
|---|---|---|
| **Provider adapters** | `_shared/discoveryProviders/`: `adapter.ts`, `types.ts` (`ProviderId` is apollo, leadocean, apify), `orchestrator.ts`, `flags.ts` with a commercial-terms switch per provider | **Extend.** Alexandria becomes one more provider |
| **Spending** | `discoveryProviders/budget.ts`: approval tied to a plan hash, provider and mission caps, separate contact authorization, replay, `uncertain` | **Reuse** |
| **Purchase ledger** | `provider_usage_ledger`: unique per workspace and key, stores the result, replays across missions | **Reuse**, with four gaps listed below |
| **Customer credits** | `_shared/creditAuthorization.ts`: reserve, then settle at the physical call | **Reuse** |
| **Record merging** | `discoveryProviders/normalize.ts:180` `mergeRecords`: joins on website or LinkedIn page, keeps conflicts apart | **Reuse unchanged** |
| **Fact authority** | `_shared/evidenceAuthority.ts`: which source may prove which claim. Only the Apify LinkedIn company record proves identity, HQ and size band. LeadOcean proves nothing alone | **Keep.** Alexandria proves nothing new without the ATLAS owner's decision |
| **Provider selection** | `_shared/providerCapabilities.ts` cards, `discoveryProviders/routing.ts`, `leadPipeline/multiProvider.ts` strategies | **Extend** cards. The file's own header warns there are already four registries, so do not add a fifth |
| **Company discovery** | LeadOcean and Apify searches, one approval, one budget | **Keep** |
| **Qualification** | `sharedQualification.ts`, `verify.ts`, `evidenceContract.ts`: exclusions first, unknown never passes a mandatory rule | **Keep unchanged** |
| **LISA research** | `_shared/lisa/researchPlan.ts`: objectives and queries from Company Brain. Firecrawl search and page reading | **Extend** with a second step for shortlisted companies |
| **LISA checking** | `lisa/verify.ts:135`, `lisa/sourceQuality.ts:128`: independent sources, copied releases, freshness, contradictions | **Reuse unchanged** |
| **Handoffs** | `_shared/collab/contract.ts` `agent-collab-v1`: typed evidence, confirmed or inferred, human approval always required | **Keep**, no new version needed |
| **ORION** | `_shared/orionRecommendations.ts`, `_shared/brainStrategy/` | **Extend** with evidence gaps as research requests |
| **LYRA** | `_shared/contentIntel/` (this branch, not integrated) reads LISA, ATLAS, ORION and Brain inputs | **Extend** with search interest |
| **Onboarding** | `_shared/companyBrainResearch/authorizedResearch.ts:42`: website and LinkedIn, credit limit, 30-day reuse, claimed before payment, off by default | **Extend slightly** |
| **Apify** | LinkedIn company records, jobs, funding; allowlisted input builders in `toolRegistry.ts` | **Keep.** It is the only identity proof today |
| **Firecrawl** | Six separate clients, listed below | **Consolidate gradually** |

### Firecrawl is called from six places

`firecrawl-scrape/index.ts`, `run-radar-scan/index.ts:135`, `generate-company-brain-draft/index.ts:131`, `_shared/toolRegistry.ts:125-400`, `_shared/lisa/providers.ts:77,149` and the page fetch behind `_shared/webEvidenceSpec.ts`. They use two keys (`FIRECRAWL_API_KEY`, `LISA_FIRECRAWL_API_KEY`) and three ways of counting cost. Alexandria must not become a seventh.

One specific trap: Alexandria calls go to the same `/v2/scrape` address as a page read. `_shared/smokeAdmission.ts` classifies requests by address only, so an Alexandria purchase would pass as an ordinary page scrape. It must look at the request body. **Fixed on this branch:** such a request is refused there.

### Purchase ledger gaps

All four are closed by the held migration `20261230120000_alexandria_purchases.sql`, which is not applied anywhere.

1. The provider check allows only apollo, leadocean and apify (`migrations-held/20261027120000_provider_connections.sql`).
2. Caps are per mission. Nothing caps a workspace per month.
3. An `uncertain` charge is final. Alexandria can safely repeat a call with the same request id, so it could be resolved, but the ledger has no step for that.
4. Stored results never expire. Some licences require deletion within 30 days of the licence ending.

`leadPipeline/evidenceCache.ts` is keyed by LinkedIn company page, so it cannot hold results found by website. The ledger's stored result can.

LISA's own ledger key contains the run id (`lisa:<run>:<seq>:<query>`), so the same question next week is bought again.

## What is running and what is not

- **Brain TEST**: Content Phase A is live and passed Account B's checks P1 to P9. The model budget there is used up ($0.2520 of $0.25), so model-dependent tests are blocked.
- **Not deployed on TEST**: `run-agent`, `approve-and-continue`, `run-lead-action`, `tool-availability`, `integration-readiness`.
- **Built, switched off**: authorized onboarding research, first-research credits, evidence cache, LISA page reading (see its flags), model planner.
- **Only on this branch**: LYRA's content intelligence and this folder.

## Ownership

On 30 December 2026 the owner moved the whole Alexandria integration to Account A: adapter, ledger, mapper, scripts, tests and documents. Shared files edited for it are listed in `IMPLEMENTATION_ROADMAP.md`.

| Owner | Modules |
|---|---|
| **Account A (this branch)** | `discoveryProviders/alexandria/`, `scripts/alexandria-*`, `20261230120000_alexandria_purchases.sql`, `lisa/`, `collab/`, `brainStrategy/`, `workforce/`, `orionRecommendations.ts`, `content*`, `contentIntel/`, `scripts/content-bench` |
| **Account B** | The rest of `discoveryProviders/`, `leadPipeline/`, `evidenceAuthority.ts`, `providerCapabilities.ts`, `toolRegistry.ts`, `smokeAdmission.ts`, `effectFence.ts`, `creditAuthorization.ts`, `creditPricing.ts`, `companyBrainResearch/`, `webEvidence*.ts`, all other migrations and deployments |
| **Shared, agree before editing** | `pilot-chat/index.ts`, `firecrawlRequestGuard.ts`, `firecrawlCostModel.ts`, `run-radar-scan/`, Company Brain rules |
| **Design session** | `src/` layout and visual design |
