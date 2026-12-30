# Implementation roadmap

**Status, 30 December 2026:** architecture approved (step 1). Step 4 is done on `claude/agentory-audit-roadmap-64uq8n`, and that branch now contains canonical `d0f678a8`. Steps 0a, 0b, 2 and 3 are with Account B. Nothing is deployed. Each step needs its own approval where marked. Step sizes are not estimated in days because both accounts share the work.

## Sequence

| Step | Work | Owner | Depends on | Your approval |
|---|---|---|---|---|
| **0a** | Fix the workspace-joining hole: migration, tests, Brain TEST, then check production | Account B | None | Migration and deploy |
| **0b** | Block social links in the Firecrawl guard and record the provider cost Firecrawl returns | Account B, reviewed by A | None | Code, then deploy |
| **0c** | Send the licence questions to Firecrawl. Check which plan the account has | You | None | Yours to send |
| **1** | Review these documents. Agree owners, the shared types and the reviewed list | You, both accounts | None | **Architecture** |
| **2** | Add the Alexandria provider id, one client, response reading and request classification by body. No route uses it. Off | Account B | 1 | Code |
| **3** | Ledger migration: allow the provider, workspace monthly cap, resolve an unclear charge with the same request id, delete-by date | Account B | 0a, 1 | Migration |
| **4** | Pure mappers from tool answers to `Observation` and `ProviderCompany`, with fixtures | Account A | 1 | Code |
| **5** | Free contract check, then test calls of up to 80 credits | You or Account B | 0c, 2, 3 | **Spending** |
| **6** | Correct mappers and prices from real answers | Account A | 5 | None |
| **7** | Paired benchmark on 30 real companies | Account B runs, A scores | 6 | **Spending** |
| **8** | Decide per tool: keep, change or drop | You | 7 | **Decision** |
| **9** | LISA shortlist checking, for tools that passed | Account A | 8 | Code |
| **10** | ATLAS website gap and trigger check, plus reuse of LISA purchases | Account B | 8, 9 | Code |
| **11** | ORION evidence gaps, LYRA search interest | Account A | 9 | Code |
| **12** | Onboarding: name to website choice, facts apart from suggestions | Account B, design session | 8 | Code and design |
| **13** | Two-week trial on Brain TEST in one workspace | Account B | 9 to 12 | **Deploy and spending** |

Steps 0a, 0b and 0c can start now and do not depend on Alexandria. Steps 2 and 4 can run side by side: they touch different files.

If step 7 shows no clear gain, stop there. Steps 0a and 0b are still worth having.

## Files and who edits them

| File | Change | Editor |
|---|---|---|
| `_shared/discoveryProviders/types.ts`, `flags.ts`, `budget.ts` | New provider id, flag, terms switch, monthly cap | B |
| `_shared/discoveryProviders/alexandria/` (new) | Client and response reading, ported from `scripts/alexandria-bench/policy.ts` | B |
| `_shared/providerCapabilities.ts` | Capability cards with permitted agents | B |
| `_shared/smokeAdmission.ts` | Tell an Alexandria purchase from a page read | B |
| `_shared/firecrawlRequestGuard.ts`, `firecrawlCostModel.ts` | Social links, real provider cost | B edits, A reviews |
| `_shared/lisa/pipeline.ts` | Treat a timeout as unclear, not free. **Done** | A |
| `_shared/lisa/alexandriaMap.ts` (step 4, **done**) and the shortlist step (step 9) | Steps 4 and 9 | A |
| `_shared/orionRecommendations.ts`, `_shared/contentIntel/` | Step 11 | A |
| `_shared/collab/contract.ts` | Optional `evidence_gap` | A, after B agrees |
| `_shared/companyBrainResearch/` | Step 12 | B |
| `_shared/evidenceAuthority.ts` | **No change** | B |
| `pilot-chat/index.ts` | Wiring only, one account at a time | Agree each time |

Branches: this branch holds work that canonical does not have yet: LYRA Phase B (`aac6e454`), these documents and step 4. Canonical `d0f678a8` has been merged into this branch. Account B should take this branch into canonical before step 2.

## Safety on every step

- Off by default, and an Alexandria allowance of 0.
- Apify stays. Every new path falls back to today's behaviour.
- Company Brain rules, exclusion order, qualification meaning, feedback and approvals do not change.
- Rollback is switching the flag off. Stored results remain readable until their delete-by date.

## Risks

| Risk | Handling |
|---|---|
| Licence does not cover customers seeing the data | Written answer before any customer use. Hard refusal in code |
| Data looks convincing but is wrong | Claims stay claims. Benchmark accuracy before rollout |
| Duplicate stories counted as proof | Origin article and copied-text checks |
| Spending outside our control | One client, one ledger, separate key, no `/v2/agent`, `ultra` or `/monitor` |
| Firecrawl becomes a single point of failure | Apify and LeadOcean stay connected directly. SEC and job boards are also free at the source |
| Price or fields change | Pinned prices. Refuse on mismatch. Repeat the free contract check |
| Personal data | Company facts first. Contacts under separate authorization. No officers' names from filings |
| Customer credits are not priced | Decide what each check costs a customer before step 9 |

## Message for Account B

> Alexandria audit is on `claude/agentory-audit-roadmap-64uq8n`, in `docs/architecture/alexandria/`. No runtime files were changed. Please check four things:
> 1. The ownership table in `CURRENT_SYSTEM_AUDIT.md` and the file table in `IMPLEMENTATION_ROADMAP.md`.
> 2. **Urgent and separate from Alexandria:** Firecrawl now sends LinkedIn, Instagram, TikTok and X addresses to paid providers by default, at 1 to 40 credits. `allowedScrapeUrl` lets them through and we record 1 credit. Please check Firecrawl's usage page for such charges.
> 3. Your `members_self_insert` finding should be fixed before any purchased evidence is stored.
> 4. Steps 2, 3 and 10 are proposed as yours, and 4, 9 and 11 as mine. `evidenceAuthority.ts` stays as it is.
> The architecture was approved on 30 December, so steps 0a, 0b, 2 and 3 can start. Migrations, deployments and spending still need separate approval.
> For step 2:
> - Port `scripts/alexandria-bench/policy.ts`. Its tests are in `tests/edge-functions/_shared/alexandriaBench.test.ts`.
> - Hand the inner `data` of each answer to `_shared/lisa/alexandriaMap.ts`. It is pure and needs nothing from you. `companiesFromOpenings` returns `ProviderCompany` without `provider`; your adapter adds it.
> - Treat 408, 409, 5xx, timeouts and unreadable answers as an unclear charge, and retry only with the same request id.
> - The test "the product does not call this yet" will fail when you wire it in. Replace it then with one that checks the flag is off by default.
