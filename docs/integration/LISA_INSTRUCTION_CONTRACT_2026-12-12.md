# LISA instruction contract — round 2 (2026-12-12)

Branch `claude/lisa-instruction-precedence`. It builds on round 1 (`465626db`), which was based on `550d2e3`. Brain TEST (`jekgwafobrzamoupehnn`) only.

Nothing in this round needs a migration, a secret change or a paid call. Nothing has been merged or deployed.

## What changed and why

| Requirement | Change |
|---|---|
| **1. Structured understanding** | **Each part now carries its own qualifiers.** `RequestV1` part `constraints` holds exclusions (event, facility, industry, geography, company), `requirements_exclusive` ("only"), evidence fields, limits (searches, source reads, results, spend) and conditions. A top-level `execution` holds plan-only and the agent restriction. The Chat Brain schema requires these fields, the prompt explains objectives versus qualifiers, and the parser validates them.<br>**Agent restriction.** The round-1 `LISA-only` keyword regex is removed; the restriction now comes only from `execution.agent_restriction`.<br>**Company Brain.** Its signals and evidence fill a request only where it leaves them unspecified. |
| **2. Mission construction** | **`workforce/normalizeParts.ts`** runs after understanding and before routing. It uses only the understanding's own structure:<ul><li>A discovery fragment that no work ask points at folds into the discovery it qualifies.</li><li>Research on the events of a discovery in the same message is fact extraction, and stays with that discovery.</li><li>Equivalent event discoveries merge only when their qualifiers are compatible.</li><li>Different populations, company discovery, ATLAS research and ORION evaluation are never merged.</li></ul>**Routing.** Research on `signal` after a discovery goes to LISA, not ATLAS.<br>**Trace.** The routing trace records `part_merges`, each part's constraint *structure* (no user words) and `execution`. |
| **3. Mixed-use facilities** | **New attribute `lisa/extract.ts facilityUse`:** `manufacturing` / `distribution` / `mixed_confirmed` / `unresolved`. It needs an explicit production activity or asset; the bare word "manufacturing" is not enough.<br>**Event identity is unchanged.** The `facility` class, event instance keys, legacy keys and canonical merging are untouched; the new attribute is used only for scope.<br>**Scope:** confirmed mixed-use is eligible; warehouse-only is excluded; unclear sites are kept for reading and shown as an open gap.<br>**Older observations** without the attribute behave exactly as before. |
| **4. Plan completeness** | **Inputs.** The plan builder takes the structured qualifiers first; the round-1 text reader can only narrow them (union of exclusions, the lower limit, intersection of "only" lists).<br>**Categories.** These now come from the understanding's grounded requirements. Bare category words count only when no requirement exists, so an evidence field such as "investment amount" no longer adds Funding.<br>**Evidence.** `evidence_requirements` is the user's fields plus the `source_url, event_date` baseline. The Company Brain's list is used only when the user stated none, and `evidence_basis` says which applied.<br>**Mixed-use default.** A plant-only scope automatically sets `mixed_use_policy: manufacturing_confirmed`.<br>**Stamp.** `scope.instructions_version = lisa-instructions-2`.<br>**Wording.** The source text no longer claims "independently verified": each signal states whether it is company-announced or independently corroborated.<br>**UI.** The Signals panel shows the same stored fields as the chat reply (`planInstructionLines`). |
| **5. Runtime enforcement** | **Before any provider call**, `lisa-monitor run_plan` refuses (409 `plan_instructions_invalid`):<ul><li>a plan without the stamp (every draft saved before this build, including the two P0 drafts);</li><li>a plan that watches an excluded category or keeps an excluded facility in scope;</li><li>an invalid limit.</li></ul>**Panel.** It applies the same check, so Approve and Run once are disabled for such drafts.<br>**Scheduled ticks** of already-active plans are not affected. |
| **6. Discarding the invalid drafts** | **`scripts/test-project/brain-test/lisa-invalid-drafts.sql`.** It is read-only by default. It rejects only with explicit ids and `confirm=REJECT_2`. It changes only unstamped, never-approved Northwind drafts, and only if exactly 2 rows match. **Not run; not approved.** The preferred route is the Reject button. |

## Regression

| Suite | Result |
|---|---|
| Edge functions (`deno test tests/edge-functions/`) | **10,800 passed / 0 failed** (round 1: 10,775; new tests added) |
| Frontend (Deno) | 930 / 0 |
| Frontend (node `.test.cjs`) | 13 / 0 |
| Infra / deploy safety | 341 / 0 |
| `deno check` pilot-chat, lisa-monitor, lead-pipeline, daily-brief, workforce-dashboard | rc = 0 |
| ESLint, changed files | no new findings (the 27 existing `any` errors in pilot-chat are unchanged) |
| `lisa-invalid-drafts.sql` on a local Postgres stub | Read-only by default. Refused with 1 id, with a stamped id, and with another workspace's id. Rejected exactly the 2 bad drafts. Approved, stamped and other-workspace rows untouched. |

**New tests**
- `tests/edge-functions/_shared/signals/instructionUnderstanding.e2e.test.ts` (12 tests). These are whole chat turns with paraphrased messages.
- `tests/edge-functions/_shared/signals/instructionContract.test.ts` (12 tests). This covers:
  - the parser and `normalizeParts`, including the genuine LISA → ATLAS → ORION mission;
  - merging structured and text instructions;
  - evidence handling;
  - mixed-use: classification, scope, assessment, and stable instance and legacy keys;
  - the run guard and the panel lines.
- `lisaMonitorHandler.test.ts`: run_plan refuses unstamped and self-contradicting plans, with nothing claimed, charged or sent.

**Results on the original code** (the e2e file uses only test helpers, so it ran unchanged against both earlier commits):

| e2e test | 550d2e3 | 465626db (round 1) | this build |
|---|---|---|---|
| paraphrase: exclusions and spoken-number limits (clean reading) | FAIL | FAIL | pass |
| paraphrase: same, with excluded events echoed as requirements | FAIL | FAIL | pass |
| "plant expansions and nothing more" (only, paraphrased) | FAIL | FAIL | pass |
| discover expansions + extract facts → one LISA draft, evidence kept | FAIL | FAIL | pass |
| agent restriction paraphrase ("keep the other agents out") | FAIL | FAIL | pass |
| plan does not claim "independently verified" | FAIL | FAIL | pass |
| positive control: hiring | pass | pass | pass |
| positive control: technology adoption | pass | pass | pass |
| positive control: expansion + hiring together | pass | pass | pass |
| Brain fills an unspecified request | pass | pass | pass |
| genuine LISA → ATLAS → ORION mission | pass | pass | pass |
| ATLAS company discovery is not turned into a LISA plan | pass | pass | pass |

`instructionContract.test.ts` cannot load on either earlier commit: it imports the new modules (`normalizeParts`, `mergeInstructions`, `facilityUse`, `planInstructionProblem`). Round 1's own suite still fails 12 of 13 on 550d2e3.

**Existing tests updated (intended behaviour changes)**
- `v22Intelligence` scope assertion: adds the stamp, `category_basis` and the mixed-use policy.
- `instructionPrecedence` routing test: the agent restriction now comes through `applyExecution`, not a keyword.
- `lisaMonitorHandler` plan fixtures: now carry the stamp.

## Deployment (not approved yet)

**What to deploy.** Only **pilot-chat** and **lisa-monitor** change functionally. lead-pipeline, daily-brief, workforce-dashboard, run-monitoring-scan and agent-collaboration were bundled at both `465626db` and this build, and differ only in the generated build header.

**Frontend.** The Signals panel shows the instruction lines and disables Approve and Run once for invalid drafts. It needs a frontend build for the UI to match the chat reply. The run guard does not depend on the frontend.

Run these from a clean checkout at the final SHA, using the guarded Brain TEST deployer:

```bash
git fetch origin claude/lisa-instruction-precedence && git worktree add --detach ../lisa-deploy <FINAL_SHA> && cd ../lisa-deploy && npm ci
```

```bash
bash -c '. scripts/test-project/brain-test/deploy-functions.sh; brain_test_deploy_functions jekgwafobrzamoupehnn pilot-chat lisa-monitor'
```

**Rollback** to the deployed LISA V2.2 build (`550d2e3`; the `supabase/` tree is identical to `00e2cb8`):

```bash
git worktree add --detach ../lisa-rollback 550d2e3239d15542259f8c99db73fbcde6a6a86f && cd ../lisa-rollback && npm ci
```

```bash
bash -c '. scripts/test-project/brain-test/deploy-functions.sh; brain_test_deploy_functions jekgwafobrzamoupehnn pilot-chat lisa-monitor'
```

Plans saved by this build stay readable by 550d2e3, which ignores the extra JSON fields.

## Read-only diagnostics

Draft contents and the routing trace of the turn that created each draft. This shows `instructions_version`, evidence and its basis, each part's constraint structure, `execution` and `part_merges`.

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/lisa-plan-instruction-trace.sql
```

The invalid-draft candidates and why each is invalid (read-only):

```bash
AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -f scripts/test-project/brain-test/lisa-invalid-drafts.sql
```

The edge-function logs also contain one `[pilot-chat][trace]` line per turn: Dashboard → Edge Functions → pilot-chat → Logs.

## Hosted acceptance prompts (planning only; no Run once without separate approval)

Before starting, reject the two old P0 drafts using **Reject** on the Signals page. After this deploy they also show as "cannot be approved or run".

1. **Test 2 (verbatim):** "Create a one-time LISA monitoring draft. Expansion ONLY. Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days. Exclude technology adoption and hiring. Exclude warehouse-only and distribution-only expansions. Include mixed-use facilities only if manufacturing activity is explicitly confirmed. Maximum 3 searches and 6 source reads. LISA-only task. One-time draft without execution."
   - **Expected:** Watching for Expansion only; up to 3 searches and 6 source reads; facilities = manufacturing plants, not warehouse or distribution sites; a mixed-use line; a "Not watched" line naming Hiring and Technology adoption ("you excluded it"); no mission card; one-time.
2. **Test 1 (verbatim):** "Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days, excluding warehouse-only and distribution-only expansions."
   - **Expected:** Expansion only, 3 searches, plant-only, a single LISA draft, no mission.
3. **Paraphrase:** "Track plant openings by US manufacturers with 10 to 200 staff over the past quarter. Leave recruiting and new software rollouts out of it, and anything that is purely a warehouse. Keep it to three lookups and half a dozen page reads."
   - **Expected:** the same scope as Test 2. Hiring and technology are excluded by the structured reading.
4. **Fact extraction:** "Discover US manufacturing expansions from the last 90 days and pull the announcement facts: investment amount, new jobs and the facility location."
   - **Expected:** one LISA draft, no mission. Evidence = source_url, event_date, investment amount, new jobs, facility location. Funding is not added.
5. **Positive control:** "Find US manufacturers with 10–200 employees that are hiring plant managers, last 60 days."
   - **Expected:** Hiring is watched. If the jobs provider is not configured, it is shown as not available rather than dropped.
6. **Genuine multi-agent:** "Find US manufacturing expansions, check which of those companies fit our ICP, and recommend the three best to approach."
   - **Expected:** a mission card with exactly one LISA step, then ATLAS, then ORION. LISA's step is its draft.

After each prompt, run the trace SQL. The new draft must show `instructions_version = lisa-instructions-2`, and its scope must match the reply and the Signals panel.

A single paid Run once of the approved Test 2 draft, followed by `lisa-v22-evidence-check.sql`, remains a separate approval.

## Compatibility

- **ATLAS branch** (`claude/atlas-workspace-apify-discovery`): no file is changed by both branches (checked against their merge base `00e2cb8`). `RequestV1` gains optional fields only, and ATLAS routing is unchanged; the positive tests above confirm it.
- **Database:** no schema change. Scope rides in `monitoring_plans.target.scope`, as in round 1.

## Planning acceptance check (read-only)

`scripts/test-project/brain-test/lisa-planning-acceptance.sql` matches each of the six prompts to its latest turn after `since`. For each turn it prints:
- the model's structured reading, part merges, route and mission tasks;
- the saved draft (categories, searches, source reads, scope, evidence) and the saved reply;
- a PASS/FAIL row per acceptance rule.

It then lists approved, active or paused plans without the stamp; these are affected by the mandatory stamp and are reported, not changed. It also shows the Chat Brain model cost for the window and proves no provider ran: LISA scan runs, provider calls and activations must all be 0.

It was validated on a local Postgres stub loaded with the six turns replayed through pilot-chat: 56/56 PASS. With a broken Test 2 draft injected, it fails exactly the broken rules.

Functions and the frontend are deployed from `6fac30f6`. This script was added after that revision and only reads data.
