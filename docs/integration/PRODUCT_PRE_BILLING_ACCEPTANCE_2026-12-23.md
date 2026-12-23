# Agentory — Product Intelligence & Pre-Billing Acceptance (2026-12-23)

**Verdict.**
- **Hosted offline acceptance: GO**, on the conditions in §13.
- **Apify activation: NO-GO for now.** It follows only after hosted offline acceptance passes and the owner approves the live plan.

Everything in this report ran offline, with **$0** of provider spend. There were no hosted database or schema changes, no deployments, and no secret or billing changes.

## Status levels used in this report

| Level | Meaning | Where this work is |
|---|---|---|
| **Code implemented** | in the repository, committed | ✅ all items in §3 |
| **Local tests passed** | edge, frontend and disposable-database suites on this machine | ✅ §8 (0 failures) |
| **Hosted acceptance completed** | the same flows on Brain TEST `jekgwafobrzamoupehnn` | ❌ not run — needs deploy approval (§11) |
| **Live provider verification completed** | real Apify / Firecrawl / model responses | ❌ not run — billing postponed |

No claim below is stronger than its level. Wherever "verified" appears, it means verified by a local test. It never means verified in a hosted or live environment.

---

## 1. Exact branch and commit references

### Branch heads

| Ref | Commit | Notes |
|---|---|---|
| Account 1 branch `claude/agentory-audit-roadmap-64uq8n` (before this work) | `9905b762`, work `29a1719a` | the previous readiness report |
| Account 2 branch `claude/discovery-offline-acceptance` | `c5a3af26` | merge-base with Account 1: `d9388e71` |
| Named-company fix | `6c93d839` | ancestor of HEAD ✔ (also deployed earlier as lead-pipeline v25) |
| `launch/hardening` | `d46474e4` | **untouched**; nothing was merged into it |

### This work, in order, on `claude/agentory-audit-roadmap-64uq8n`

| Commit | What it does |
|---|---|
| `2f053532` | Merges Account 2 into Account 1. Conflicts resolved with Account 2's versions; my duplicate refusal helpers were dropped. |
| `219346f6` | ORION reads D2: assessment read model, cards v2, and gaps 1–7 |
| `c9de49a4` | LISA: no unsupported urgency; an out-of-scope country is a stated deduction; acceptance-gap tests |
| `11a0fdfd` | Workflows A/B/C offline; ORION links LISA events by stored domain or slugged key |
| `10e87a70` | Recommendations panel (card metadata plus client panel) |
| `5c09f4c4` | DB contract test: ORION's D2 reads through real PostgREST |
| *(this report)* | the commit that adds this file |

### Verification and history
- Verified with `git merge-base --is-ancestor`:
  - `6c93d839` and `c5a3af26` are both in HEAD;
  - the remote branch is an ancestor of HEAD, so the push is a fast-forward with no force.
- Account 2's work is preserved: all 7 of its unique commits are in history. Where both accounts fixed the same thing, its refusal API (`isProviderRefusal`, `failedChargeUsd`, `safeProviderMessage`, `ApifyRefusal`) is the version kept.
- My earlier readiness report's §3.2 is superseded by that implementation.

## 2. Integration architecture

### The chain

```
User goal ─► Company Brain (effective profile, goals, personas, exclusions)
   │
   ├─► LISA plan ─► search (Firecrawl seam) ─► cheap extract ─► classify ─► verify
   │      ─► bounded source reading (page + grounded facts) ─► relevance ─► record RPC ─► signal_events
   │
   ├─► ATLAS / D1 (lead-pipeline): hand-off rebuilt server-side from the stored signal
   │      ─► gates: handoff_not_verified · synthetic fixture = dry run
   │      ─► signed, priced plan ─► owner approval ─► ledgered Apify (lookup + company record)
   │      ─► accounts + lead_candidates.raw.agentory_pipeline (eligibility, HARD checks, rank, verification)
   │
   └─► ORION (pilot-chat): membership-checked retrieval (leads + signals + Brain)
          ─► D2 read model per lead:  Account 2's discoveryBridge → assessCompany → opportunityScore
          ─► ranked list ─► recommendation cards ─► answer checker
          ─► metadata.orion_recommendations ─► Recommendations panel (display only)
```

### Rules the integration keeps
- **One scoring.** ORION has no score of its own. It runs Account 2's D2 functions on the stored fields and shows their output. `fit_score` is shown as "discovery rank", never as fit.
- **Four judgments kept apart:**
  - eligibility: D1/D2 HARD checks only;
  - product fit: "not assessed" until an M-1 commercial assessment exists;
  - opportunity score: valid only when not ineligible, and capped at 49 while pending;
  - decision-maker readiness: from stored people only, never invented.
- **Integration map:**

| State | Items |
|---|---|
| Implemented and integrated | D1 named-company; refusal reasons; observation clock; D2 bridge and score; ORION D2 read model; cards v2; LISA gap fixes; Recommendations panel |
| Partial | Product fit (needs M-1 plus approved model calls). Employee size on `accounts` (read side falls back; the write side is lead-pipeline's). |
| Disconnected by design | M-1 store (held). LISA research from a card (proposed and priced; never auto-run). |
| Unverified (live) | Actor output shapes; the cause of the AmericanMaid HTTP 409; live identity resolution; decision-maker search; real trigger dates; hosted flag state |

## 3. Implemented changes

### ORION reads D2 — `orionAssessmentReadModel.ts` (new)
- Builds the D2 input from what a lead stores:
  - ATLAS's current verification checks, else the discovery run's HARD checks;
  - `brain:` ids become company-policy criteria;
  - the hand-off signal only when the lead names it.
- The Brain's target industries become **one any-of preference**, scored provider-reported through the existing `industryFamilies` taxonomy.
- Size comes from ATLAS's verified fact, else `accounts.employee_count`, else the stored size check.
- **Product fit** is "not assessed — no commercial assessment has been made".
- **Buyer fit** is "no decision-maker on file (personas: …)". No persona is invented.
- The synthetic flag (`.example`/`.test`, `is_fixture`, `syn-` URLs) is carried through.

### Retrieval
- The lead select adds named JSON paths (`d2_eligibility`, `d2_qualification_checks`, `d2_verification_checks`, `d2_verification_facts`) plus `accounts(industry, employee_count, linkedin_url)`.
- It never selects the whole `raw`.

### Cards v2 — `orionRecommendations.ts`
- D2 lines: eligibility, opportunity, product fit, buyer, size and identity, with `[SYNTHETIC TEST DATA]` where it applies.
- A D2-proven ineligible company is never offered.
- A proven-eligible company skips re-verification.
- Every next step carries a cost:

| Step | Cost shown |
|---|---|
| ATLAS company record | ≤ $0.00405 |
| ATLAS decision-maker search | ≤ $0.10 per company, ≤ 5 people |
| LISA scan | marked as paid (Firecrawl plus model); priced before approval. It previously read "no provider spend", which was wrong. |

- The answer checker refuses "qualified lead" and "strong fit" (negations are allowed).

### Workspace facts — gaps 1, 2, 3, 4 and 6
1. **Status "qualified"** is annotated as "ATLAS's company verdict on the mandatory rules (eligibility), NOT a sales qualification".
2. **Discovery rank 0** with no fired factor reads "not ranked", not "0/100 fit".
3. **Signals are matched by:**
   - the lead's `signal_id`;
   - the stored company domain, or LISA's **slugged** subject key. The old `subject_key includes domain` check never matched slugged keys; found in workflow B.
   - the canonical company name, which covers identities with no domain (gap 6).
4. **Size** falls back to the verified fact or the stored size check, and names where it came from.

### LISA — `lisa/relevance.ts`
- **Undated events:** why-now says "on a date the source does not give (how recent it is is unknown)". It used to say "recently".
- **Removed claims:** "decisions are being made now" and "right now".
- **Geography:** a named foreign country outside the Brain's geographies is a stated −15 reason. An unrecognised place stays unknown.

### Dashboard
- **Server:** `recommendationView` (`orion-card-view-1`), attached by pilot-chat as `metadata.orion_recommendations` whenever it already builds cards.
- **Client:**
  - `src/lib/chat/orionRecommendations.ts`, a defensive parser: unknown means synthetic, and approval is required by default;
  - `OrionRecommendationsPanel.tsx`, mounted beside the Evidence panel in `ChatView.tsx`.

## 4. LISA acceptance results

Every case ran through the real pass (plan → search → extract → classify → verify → read → relevance → store), over recorded synthetic responses.

| Case | Result | Test |
|---|---|---|
| Expansion, hiring, funding, launch, second round | event kept and typed; Series B ≠ C | `lisaEngine` (existing) |
| Job listing vs news | careers / job-board page → `not_an_event`, empty result honest | `lisaPreBillingAcceptance` L1 |
| Multiple independent sources | corroborated, 2–3 evidence rows | `lisaEngine` |
| Single source | `single_source`, −15, never elevated | L9, `lisaEngine` |
| Duplicates / retries | one event; a re-run is all duplicates | `lisaEngine`, workflow A-reuse |
| Contradictions | contradicted, never verified | `lisaEngine` |
| Missing event date | `event_date` null, never the observation date; why-now says the date is unknown; no recency points | L3 |
| Old / stale news | dropped as stale | `lisaEngine` |
| Publication vs event date | the publication date is the announcement date; a future opening is never "happened" | L2 |
| Incorrect identity | named subject not on the page → dropped; ambiguous name → nothing bought | `lisaEngine`, D1 I1/I2 |
| Out-of-scope geography | Germany for a US/Nordics Brain → stated −15; a US town the matcher can't place → unknown | L5 |
| Out-of-scope industry or facility | distribution vs plants; plan scope overrides the Brain | existing scope suites, L6 |
| Empty results | `empty`, not an error, no padding | L1, `signalProviderTruth` |
| Unreadable pages | `invalid_hit`; nothing guessed from the URL | L4 |
| Rate limit | stops the pass; no retry or further spend | L7 |
| 5xx / timeout | counted; each planned query runs once; no retry | L7 |
| Explicit limits vs Brain | `max_searches: 1` → exactly 1 provider call; plan scope overrides Brain industries | L6 |
| Unsupported urgency | no "right now / urgent / being made now / ready to buy" in why-now or next step; every next step says approval is required | L8 |
| Workspace isolation | other-workspace rows never read | `signalsWorkspaceIsolation`, workflow C |
| Synthetic evidence | `.example` only. It never becomes a why-now (B), and never starts paid discovery (A0). | L9, workflows A0 and B |

**Observation (not changed).** A headline such as "Brightforge Robotics to hire 300 workers…" was dropped as `identity_unresolved`. That is conservative: no false signal results. Recall for "X to hire" headlines should be measured on real responses during live verification.

## 5. D2-to-ORION results — 7 gaps

| # | Gap | Status | Proof |
|---|---|---|---|
| 1 | "qualified" while only eligibility is established | **Fixed (read side).** The stored status is unchanged; ORION annotates it, cards say "eligibility, not a sales qualification", and the checker refuses "qualified lead". | `d2OfflineAcceptance` H3, `orionD2ReadModel` R1/R6, DB contract |
| 2 | `fit_score` stays 0 | **Fixed (read side).** Shown as "discovery rank 0: no ranking factor fired"; the opportunity score is the number shown. | H3, R1 |
| 3 | signal count 0 despite a linked id | **Fixed.** Match by `signal_id`, stored domain or slug, or canonical name. | H3 (`signal_id`), workflow B (`domain`) |
| 4 | employee size inconsistent | **Partial.** The read side falls back to the verified fact or the size check, with its basis. `accounts.employee_count` is still not written by lead-pipeline (recommended to Account 2). | H3, R5, DB contract |
| 5 | product fit "not assessed" | **Correct as is.** It is now stated with its reason. It can only change with M-1 plus approved model calls. | R1 |
| 6 | no-domain identity blocks signals | **Fixed.** Canonical-name match (legal suffixes ignored, never a substring). | `signalsFor`, H3 |
| 7 | industry taxonomy | **Fixed for preferred alignment.** A subtype aligns, another family deviates, an unknown label is unknown, and it never affects eligibility. | R2/R3 |

On Account 2's H3 test: it was pinned "so a fix flips them". Only the assertions the fixes flip were updated, each with a comment.

## 6. Signal-first and lead-first results

These ran through the real handlers with every network edge faked. `workflowsPreBilling.test.ts` has 5 tests and passes all of them.

| Workflow | What it proves |
|---|---|
| **A0 — synthetic signal** | A synthetic event LISA read and persisted reaches D1 as a **dry run**: "nothing was bought", 0 Apify starts, nothing written, 0 model calls. |
| **A — signal-first** | Stored event → D1 hand-off → signed, priced plan → approval → **exactly 2 Apify starts** (lookup + record) within the approved estimate, ledger settled in this workspace → ORION card: eligible, product fit not assessed, synthetic flag, why-now 2026-11-10 (event date), no "qualified/strong fit". |
| **A — reuse** | A LISA re-run gives 0 new events and 1 duplicate. Re-approving the same run gives **no new Apify start** (ledger replay). Asking ORION twice gives the identical answer and no new work. |
| **B — lead-first** | ORION proposes "LISA: research … (requires approval, paid, Firecrawl + model, priced before approval)" and runs nothing. The approved scan uses ATLAS's canonical identity: `subject_key` is the slugged domain. The event links by domain with **no new Apify purchase**. Synthetic evidence never becomes a why-now. |
| **C — executive** | `loadOrionEvidenceDigest(executive)` over a database holding two workspaces: no other-workspace id or domain appears; a non-member reads `null`; every card cites stored evidence and requires approval; no contact is made or claimed. |

Every workflow test stubs `globalThis.fetch` and asserts **zero network calls**.

## 7. Dashboard status

- **Implemented:** the Recommendations panel. It uses the same surface, tokens (`--ag-border`, `--ag-surface`, `--ag-fg*`), 14 px radius, pill style and collapse as the Evidence panel beside it. No unrelated redesign.
- **Not found:** the repository has no written "titanium" spec, so the existing Evidence-panel and mission-card visual language was followed.
- **Each card shows:**
  - company and identity status;
  - eligibility pill and text;
  - product fit;
  - opportunity score (only when valid), tier and cap;
  - decision-maker line;
  - why it matters;
  - why now, with event date and freshness (fresh / this quarter / older / undated — an observation date is never shown as fresh);
  - evidence refs;
  - next step with department, "needs your approval" and cost ("up to $…" or "priced before approval");
  - a synthetic-test-data pill.
- **Display only:** the only button is the collapse toggle. Nothing approves, contacts or spends.
- **Verified by:** parser plus a round trip from a real D1 card (3 Deno tests), `react-dom/server` render (2 Node tests), `tsc` on the app, and the `vite build` passing.
- **Not verified:** it has **not** been seen in the running app. The panel appears only when the ORION evidence flag and the recommendation-cards flag are on and the question is a recommendation question.

## 8. Test counts and failures

| Suite | Result |
|---|---|
| Edge (`tests/edge-functions`, full) | **11,121 passed, 0 failed** (2m28s) |
| Frontend, Deno (`tests/frontend`, `test:ui`) | **936 passed, 0 failed** |
| Frontend, Node render (`tests/frontend/*.test.cjs`) | **15 passed, 0 failed** |
| DB contract (local disposable PG 17.12 + PostgREST 12.2.3): `pipelineStoreConcurrency` (M-1, CC1–CC14) | **33 passed, 0 failed** |
| DB contract: `schemaCompat` | **4 passed, 0 failed** (5 non-literal selects listed, as designed) |
| DB contract: `orionD2Reads` (new) | **2 passed, 0 failed** |
| `deno check`: pilot-chat, lead-pipeline, lisa-monitor, run-monitoring-scan, daily-brief | all OK |
| `vite build` | OK |

**New tests in this work:**
- `orionD2ReadModel` (7);
- `lisaPreBillingAcceptance` (9);
- `workflowsPreBilling` (5);
- `orionRecommendationsView` (3);
- `orionRecommendationsPanel` (2);
- `orionD2Reads` contract (2).

**Lint:** new files are clean. The remaining ESLint and `deno lint` `any` findings in `ChatView.tsx` and `orionWorkspaceFacts.ts` are pre-existing lines.

The disposable database was created on `127.0.0.1` and deleted afterwards. The lane refuses any non-localhost URL.

## 9. Actual external provider call counts (this work)

| Provider | Calls | Spend |
|---|---|---|
| Apify | **0** (all starts went to `fakeApify`) | $0 |
| Firecrawl (search and scrape) | **0** (`fixtureSource`, `fixturePageSource`) | $0 |
| LLM / model | **0** (recorded readings, `fakeModel`) | $0 |
| Hosted Supabase (TEST or production): queries, migrations, deploys | **0** | — |
| Secrets / billing changes | **0** | — |

## 10. Remaining blockers

1. **Hosted offline acceptance not run.** It needs deploy approval for pilot-chat, lisa-monitor and agent-collaboration, plus the frontend.
2. **Flags must be confirmed on TEST:**
   - the ORION evidence flag and workspace scope;
   - the recommendation-cards flag;
   - `LISA_SOURCE_READING_ENABLED`. Without source reading, a signal is never "read and grounded", so D1's `handoff_not_verified` refuses every hand-off. That refusal is correct, but it would block the signal-first flow.
3. **Product fit** stays "not assessed" until M-1 is approved and applied, and commercial assessments (model calls) are approved.
4. **`accounts.employee_count` write side** (lead-pipeline projection) is still missing. ORION now reads around it. This is a fix for Account 2.
5. **Live unknowns:**
   - Apify actor output shapes;
   - the cause of the earlier AmericanMaid HTTP 409 (Account 2's refusal reporting will now surface it, at $0);
   - real identity resolution and decision-maker search;
   - real trigger dates;
   - LISA recall on "X to hire" headlines.
6. **The Recommendations panel** has not been viewed in the running app.

## 11. Required migrations and deployment sequence

**No migration is required for this work.** The new reads use existing columns: `lead_candidates.raw`, `signal_id`, and `accounts.industry/employee_count/linkedin_url`. This was proven against the migrated schema by the `orionD2Reads` contract test. M-1 stays **held**; apply it only on separate approval (preflight, apply and post-apply scripts are in `scripts/test-project/brain-test/`).

**Proposed sequence. Each step needs explicit approval; none was done.**
1. Review this branch. Do **not** merge it into `launch/hardening` without approval.
2. Record the currently deployed versions of pilot-chat, lisa-monitor and agent-collaboration on TEST, for rollback.
3. Deploy **pilot-chat** to TEST. It carries the ORION read model, cards v2, card metadata, workspace facts and LISA relevance wording.
4. Deploy **lisa-monitor** and **agent-collaboration** to TEST. Their only change is relevance wording and the geography deduction.
5. Deploy the frontend preview with the Recommendations panel.
6. Hosted offline acceptance on TEST, with the provider keys of the TEST workspace unset or capped at $0, and fixtures only:
   - workflow C (ORION on stored rows);
   - workflow A0 (synthetic → dry run);
   - one recommendation question per card state;
   - confirm 0 provider calls in the ledger and logs.
7. Only after step 6 passes: the owner activates Apify billing and runs the live plan (`D1_APIFY_LIVE_ACCEPTANCE_PLAN.md`), with its caps.

## 12. Rollback plan

- **Functions:** redeploy the versions recorded in step 2. Nothing here writes new data shapes. Card metadata is additive, and old clients ignore it.
- **Frontend:** revert `10e87a70`'s client files, or simply roll back the server, because the panel renders nothing without `metadata.orion_recommendations`.
- **Code:** `git revert` of `219346f6`, `c9de49a4`, `11a0fdfd`, `10e87a70` and `5c09f4c4` (independent; revert in reverse order). The merge `2f053532` is kept, since it carries Account 2's work.
- **Data:** none to roll back. No hosted writes, no migrations. If M-1 is applied later, its rollback is `supabase/migrations-held/rollback/20261213120000_pipeline_store_commercial_assessments.down.sql`, which was tested locally by CC14.

## 13. GO / NO-GO

**Hosted offline acceptance: GO**, provided that:
- the owner approves deploying pilot-chat, lisa-monitor and agent-collaboration to TEST, and the frontend preview;
- TEST provider spend is held at $0 during the run;
- the three flags in §10.2 are confirmed;
- only synthetic or approved replay data is used.

The basis: code implemented, all local suites green (0 failures), 0 provider calls, and isolation, approval and synthetic guards proven by tests.

**Apify activation: NO-GO until:**
1. hosted offline acceptance passes with 0 provider calls in the ledger;
2. source reading is confirmed on TEST, so real hand-offs can pass `handoff_not_verified`;
3. the owner approves the live plan and its caps: record ≤ $0.00405 per company, decision-makers ≤ $0.10 per company, mission cap as signed;
4. the earlier 409 cause is read from Account 2's refusal detail on the first approved attempt, at $0 if refused.

Live provider verification (the fourth status level) has **not** been completed for anything in this report.
