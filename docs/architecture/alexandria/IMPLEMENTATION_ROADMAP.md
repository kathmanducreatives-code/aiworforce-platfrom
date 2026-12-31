# Implementation roadmap

**Status, 31 December 2026.** Account A owns the complete Alexandria integration. Steps 0b and 2 to 6 are done on `claude/agentory-audit-roadmap-64uq8n`; step 7 is prepared. The smoke tests used 59 credits ($0.118), all explained (`POST_SMOKE_TEST_REVIEW.md`). Nothing is deployed and no migration is applied. Alexandria is off, its allowance is zero, and no edge function imports it.

## Sequence

| Step | Work | Status | Your approval |
|---|---|---|---|
| **0a** | Fix the workspace-joining hole: migration, tests, Brain TEST, then check production | **Closed on Brain TEST** (preflight, 30 December). Still to do: commit that change as a migration, and check production | Migration and deploy |
| **0b** | Refuse social links, record the provider's real price, classify requests by body | **Built** | Deploy |
| **0c** | Send the licence questions to Firecrawl. Check the plan and the usage page | Yours | None |
| **1** | Architecture | **Approved** | |
| **2** | Adapter: reviewed tools, agent permissions, selection, contracts, errors, switches | **Built, off** | |
| **3** | Ledger: monthly limit, buy once, unclear charges, licences, deletion | **Built, held migration** | Migration |
| **4** | Mappers, now connected to the adapter | **Built** | |
| **5** | Free contract check, then first calls with a hard limit of 80 credits | **Done.** 59 credits of at most 80. 11 of 12 tools answered; the twelfth was asked for a filing that does not exist. `LIVE_TEST_RUNBOOK.md` | **Spending**, given |
| **6** | Correct mappers and prices from real answers | **Built.** To confirm: one free reread of the stored answers on your Mac | None |
| **7** | Paired benchmark on 30 real companies | **Ready offline**: 24 names and the limits approved, script built and tested on invented answers. List and customer profile are complete. Missing: the truth from two people, and approval to spend. `QUALITY_BENCHMARK_PLAN.md` | **Spending** |
| **8** | Decide per tool: keep, change or drop | After 7 | **Decision** |
| **9** | LISA shortlist checking, for tools that passed. First connection to a function | After 0a, 8 | Code |
| **10** | ATLAS website gap and trigger check, plus reuse of LISA purchases | After 9. Agree the ATLAS files with Account B | Code |
| **11** | ORION evidence gaps, LYRA search interest | LYRA part **built offline, not connected**. Connect after 9 and a licence for Trends | Code |
| **12** | Onboarding: name to website choice | After 8, with the design session | Code and design |
| **13** | Two-week trial on Brain TEST in one workspace | After 9 to 12 | **Deploy and spending** |

Step 5 needs neither Brain TEST nor a deployment. If step 7 shows no clear gain, stop there. Step 0b is still worth having.

## What was built

| Part | File |
|---|---|
| Reviewed tools, prices, licences, agents | `_shared/discoveryProviders/alexandria/catalogue.ts` |
| Switches, all off or zero when missing or malformed | `config.ts` |
| A need gives one fixed tool. A changed plan needs a new approval | `plan.ts` |
| Who may buy what, and what an answer means | `policy.ts` |
| The only place that sends a request. One attempt | `client.ts` |
| Purchases, in memory for tests and hosted | `ledger.ts` |
| Run a plan, translate answers, recover a charge | `service.ts`, `_shared/lisa/alexandriaMap.ts` |
| One vacancy from several tools is one vacancy | `_shared/lisa/samePosting.ts` |
| Read search trends, and turn them into content suggestions | `_shared/contentIntel/searchInterest.ts`, `searchIdeas.ts` |
| Compare the live catalogue with the reviewed one | `contract.ts` |
| Database rules | `supabase/migrations-held/20261230120000_alexandria_purchases.sql` |
| First real calls, run by a person | `scripts/alexandria-smoke/run.ts`, `quality.ts` |
| 30-company test: list, limits, cost, scoring (`paired.ts`, buys nothing) and the runner (`run.ts`, buys only with `--live`) | `scripts/alexandria-bench/paired/` |

## Shared files edited

For Account B to review. Behaviour for Apify, LeadOcean and ordinary Firecrawl pages is the same.

| File | Change |
|---|---|
| `discoveryProviders/types.ts`, `flags.ts`, `providers.ts` | The id `alexandria`, always false in the discovery flags, not in `PROVIDER_IDS`, no capabilities. Discovery cannot choose it |
| `firecrawlRequestGuard.ts` | `providerRouted`: refuses LinkedIn (except job pages), Instagram, TikTok and X |
| `firecrawlCostModel.ts` | Reads the price of a page served by a paid provider |
| `toolRegistry.ts`, `webEvidenceRunner.ts`, `webEvidenceSpec.ts`, `run-agent/index.ts`, `lisa/providers.ts` | Refuse those links and record that price |
| `firecrawl-scrape/index.ts`, `generate-company-brain-draft/index.ts` | The same. The first answers 400 `social_page_not_read` |
| `smokeAdmission.ts` | Refuses Alexandria bodies and those links |
| `tests/db-contract/bootstrap.sh` | Adds `20261027120000` and the new held migration to the test database |

`evidenceAuthority.ts`, `providerCapabilities.ts`, `budget.ts` and `provider_usage_reserve` are unchanged.

**Visible to users:** the Signals page still offers "LinkedIn post" as a source to paste (`src/components/signals/ManualSourceInput.tsx`). After deployment that link is refused. The wording is for the design session.

## Known limits

- The answers used in tests are invented in the shape the providers publish. The real ones are on your Mac; the reread checks them there.
- Search interest is translated, but LYRA is not connected to it (step 11).
- A Form D is matched to a company by exact name only. SEC gives no website.
- Nothing deletes due answers in a workspace that has stopped buying. See `INTELLIGENCE_ARCHITECTURE.md`.
- What a check costs a customer in Agentory credits is not decided (before step 9).

## Safety on every step

- Off by default, and an allowance of 0.
- Apify stays. Every new path falls back to today's behaviour.
- Company Brain rules, exclusion order, qualification meaning, feedback and approvals do not change.
- Rollback is switching the flag off.

## Risks

| Risk | Handling |
|---|---|
| Licence does not cover customers seeing the data | Written answer first. Refused in code and in the database |
| Data looks convincing but is wrong | Claims stay claims. Benchmark accuracy before rollout |
| Duplicate stories counted as proof | Origin article and copied-text checks |
| Spending outside our control | One client, one ledger, separate key, no `/v2/agent`, `ultra` or `/monitor` |
| Firecrawl becomes a single point of failure | Apify and LeadOcean stay connected directly. SEC and job boards are also free at the source |
| Price or fields change | Pinned prices. A higher price than approved ends the plan. Repeat the free contract check |
| Personal data | Company facts first. Contacts under separate authorization. People removed before storage |

## Message for Account B

> I now own the complete Alexandria integration, so steps 0b, 2 and 3 are done and no longer yours. They are on `claude/agentory-audit-roadmap-64uq8n`, off by default and not deployed. I edited files you normally own: please read "Shared files edited" in `docs/architecture/alexandria/IMPLEMENTATION_ROADMAP.md` before your next change to them. `members_self_insert` is gone on Brain TEST, but no branch holds that change. If you made it, please commit it as a migration.
