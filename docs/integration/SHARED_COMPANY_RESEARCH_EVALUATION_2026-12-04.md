# Shared company research for ATLAS qualification — evaluation (2026-12-04)

**Trigger:** ATLAS returned 10 real companies from LeadOcean for Northwind (Brain TEST). All 10 are
`pending`: geography, industry and employee size are provider-reported only.

**Ask:** one shared, evidence-backed company research capability. LISA discovers events, ATLAS
researches and qualifies, ORION reads the canonical evidence. No duplicate research system.

**Answer in one line:** the capability already exists. The Lead V2 claim registry, gap router and
authority rules form the shared engine. The pilot ran it with its proving routes switched off
(LeadOcean-only, Apify $0), so `pending` was the correct result. Nothing new needs building to
qualify these ten. Firecrawl can take over the website-reading half, but not the identity, HQ or
size half without a policy change.

## 1. Why the ten are pending (code, not guesswork)

| Dimension | What can PROVE it today (`evidenceAuthority.ts` `AUTHORITY_RULES`) | Route in the registry (`evidenceGapRouter.ts`) | Ran in the pilot? |
|---|---|---|---|
| Identity (domain ↔ company) | the LinkedIn company record read by canonical URL (`apify_linkedin_company_details`) | `LINKEDIN_DETAILS` | **no** (Apify $0) |
| Country / HQ | the same record: structured locations / single HQ flag | `LINKEDIN_DETAILS` only | **no** |
| Company size (band) | the same record: the company's declared size band | `LINKEDIN_DETAILS` only | **no** |
| Industry / business model | `grounded_website_statement`: the company's own pages, quoted and accepted by the grounder (sources `grounded_evidence_evaluation`, `firecrawl`) | `LINKEDIN_DETAILS`, `FIRST_PARTY_PAGES` | **no**: needs the pages fetched, and is admitted only once identity is proven |
| Anything from LeadOcean | nothing. `leadocean_discovery` is named by no proving rule ("discovery stays discovery") | n/a | yes, as `provider_reported` |

Two details settle it:

- `multiProvider.ts` `canonicalEvidence` admits website evidence **only** for a company whose
  identity the LinkedIn record proved. A Firecrawl read on its own would be refused for all ten.
- Missing employee count or buyer identity never discards a lead: it stays `pending` with named
  gaps. That is the required behaviour, and nothing is labelled verified.

## 2. What already exists for research (reuse map)

| Piece | File | Does | Reusable by ATLAS as-is |
|---|---|---|---|
| Strategy `leadocean_plus_apify` | `leadPipeline/multiProvider.ts` | LeadOcean discovery, then company record, then site check, then shared engine, all under the plan's hash-bound Apify cap | **yes**, already built |
| Company record + cache | `leadPipeline/canonical.ts` (`$0.004`/company), `discovery_evidence_cache` | identity, HQ, size band; per-workspace reuse | yes |
| Business-model check | `leadPipeline/businessModelCheck.ts` | 3 first-party pages, then grounder, then evidence item; `PageFetcher` is **injected** | yes; fetcher is pluggable |
| Firecrawl page fetch, spec-governed | `webEvidenceSpec.ts` (`specGovernedPageFetcher`, 1 credit/page), `webEvidenceRunner.ts`, `webEvidenceStore.ts` (page cache), `verificationStop.ts` | Firecrawl `/scrape` + `/map` with ledger, caps and stop checks, pages cached per domain | yes: the Apify-engine path already uses it |
| LISA Firecrawl search | `lisa/providers.ts` (`firecrawlSource`, `/v2/search`), `lisa/costModel.ts` | dated news/web search, per-run USD and credit meter | events only (LISA's job) |
| Evidence contract | `discoveryProviders/evidenceContract.ts` | per-fact `provider_reported` / `independently_verified` / `contradicted` / `unknown` with provenance | yes; ORION reads this |

There is no gap in architecture. The gap is in configuration: the pilot plan chose the
LeadOcean-only strategy.

## 3. Roles (unchanged contracts, now explicit)

- **LISA** discovers dated business events (Firecrawl search) into `signal_events`. It never qualifies a company.
- **ATLAS** owns company research and qualification. It runs the registry routes for each open gap,
  through the one shared engine (`qualifyCompany` → `evaluateEligibility`). It reuses the
  per-workspace page cache and company-record cache, so a company is read once per validity window.
- **ORION** reads canonical evidence only: the evidence contract's fact statuses and LISA's verified
  signals. It never upgrades a status.

A LISA event about a company ATLAS also holds is joined by domain or LinkedIn identity. It is a
`timing` signal on the lead. It never proves geography, industry or size.

## 4. Options to qualify the ten (real providers, bounded)

**A. Recommended (no code): rerun with `leadocean_plus_apify` and a small Apify cap.**
- Cost: company record $0.004 × 10 = **$0.04**. Website check worst case per run is
  `WEBSITE_PAGES_WORST_USD`. A **$0.50 Apify cap** covers both with margin. LeadOcean records are
  charged again for the companies it returns. The rerun matches existing leads (`existing`
  status) and updates them in place rather than duplicating them.
- Closes: identity, HQ/country and declared size band from the record. Industry or business model
  is closed by the grounded site read wherever the site says it plainly.
- Needs owner approval: the pilot's "Apify $0" constraint is lifted for this one run only.
- Caveat: a lead whose LeadOcean row has **no LinkedIn company URL** cannot get a record. It stays
  pending with "no company record". The read-only check below shows how many of the ten have one.

**B. Firecrawl for the website half (small ATLAS change, after A).**
Add a `firecrawlPageFetcher` that implements `businessModelCheck.PageFetcher` over the existing
spec-governed Firecrawl fetcher and page cache. Use it when Apify's website crawler is not
authorized. It costs 3 credits per company. It changes **only who fetches the pages**. The
grounder, authority rule and identity gate stay the same. No new research system.

**C. Firecrawl-only qualification (policy change; owner and ATLAS decision, not recommended now).**
Proving HQ or identity from the company's own contact/about page would need **new authority
rules** (e.g. `first_party_address`, `first_party_identity`, grounded and quoted). **Size cannot be
proven from a website at all**: no first-party page declares a band reliably. Under C, size would
stay `provider_reported`, and any ICP size criterion would leave leads pending. Firecrawl
*search* could still help as candidate generation: finding a missing LinkedIn company URL for
option A. The record then proves the facts, not the search hit.

## 5. Real-data check first (read-only)

```
scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -f scripts/test-project/brain-test/atlas-pending-leads-evidence.sql
```

This shows, for the latest 10 ATLAS leads: name, domain, whether a LinkedIn URL is present, the
provider's location, industry and employees, the shared engine's gaps, the canonical record
state and the business-model status. It also shows the provider credits recorded in the last two
days.

## 6. Handoff to ATLAS

Owner of the change: ATLAS (lead pipeline). Integration: shared branch `claude/brain-v2-integration`.

1. No new research module. Close gaps through the existing registry routes and shared engine.
2. After option A's real run, report per company: record found or not (and why), HQ, size band,
   business-model status with quote and URL, eligibility, remaining gaps. Spend comes from the ledger.
3. If the owner approves B: `firecrawlPageFetcher` behind the existing `PageFetcher` type, reusing
   `webEvidenceSpec` and `webEvidenceStore`. Gated on the workspace's Firecrawl authorization. Counted in
   the plan's approved budget. Stop checks via `verificationStop`. Same identity gate. Tests: one
   fake-fetcher unit test, plus the existing business-model suite run unchanged.
4. C needs an explicit owner decision on the new authority rules before any code.
5. A "verify held pending leads" entry point (rerun the record and site steps for existing
   `pending` leads without a new LeadOcean search) is the natural follow-up. It stops discovery
   credits being spent just to re-qualify. Not needed for the first real run.

Constraints kept: provider authorization per workspace, workspace-scoped caches and ledger,
plan-hash-bound spending caps, no production, scheduled monitoring off, no outreach or enrichment.
