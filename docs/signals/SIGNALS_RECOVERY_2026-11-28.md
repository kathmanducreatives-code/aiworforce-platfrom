# Signals recovery and Company Brain integration (2026-11-28)

Follows the accepted audit `docs/audits/SIGNALS_SYSTEM_AUDIT_2026-11-28.md` (8cf074eb). The audit's probe tests (f78d2ac7) were kept as regression evidence: each FINDING is now either flipped to FIXED, or relabelled BY DESIGN with the reason.

- **Branch:** `claude/brain-v2-integration`. It is the shared integration branch, not merged into launch/hardening.
- **Commits:**
  - a6a7770b: targeting.
  - 1721f0ab: monitoring plans and authorization.
  - 440d3dcc: LISA identity and routing.
  - 2fb1f605: canonical store and reviews.
  - f6cd3056: plan execution, fixture mode and page.
  - e1da3c38: ATLAS handoff and installer.
  - The final commit adds the E2E, regressions and this report.

Nothing here was deployed. No hosted project was changed. No provider was called.

---

## 1. What changed

### Phase 1: core behaviour

**Targeting comes from the Company Brain's target market, not the seller's own description.** In `companyBrainCompiler.ts`, SaaS context is detected only from the *target* fields (industries, target business models, target segments). `company.category` no longer becomes a target category. Buyer personas are never treated as negative titles. Generic default disqualifiers apply only when no industries are declared, and they never contradict the target.

`radarScanPlanner.ts` exports `radarTargeting(brain)`, which carries the following into every scan plan:
- industries, geography, size and business model;
- personas, buying signals (declared triggers), job titles and qualification;
- profile and approved-memory exclusions;
- evidence requirements.

A Northwind-style seller ("B2B SaaS revenue platform") that targets manufacturing now targets manufacturing.

**Typed monitoring requests become reviewable plans.**
- A message like "Create a monitoring plan…" saves a **draft** row in `monitoring_plans`. The draft records target, categories, sources, frequency, estimated credits and constraints.
- The reply starts *"Draft monitoring plan saved — nothing is running."*
- Planning never enables a watch and never calls a provider.
- `monitoring_plan_decide` is the only way to change a plan's state, and it is role-checked in the database:
  - `approve` and `reject`;
  - `activate`, the only step that creates an enabled `monitoring_subjects` row;
  - `pause`.

**Viewers are refused.**
- The pilot-chat monitor route checks the caller's role.
- `run-monitoring-scan` gates paid operations by role before it creates the admin client.
- `lisa-monitor` checks role on every user action.

**The Signals page belongs to LISA.** LISA's name, avatar, readiness, panel, placeholders, empty states, prompts and quick actions are all on the page. The panel sends `action_source: signals_lisa` with `lisa_mode`.

In pilot-chat, LISA's modes behave differently:
- **Brief, Analyze and Ask** answer from LISA's own prompt, which includes the Company Brain, canonical signals (cited `[S#]`) and plans. LISA answers sensibly even when there are zero signals.
- **Watch** drafts a plan.

Invented "insights" were removed. ORION's prompts were verified by the probes "Issue A" and "Issue B": three prioritized buying signals come from Brain reasoning, and the "Do not execute it yet" plan stays a draft.

### Phase 2: one canonical store

- **`signal_events` is canonical.** Radar and monitoring write canonical rows by default; `SIGNALS_V2=false/off` is an explicit opt-out. The strict `isSignalsV2Enabled` used by ATLAS paths is unchanged. Legacy `signals` rows are kept and merged into the feed by exact `legacy_signal_id`. Nothing is deleted.
- **Reviews of canonical events work.** Held migration `20261128150000` adds `signal_reviews.signal_event_id`, which comes with:
  - a foreign key;
  - one review per user per event;
  - a same-workspace trigger.

  It has a rollback.
- **Backfill.** `scripts/test-project/brain-test/backfill-canonical-signals.ts` is a dry run by default and works on Brain TEST only.

### Phase 3: ICP monitoring, provenance, actions

**The plan lifecycle has five distinct stages:**
- plan;
- draft;
- approve;
- **one-time run** (`lisa-monitor run_plan`, for approved or active plans only);
- **recurring activation** (`activate`).

**An ICP plan's own target now drives LISA's query planner.** This was a real bug: an approved ICP plan used to plan zero queries.

**The provider contract is independent of any one provider.**
- `selectLisaSource` decides, before anything runs, whether a run uses a provider or fixture mode.
- With neither available it answers `provider_not_configured`. No run is claimed and nothing is charged.
- **Fixture mode** (`LISA_FIXTURE_MODE` plus `LISA_FIXTURE_WORKSPACES`) uses synthetic sources: `*.example.test` hosts, "[TEST FIXTURE]" text and provider `fixture`. These runs are never charged and are capped at 30 queries.

**LISA's types work in ingestion, storage and UI:** hiring, funding, expansion, product launch and competitor.

**Every card shows its provenance:**
- source link and type;
- event date and its basis, and when it was detected;
- company and excerpt;
- verification, confidence and ICP relevance with reasons;
- what the row cannot establish.

**"Verified" has to be earned.** It requires corroborated, self-reported or provider-verified evidence, a source link and an active row. AI-inferred claims are never verified, however high their confidence.

**Recommended actions** (`_shared/signalHandoff.ts`) are ATLAS qualification, competitor review, content topic and "include in ORION brief". Every action has `requires_approval: true` and `executes: false`. There is no outreach action. Excluded companies get no discovery action.

### Phase 4: the page works

- **One classifier** (`src/lib/signalCardView.ts`) drives the tabs, counters, category filter and search. A tab and its count cannot disagree.
- **Every row renders** through `CanonicalSignalCard`. LISA's types used to be counted but never shown.
- **The review-status filter is real.** It was a no-op handler before. Cards have Reviewed, Save and Ignore buttons.
- **The Monitoring plans panel** offers Approve, Reject, Activate, Pause and Run once, with scan history from `lisa_scan_runs`.
- **States shown:**
  - loading;
  - not enabled;
  - provider missing;
  - failure;
  - empty.
- **Scans that ran nothing now say "Nothing ran … No credits were used."** False "monitoring" claims were replaced with "Monitoring is not active" unless a plan is active.
- **Filters with no collector were removed** (leadership, technology). The filter-coverage test enforces this.
- **Chat:** Markdown in the executive brief and LISA's answers now renders as headings, bold and lists, through a safe React renderer with no HTML injection.
- **The workforce chat dock** no longer covers LISA's rail on department pages.

### Phase 5: ATLAS handoff (provider-independent)

`SignalAtlasHandoffV1` (`_shared/signalHandoff.ts`) carries:
- workspace and company identity; the domain counts as verified only if the source is the company's own site or a stored account;
- type, event date and basis, evidence (url, excerpt, source type);
- verification level and confidence;
- ICP relevance and the exclusion check;
- the recommended discovery action, `qualify_company` with `requested_count: 1`. It always requires approval; paid discovery needs mission approval; fixture rows are `dry_run_only`;
- guardrails: no contact enrichment and no outreach.

It refuses in these cases:
- the signal is in another workspace;
- it is inactive or unverified;
- it is a competitor signal or unclassified;
- no company is identified;
- the company is excluded.

`collab/signalToAtlas.ts` wraps the handoff in the existing `agent_handoffs` contract (lisa → atlas, `atlas_research`), idempotent per signal. **Nothing in ATLAS was changed or installed.** The ATLAS V5 session consumes this contract through the shared branch.

### Phase 6: guarded LISA installer (prepared, not run on any hosted project)

The installer is `scripts/test-project/brain-test/install-lisa.sh`, run via `scripts/test-env/brain-test lisa`.

**It refuses:**
- any target other than `jekgwafobrzamoupehnn`, including production, ATLAS TEST and the rehearsal ref;
- a Northwind workspace;
- a database where browser roles can still write `signal_events`;
- `FIRECRAWL_API_KEY` or `LISA_V2_SCHEDULE_ENABLED` being present;
- any active cron job that calls LISA, monitoring or radar;
- a secret listing that fails.

**It installs:**
- **Migrations**, held, each in one transaction and skipped if already present:
  - `20261111120000_lisa_signal_engine` (its rollback was written in this change);
  - `20261128140000_signals_monitoring_plans`;
  - `20261128150000_signals_canonical_reviews`.
- **Functions:** `lisa-monitor`, `pilot-chat`, `run-radar-scan`, `run-monitoring-scan`. They use the Docker-free one-file bundle deploy (`deploy-functions.sh`).
- **Flags:** `LISA_V2_ENABLED` and `LISA_V2_WORKSPACES` (new: it scopes LISA to the listed workspaces), plus `LISA_FIXTURE_MODE` and `LISA_FIXTURE_WORKSPACES`, all pointing at the one fixture workspace.

It does **not** rebuild Brain TEST, attach cron, or set a provider key.

**Preflight and postflight are read-only.** Postflight checks:
- RPCs and tables exist, and RLS is on;
- `lisa_record_signal` is not callable by browser roles;
- there is no LISA cron;
- the Northwind signal and review counts are **unchanged** (they are compared before and after).

**Local rehearsal** against a Postgres database built by the contract-lane bootstrap, named after the ref, with a stubbed `supabase` CLI that recorded calls and deployed nothing. Results:
- All three rollbacks applied cleanly. The installer then applied all three migrations.
- All four real bundles built (lisa-monitor 132 KB, pilot-chat 1.48 MB, run-radar-scan 170 KB, run-monitoring-scan 1.64 MB).
- Flags were set for one workspace and postflight passed.
- A rerun skipped all three migrations.
- Northwind and `FIRECRAWL_API_KEY` were both refused.

---

## 2. Architecture after the fix

```mermaid
flowchart LR
  subgraph Brain["Company Brain"]
    P[profile + approved memory] --> L[loadCompanyBrainContext]
    L --> T[radarTargeting: industries, geo, size, model,<br/>personas, triggers, titles, qualification,<br/>exclusions, evidence rules]
  end
  subgraph Chat["pilot-chat"]
    U[user / LISA panel<br/>Brief · Watch · Analyze · Ask] -->|role check| M[monitor route]
    U --> LC[LISA converse<br/>Brain + signals + plans]
    M --> D[(monitoring_plans<br/>draft)]
  end
  T --> M
  D -->|monitoring_plan_decide<br/>approve / reject| A[(approved)]
  A -->|activate| S[(monitoring_subjects<br/>enabled)]
  A -->|run_plan once| LM
  S -->|recurring tick<br/>schedule flag OFF| LM
  subgraph LISA["lisa-monitor"]
    LM[role + approval gate] --> SRC{selectLisaSource}
    SRC -->|none| X[409 provider_not_configured<br/>nothing claimed or charged]
    SRC -->|fixture ws| FX[synthetic .example.test]
    SRC -->|provider key| PV[provider]
    FX --> PIPE[extract → verify count → relevance<br/>vs Brain → dedupe]
    PV --> PIPE
  end
  R[run-radar-scan / run-monitoring-scan] -->|canonical by default| SE
  PIPE -->|lisa_record_signal| SE[(signal_events<br/>+ evidence)]
  SE --> PG[Signals page<br/>one classifier: tabs · counters · filters · cards]
  PG -->|review| RV[(signal_reviews<br/>signal_event_id)]
  SE --> OR[ORION evidence + brief]
  SE --> LY[LYRA content brief<br/>confirmed claims sourced]
  SE --> H[signalHandoff:<br/>actions + SignalAtlasHandoffV1]
  H -->|agent_handoffs proposal<br/>requires approval| AT[ATLAS V5<br/>separate session]
```

---

## 3. Regression results (local, this commit)

| Suite | Result |
|---|---|
| Edge functions (`tests/edge-functions`, all) | 10,420 passed, 0 failed. Two audit probes were flipped because their findings are fixed. |
| Frontend (`tests/frontend/*.test.ts`) | 831 passed, 0 failed |
| Frontend Node (`*.test.cjs`) | 13 passed, 0 failed |
| LISA engine, handler and collaboration | 56 passed, plus 12 handler tests. New: plan run, fixture mode, workspace scope, provider refusal, no credits for fixtures. |
| Signal handoff | 5 passed |
| **17-step E2E, real Postgres + PostgREST + RLS** (`tests/db-contract/signalsEndToEnd.contract.test.ts`) | **2 passed**, covering all 17 steps |
| DB contract lane (full, real Postgres + PostgREST) | **494 passed, 0 failed** (16m47s) |
| `tsc` (app) | 23 errors, the pre-existing baseline; nothing new |
| ESLint on changed files | No new errors. `signalReviews.ts` went from 10 to 9; the rest are pre-existing `any`s. |

The 17 steps map to the E2E as follows:
1. LISA reads the Brain target market and its prompt.
2. An ICP draft plan is created from the owner's exact prompt.
3. A draft run is refused, and there are no signals, watches or runs.
4. The fixture source returns a manufacturing expansion event.
5. It is normalized and corroborated from 3 independent sources.
6. ICP relevance is recorded.
7. It is stored in `signal_events` with its evidence.
8. The owner's page shows it, labelled as a test fixture.
9. The category, tab and counters reflect it.
10. A canonical review is saved and the reviewed counter increases.
11. ORION's `retrieveEvidence` includes it, and ORION recommends next steps (no outreach).
12. The ATLAS handoff validates against the collaboration contract and is dry-run only.
13. Every confirmed claim in the LYRA brief is sourced from the event.
14. A rescan with a new request id adds no rows.
15. Another workspace cannot read it, run the plan, review it or activate it.
16. A viewer cannot approve, activate or run.
17. With no provider, disabled, or fixture mode set for a different workspace, the result is `provider_not_configured` or `lisa_v2_disabled`. No run is claimed and no rows are written.

---

## 4. Completion assessment (updated)

| Area | Audit | Now | What remains |
|---|---|---|---|
| Brain → targeting | 50% | **85%** | Size and qualification are carried into plans but not yet enforced by the Radar actors themselves (provider-side). |
| Monitoring safety (plans, approval, roles) | 30% | **90%** | The recurring scheduler is deliberately off (`LISA_V2_SCHEDULE_ENABLED`). The UI has no plan editing; to change a plan, reject it and ask again. |
| Canonical store and reviews | 40% | **85%** | Held migrations need approval per project. Backfill on Brain TEST is pending approval. |
| Signal discovery engine | 25% | **60% fixture-tested / 0% hosted** | No real provider was exercised. Leadership and technology have no collector. |
| Signals page | 35% | **80%** | No hosted browser verification yet (see §8). |
| LISA identity and routing | 30% | **80%** | The quality of real model answers is unverified without a hosted run. |
| ORION / LYRA / ATLAS integration | 40% | **75%** | ATLAS consumption of `SignalAtlasHandoffV1` is the ATLAS V5 session's to wire. |

---

## 5. Limitations that depend on a provider

- **No real signal provider is configured or tested.** LISA's provider path (Firecrawl) is unit- and contract-tested only through recorded or synthetic sources. Precision and recall against the live web are unknown.
- **Radar sources** (LinkedIn posts, comments, workflow trends, people) still need their Apify or Firecrawl keys. Without them every source is `setup_needed`, which is shown honestly.
- **Leadership-change and technology-adoption categories** have no collector, so their filters were removed. Legacy rows of those types still appear under "All".
- **Credits per plan** are estimated from `priceFor("signal_search")` × queries. Real provider pricing may differ.
- **Fixture mode proves the pipeline, not the market.** Every fixture row is labelled and can only produce a dry-run ATLAS handoff.

---

## 6. Brain TEST install commands (require approval; not run)

Run these on the owner's machine, which holds the Keychain-scoped Brain TEST credentials. First create a separate workspace in the Brain TEST app, for example "LISA Fixture Lab". **Do not use Northwind.**

Read-only preflight and plan (changes nothing):

```bash
scripts/test-env/brain-test lisa --workspace <fixture-workspace-uuid>
```

Install, only after approval:

```bash
scripts/test-env/brain-test lisa --workspace <fixture-workspace-uuid> --execute --confirm jekgwafobrzamoupehnn
```

Read-only postflight, any time later:

```bash
scripts/test-env/brain-test lisa --workspace <fixture-workspace-uuid> --postflight
```

Optional canonical backfill of legacy rows. It is a dry run by default; it adds rows and never changes or deletes any. Provide `BRAIN_TEST_URL` and `BRAIN_TEST_SERVICE_ROLE_KEY` from the Keychain; never paste them into chat.

```bash
deno run --allow-net --allow-env scripts/test-project/brain-test/backfill-canonical-signals.ts --workspace <workspace-uuid>
```

## 7. Guarded migration and deploy plan (approval gates)

| Gate | Action | Approve when | Rollback |
|---|---|---|---|
| G-L1 | Preflight (read-only) | Always safe | — |
| G-L2 | Apply 3 held migrations to Brain TEST | Preflight shows Brain V2 present, signal write lockdown present, workspace not Northwind, no paid key or schedule or cron | `rollback/20261128150000…`, `…140000…`, `…20261111120000…` in that order. LISA's recorded `signal_events` rows are kept. |
| G-L3 | Deploy `lisa-monitor`, `pilot-chat`, `run-radar-scan`, `run-monitoring-scan` (Brain TEST only) | G-L2 postflight ok | Redeploy the previous bundles from 0215bc85 using the same tool. Delete `lisa-monitor`. |
| G-L4 | Set the 4 workspace-scoped flags | G-L3 ok | `supabase secrets unset --project-ref jekgwafobrzamoupehnn LISA_V2_ENABLED LISA_V2_WORKSPACES LISA_FIXTURE_MODE LISA_FIXTURE_WORKSPACES` |
| Not planned | `LISA_V2_SCHEDULE_ENABLED`, any provider key, cron, production | Separate decision | — |

## 8. Manual UI and chat acceptance (after G-L4, in the fixture workspace)

1. **Signals page:** the header says LISA, with LISA's avatar and readiness. The empty state explains that nothing is monitored yet.
2. In the LISA panel, choose **Brief**: *"What should we watch for, based on our Company Brain?"* LISA answers from the Brain (manufacturing/distribution, the declared triggers) and says there are no signals yet.
3. Choose **Watch**: *"Create a monitoring plan to identify US manufacturing and distribution companies that are expanding or hiring Account Executives. Do not execute it yet."*
   - Expect "Draft monitoring plan saved — nothing is running."
   - Expect a plan card in **Monitoring plans** with status `draft`.
4. As a **viewer**, the Approve, Activate and Run once actions fail with a role message.
5. As an editor, **Approve**, then **Run once**.
   - The toast says *Fixture mode — test data, not market evidence* and gives the number of signals stored.
   - Recent scans shows the run, with 0 credits.
6. The feed shows an **Expansion** card from "Kestrel Fixture Fabrication" with:
   - a **Test fixture** badge, "Verified · independent sources agree", event date, source link and ICP relevance;
   - suggested steps (ATLAS qualify, ORION brief, content topic). None of them runs anything.
7. Filters: **Expansion** shows it and **Funding** hides it. Save it, set Review status to *Saved*, and it stays; set it to *Not reviewed* and it is hidden. The counters update.
8. Click **Run once** again: no duplicate cards appear.
9. Ask ORION: *"Based on our Company Brain, which three buying signals should we prioritize and why?"* Expect reasoning from the Brain. Then ask *"What did LISA find this week?"* and expect the fixture event, cited and labelled as test data.
10. The executive brief renders headings and bold text, with no raw `##` or `**`. The chat pill does not cover LISA's composer.
11. Northwind: open its Signals page and confirm nothing new appears there (postflight also checks the counts).

## 9. Fixture-tested vs hosted-verified

| Claim | Fixture/local-tested | Hosted-verified |
|---|---|---|
| Targeting from the target market (not the seller) | ✅ unit + probe | ❌ |
| Monitor request → draft only; viewer refused | ✅ fake-network pilot-chat + DB | ❌ |
| Plan approve / activate / pause by role | ✅ real Postgres RLS | ❌ |
| Run once → canonical row with evidence, corroboration, relevance | ✅ real DB (fixture source) | ❌ |
| Page: cards, filters, counters, reviews | ✅ pure presenter + DB review | ❌ (no browser run against a hosted project) |
| ORION evidence, LYRA brief, ATLAS handoff from the stored row | ✅ real DB | ❌ |
| No duplicates, isolation, `provider_not_configured` | ✅ real DB | ❌ |
| Installer refusals, idempotence, bundling | ✅ local rehearsal (stub CLI) | ❌ (awaiting approval) |
| Real provider signal quality | ❌ | ❌ |
