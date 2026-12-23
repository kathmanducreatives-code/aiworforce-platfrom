# Routing correction, round 3 (2026-12-19)

Branch `claude/routing-correction-r3`, created from `claude/routing-correction-r2` at `db2eba1d`, the revision deployed to Brain TEST as pilot-chat v34 (lisa-monitor stays v24). M0 is unchanged.

Offline only. No deployment, merge, migration, secret or flag change, provider connection, monitoring run or paid call was made. M1 and M2 were not started.

## 1. Root causes

| Hosted finding (R2, manual inspection) | Root cause | Where |
|---|---|---|
| **L6**: asks `discover_new:p1, qualify:p2, evaluate_recommend:p3` were correct, but the mission planned `market_event_discovery → identity_resolution → decision_maker_discovery → opportunity_evaluation`, with no company verification | Three gaps. (1) `classifyPart` decides "people work" from the **part's shape** alone: entity `person`, or a `role` filter. It never consults the ask that the part serves. (2) The reading attached people shape to p2, most likely the Company Brain's buyer personas read into "the three best to approach", or entity `person`. That shape turned `qualify:p2` into decision-maker discovery, and the company verification disappeared. (3) The understanding completeness check has an entity rule for people asks but none for company asks, so nothing flagged a `qualify` ask on a people-shaped part. Nothing checked the mission against the asks either. | `workforce/route.ts` (`classifyPart`), `workforce/normalizeParts.ts`, `understandingCompleteness.ts` |
| **L6**: "recommend the three best" was lost | The requested `output.count` existed only on the part. Mission tasks had no field for it, so the card, the resume and acceptance could not see it. | `workforce/route.ts`, `workforce/mission.ts` |
| **L1**: the target became Manufacturing, Distribution, Field Services, Contracting | The plan builder counts an industry as the user's own **only** when the reading emits an `industry` filter. For "Find US manufacturing expansion announcements …" the reading kept "manufacturing" inside the event phrase. With no filter, the builder fell back to **all** of the Company Brain's industries, so the Brain broadened what the user had narrowed. The stored target is what lisa-monitor searches (`watchFromPlan`) and what the reply renders, so all three were wrong together. | `monitoringPlan.ts` (`requestTargeting`, ICP branch), `chatBrain.ts` (prompt) |
| Acceptance passed 113/113 despite both defects | No rule checked the positive industry scope, the L6 capabilities, unrequested people steps, the output count or the dependencies. A ranked-list validation that checked nothing was graded PASS. | `routing-acceptance.sql` |

## 2. Corrections

### 2.1 Mission objective preservation
- **Work follows the ask** (`normalizeParts`, step 0b). When **every** work ask on a research/read part is company work (`qualify`, `assess_fit`) and the part is shaped as people work, the part becomes company work:
  - entity becomes `company`;
  - its `role` filters are removed and recorded in `routing_trace.part_rewrites` as `dropped_roles`.

  The mirror rule turns a company-shaped part that only `find_people` / `verify_contacts` point at into people work. A part carrying both kinds is left alone; understanding completeness reports that merge. With no ask inventory, nothing changes.
- **The route mapping is unchanged.** `classifyPart` still maps a research part after discovery to company verification, and a person part to decision-maker discovery. It now receives a part whose subject agrees with what was asked. There is no prompt or keyword matching.
- **Requested output count.** `TaskSpec.inputs.count` carries `part.output.count` for every step that serves the part, including a deduplicated step. ORION's step says "Recommends the 3 best, as asked." After the resume it reports "N of the 3 requested recommendations".
- **Mission completeness validator** (`workforce/missionCompleteness.ts`, new). It compares the mission with the ask inventory:
  - **missing:** a work ask whose part has no step of a capability that does that work;
  - **unsupported:** a step nobody asked for. Identity resolution is allowed only when a later step depends on it;
  - **constraints:** a part's requested count is carried by the steps that serve it;
  - **dependencies:** every dependency exists and comes earlier, and each part's `depends_on` is kept between their steps.

  It is recorded on the mission (`mission.check`) and in `routing_trace.mission_check`, and logged when not ok. It does not rewrite the plan. With no inventory it reports `checked: false`.
- **Prompt.** `qualify` is always about companies. "The best to approach" is `evaluate_recommend`, not people work. A role filter belongs only on a person part.

### 2.2 Explicit scope precedence
- **The request's positive industries are resolved in this order:**
  1. its industry filters (`industry_basis: "request"`);
  2. else the Company Brain industries the request itself **names** (`"request_text"`). This reads the requirement phrases and the message without its exclusion clauses, matching by word stem, so "manufacturers" names "Manufacturing";
  3. only when the request names none does the Brain fill the field (`"company_brain"`). The reply then says "(industries from your Company Brain: the request named none)".
- **Words that describe a kind of site never select an industry.** Examples: "distribution-only", "warehouse sites", "distribution centers". This holds whether or not the sentence was read as an exclusion. Facility exclusions stay facility exclusions.
- **Brain and request exclusions, safety guards and mandatory constraints are applied after the resolution, unchanged.** Size and location already preferred the request.
- **Stored, searched and rendered scope agree.** lisa-monitor builds its search scope from the stored `target.industries` (`watchFromPlan`, unchanged), and the reply renders the same label. The tests check all three.
- **Prompt.** An industry inside an event phrase ("US manufacturing expansions") is also an industry filter.

### 2.3 Acceptance coverage (`routing-acceptance.sql`)
New rules, graded on first attempts only:
- **L1–L6**, scope:
  - positive industry scope is manufacturing only (stored target);
  - the industries came from the request (`industry_basis`);
  - the rendered `- Target:` line matches the stored industries and shows no other.
- **L6**, mission:
  - steps are exactly discovery → identity → company verification → ORION;
  - company verification is planned for `qualify`;
  - the requested count 3 is understood;
  - ORION's step carries the count 3;
  - dependencies: identity after discovery, verification after identity, ORION uses the verification.
- **L6, V, S2:** no decision-maker step that nobody asked for.
- **L6, M6, DM, V:** the mission check is ok.
- **Every mission:** no step executing or completed at planning time.
- **S2:** the ranked list is graded in three states (below), and a separate row records whether ORION's evidence context loaded.
- **New optional control SB** ("Find US expansion announcements from the last 90 days."): the Brain fills the unstated industry and says so.

**Result taxonomy.** Every graded row is one of:

| Result | Meaning |
|---|---|
| PASS | The rule was checked and holds. |
| FAIL | The rule was checked and does not hold. |
| NO DATA | Nothing was recorded to judge, e.g. a pre-R3 mission without a check. |
| VALIDATION SKIPPED | A validator ran but had nothing to validate: the ranked-list contract applied but the answer had no numbered list, or the mission had no ask inventory. It is **never** counted as a pass. |
| NOT TESTED | The family has no attempt in the window. |
| NOT FOUND | The first attempt has no reply. |

A new section, **7 totals**, counts each result.

All R2 rules are kept unchanged. The ranked-list rule now returns VALIDATION SKIPPED instead of PASS when `checked=false`.

**Legacy wrappers.** `lisa-planning-acceptance.sql` and `orion-o1-acceptance.sql` run the consolidated report through `\ir` (unchanged since R2). I re-verified that they give identical output for `since="$SINCE"`, `since="'…'"` and `since="2026-12-18 14:15:13+00"`.

### 2.4 Presentation
- **Ties.**
  - The deterministic ranked list (fallback) and ORION's contract no longer write "3=." markers, which Markdown does not render as a list.
  - Rows keep positions 1..n, and a tie is written in words: "(tied with Borealis Plastics)".
  - The list checker attributes each row to the company named **first** on it, so naming a tied partner is not read as a duplicate.
- **Blocked missions.** "Every other step continues" is said only when another step can continue:
  - a one-step mission says "Nothing else is planned in this mission";
  - a mission whose other steps all wait on the blocked one says "No other step can run until it is resolved";
  - "without repeating discovery" is said only when the mission has a discovery step.
- **Spend on the card.** A step shows "estimated not priced" or "estimated $0.25", and "nothing spent yet" or "spent $0". The footer sums actual spend only over steps that recorded one.

### 2.5 Follow-up work (recorded, not done here)
- **ORION evidence freshness and relevance.** The digest ranks by stored fit and recency. It does not judge whether evidence is still current, or relevant to the question asked.
- **Full commercial qualification.** The ranking uses ATLAS's stored fit only. Commercial assessment belongs to M2.

## 3. Changed files
**Edge functions:**
- `pilot-chat/index.ts`
- `_shared/chatBrain.ts`
- `_shared/monitoringPlan.ts`
- `_shared/orionRankedList.ts`
- `_shared/workforce/normalizeParts.ts`
- `_shared/workforce/route.ts`
- `_shared/workforce/mission.ts`
- `_shared/workforce/routingTrace.ts`
- `_shared/workforce/missionCompleteness.ts` (new)

**Frontend:**
- `src/components/chat/workspace/plan/WorkforceMissionCard.tsx`
- `src/components/chat/workspace/plan/missionEstimate.ts`

**Diagnostics:**
- `scripts/test-project/brain-test/routing-acceptance.sql`
- header notes in `lisa-planning-acceptance.sql` and `orion-o1-acceptance.sql`

**Tests:**
- `tests/edge-functions/_shared/workforce/missionObjectives.test.ts` (new, 23 tests):
  - L6 under three readings, three times each;
  - role words kept in the trace;
  - three paraphrases with counts 5, 2 and 10;
  - negative controls: explicit decision-makers kept, `find_people` on a company part, mixed asks, no inventory;
  - validator cases: the hosted L6 mission, broken dependencies, an orphan identity step;
  - the one-step blocked wording and the spend wording;
  - L1 scope: hosted reading, filter reading, paraphrase;
  - Brain fill, a non-Brain industry, an excluded Brain industry, two named industries.
- Updated expectations, both intentional wording changes:
  - `orionRankedList.test.ts`: tie format;
  - `workforceMission.test.ts`: "3 recommendations" instead of "3 next steps".

**Docs:** this report and `DISCOVERY_READINESS_AUDIT_R3.md`.

## 4. Test results (offline)
| Lane | Result |
|---|---|
| Edge-function suite (`deno test tests/edge-functions/`) | 10,952 passed, 0 failed (includes the 23 new mission-objective tests) |
| UI suite (Deno) | 930 passed, 0 failed |
| UI suite (node `*.test.cjs`) | 13 passed, 0 failed |
| Infra suite | 341 passed, 0 failed |
| DB contract lane (Postgres 17 + PostgREST 12.2.3) | 542 passed, 0 failed (all migrations incl. held, applied fresh) |
| `deno check` pilot-chat, lisa-monitor | clean |
| ESLint, changed files | 27 `no-explicit-any` (all pilot-chat) + 1 react-refresh warning: identical to the `db2eba1d` baseline, nothing new |
| `tsc` (frontend app) | 23 errors, all pre-existing in `src/lib/scrapers/**`; identical count at `db2eba1d`; none in changed files |

### Acceptance SQL on local fixtures (scratch Postgres 17, seeds regenerated from the final code)
Two seeds were generated from real code output.

**`r3` seed: this branch's behaviour.** It covers:
- L1 as hosted read it (no industry filter, Brain with 4 industries);
- L2, L5;
- L6 as hosted read it (qualify part on entity person);
- M6, DM, S1, S2 ×5, S12, V and SB;
- an unclassified turn;
- L3 with no reply.

Result: 121 PASS, 0 FAIL, L3 NOT FOUND, L4 NOT TESTED.

**`hosted` seed: a replay of the two R2 defects.** L6 is built without the R3 normalisation, the L1/L2/L6 targets are broadened to the 4 Brain industries, and S2's first ranked list is unchecked. The new rules catch them:
- **11 FAIL**:
  - L1, L2, L6: positive scope and rendered target;
  - L6: steps, company verification, unrequested decision-makers, dependencies;
  - SB.
- **7 NO DATA** (pre-R3 records without basis or check);
- **1 VALIDATION SKIPPED** (S2);
- **102 PASS.**

R2's report on the same data would have shown none of these failures.

## 5. Deployment and rollback
- **pilot-chat**: changed, and the only function to deploy. By import graph (`deno info` over every function), no other function imports a file this round changed.
- **lisa-monitor**: no change, stays v24. **lead-pipeline**: no change; it must not be deployed. **run-lead-action**: not deployed and stays so.
- **Frontend**: the card's spend wording needs a frontend deploy. Without it the old card shows the old text, and the mission data is the same.
- **No migration, secret or flag.**

Deployment, after separate approval, from the Mac:
```bash
scripts/test-env/brain-test deploy-fn --ref <R3 commit> --confirm jekgwafobrzamoupehnn pilot-chat
```

Rollback to the R2 revision:
```bash
scripts/test-env/brain-test deploy-fn --ref db2eba1d564880dddf0548959bb972d341a83a7e --confirm jekgwafobrzamoupehnn pilot-chat
```

Acceptance after deployment: send L1, L6, SB, plus any of the R2 families, in new chats. Then run `routing-acceptance.sql` with the deployment time as `SINCE`.

## 6. Limitations
- **People shape on a company ask.** The work-follows-ask rewrite needs an ask inventory and a part whose asks all agree. If the model also mislabels the **ask** itself, e.g. `find_people` for "the best to approach", people work is still planned. The mission check then reports nothing unsupported, because the ask asked for it.
- **Industries named in the text.** Only Company Brain industries can be recognised there. An industry outside the Brain needs an industry filter from the reading; the prompt now asks for one. Stem matching is lexical: "fab shops" does not name "Manufacturing".
- **Exclusion phrasing.** The text reader does not treat "leaving out …" as an exclusion clause; it handles "leave out …". In hosted turns the reading's structured exclusions carry such clauses. I did not widen the reader, because it feeds LISA's planning.
- **The mission validator reports; it does not repair.** The objective mapping fix is the correction. A failing check is visible in the trace, the log and acceptance.
- **The `hosted` replay seed** keeps R3's count carry, so the count rule is not exercised as a failure there. The unit tests cover the validator's count rule.
- **Earlier records.** Pre-R3 records have no `industry_basis` or `check`. On earlier turns those rules show NO DATA, never PASS.
