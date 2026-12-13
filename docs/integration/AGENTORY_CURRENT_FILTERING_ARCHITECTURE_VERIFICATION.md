# Agentory — Current Filtering Architecture Verification

**Date:** 2026-12-12 · **Type:** read-only verification and coordination.

**Verifies:** `AGENTORY_FILTERING_ARCHITECTURE_FULL_AUDIT.md`, which is preserved unchanged. Corrections are listed in §6 and §7 below, not edited into the original.

**What was and wasn't done:**
- Nothing was implemented, merged, deployed, migrated or changed.
- No secret values were read; only flag digests were compared.
- No paid provider or model calls were made.
- Hosted reads used:
  - Supabase Management API GETs on Brain TEST;
  - `supabase functions list` and `supabase secrets list` (digests only) on ATLAS TEST and production;
  - your signed-in localhost session under RLS.

**Labels:**

| Label | Meaning |
|---|---|
| **[GIT]** | Fetched remote refs, 2026-12-12 |
| **[CODE]** | Source at the cited revision and line |
| **[HOSTED]** | Observed on the named project |
| **[SESSION]** | Reported by another development session (not independently proven unless also [GIT] or [CODE]) |
| **[UNVERIFIED]** | Not observable from here |

---

## 1. Executive summary

1. **The original audit is accurate for the code it audited and for Brain TEST, with three corrections and two additions:**
   - **Correction (big): production runs a different architecture.** It has no `lead-pipeline`, `lisa-monitor` or `provider-connections`. It runs the legacy chain (`orchestrate` v117, `enqueue-lead-mission` v10, `run-lead-action` v43, `resume-stalled-leads` v51, `run-monitoring-scan` v111, `run-radar-scan` v51) and has no Mission Contract v4 flag.
   - **Correction: Brain TEST `pilot-chat` v31 runs ORION O1 commit `a0307abc`,** not 550d2e32.
   - **Correction: GPT ranking in ORION chat.** With O1's executive context on (Northwind only), GPT ranks existing leads inside ORION chat answers using the Brain's fit examples. The brief's ranking is still deterministic.
   - **Addition: two mechanisms the audit omitted.** ATLAS's chat-answer qualification (`specialistTurns.ts` `assessQualification`) and its exclusion screen (`atlasExclusionScreen.ts`, which also excludes accounts a person rejected).
   - **Addition: legacy reachability.** The legacy compound-sourcing path (`compoundSourcingPipeline.ts:538` `evaluateCompanyBrainEvidence`) is reachable in production through a 15-minute cron. The original audit's specific example, `filterByIcp`, has **no callers** anywhere.

2. **No branch or session has addressed any core finding yet.**
   - No pushed branch changes how size, geography, Brain necessity, rejection visibility or opportunity scoring work.
   - ORION confirms O1 changes no filtering logic [SESSION + CODE].
   - The combined LISA×ORION branch changes only the mixed-use facility rule plus request-understanding constraints, which reach LISA monitoring only.
   - The Company Brain owner is a cloud session I can't reach; a forwardable message is in §5.

3. **O1 already adds a size gate, written into the model's instructions, and it is deployed.** `orionExecutiveContext.ts:193` (a0307abc; `:250` at 8433549a) tells ORION: *"A signal about a company outside the Brain's target size or matching a disqualifier is NOT a priority, however large the event."* So the one place GPT ranks commercially is told to apply the same hard size rule.

   ORION's planned O2 would also filter suggested signals by size in code [SESSION, not started].

4. **Recommended baseline:** `claude/integration-lisa-orion-o1` @ **e5853e8e**, with ATLAS deltas from `claude/atlas-workspace-apify-discovery` @ 058f7cfa folded in conceptually. Production's legacy chain is out of the new design and should be kept only as a known contradiction. Reasoning is in §9.

---

## 2. GitHub branch and PR inventory [GIT]

`git fetch --all --prune` on 2026-12-12. The default branch is `launch/hardening`. `main` @ 15831aeb is from 2026-05-22 and irrelevant.

| Branch | Remote SHA | Last relevant change | vs `claude/brain-v2-integration` (550d2e32) | Newer filtering / qualification logic? | State |
|---|---|---|---|---|---|
| `claude/brain-v2-integration` | **550d2e32** | 2026-12-11 (#293 merge; last filtering change #288 2026-12-08) | — | — | Integration; Brain TEST lead-pipeline, lisa-monitor, daily-brief and workforce-dashboard bundles match it |
| `launch/hardening` (default) | d46474e4 | 2026-11-24 (#280 Flexible Discovery) | **ancestor**, 0 ahead / 228 behind | **Older**: has Contract v4, `brainContext` size policy (`:61`) and Flexible Discovery. **Lacks** `lisa/assessment.ts`, `signalHandoff.ts`, `verifyExisting.ts`, `lisaHeldEvidence.ts`, `exclusionPhrase.ts` | Not what production runs either (§3) |
| `claude/integration-lisa-orion-o1` | **e5853e8e** | 2026-12-12 | 9 ahead / 0 behind | Mixed-use facility rule (`lisa/assessment.ts`); RequestV1 `execution` + per-part `constraints`; `monitoringInstructions.ts` (+320); `only_agent` routing. **No** change to size, geography, Brain necessity, eligibility, handoff, ORION ranking | Unmerged, undeployed. Authored by cloud session `session_01PWerRSuB6HLLnkRLE3AdxX` |
| `claude/lisa-instruction-precedence` | 2c17ab3b | 2026-12-12 | 3 ahead / 0 behind | Subset of the above (instruction contract) | Unmerged; contained in e5853e8e |
| `claude/orion-o1-context` (PR #294) | 8433549a | 2026-12-12 | 2 ahead / 0 behind | No filtering change; adds ORION executive context | Unmerged; contained in e5853e8e. **a0307abc (its parent) is deployed** to Brain TEST pilot-chat |
| `claude/atlas-workspace-apify-discovery` | 058f7cfa | 2026-12-10 | 2 ahead / **11 behind** | Workspace-scoped Apify, bounded website batches (`apifyInvoker`, `businessModelCheck`, `service`, `strategy`, `verifyExisting`). No size, eligibility or necessity change (diff grep) | Unmerged, undeployed (Brain TEST has no Apify secrets) |
| `claude/atlas-lisa-acceptance` (PR #295) | dfc8e463 | 2026-12-12 | 1 ahead / 0 behind | Tests and fixture only | Open |
| `claude/agentory-audit-roadmap-64uq8n` | 2fd715b0 | 2026-12-11 | 2 ahead / 256 behind | Read-only V2.2 evidence test + docs | Unmerged |
| `fix/lisa-extract-lint-escapes` | 9a2944e2 | 2026-12-08 | 1 ahead / 42 behind | Lint only (equivalent landed via #287) | Superseded |
| `claude/company-brain-v2-b24` and other Company Brain branches | 3f409105… | 2026-11-28 | 0 ahead | — | Merged |
| `fix/lead-v2-readiness-replays`, `fix/atlas-first-real-batch`, `integration/atlas-exclusion-final`, `claude/atlas-brain-reference-span`, `claude/atlas-exclusion-refs-canonical`, `fix/lisa-real-yield`, `claude/lisa-real-intelligence`, `integration/unified-agentory-v6`, `feat/unified-design-system-*` | various | ≤ 2026-12-10 | 0 ahead | — | Merged |

**PRs.**
- Open into integration: **#294** (O1) and **#295** (acceptance tests).
- Merged into integration after the original audit's baseline: none. #288 (2026-12-08, "declared LinkedIn industry source-backed in the verify flow only") is already inside 550d2e32.
- Open into `launch/hardening`: #282 (ATLAS V5 G2/G3, superseded by its merged copy on integration), #281, #265, #238, #237, #170, and older stacked October security PRs. None is newer filtering logic than integration.

---

## 3. The running application

### 3a. Your frontend [HOSTED, local processes]

| Port | Checkout | Commit | Working tree | Supabase |
|---|---|---|---|---|
| **8095** (this app's preview tab) | `~/Projects/agentory-dashboard` | cfe33f8e (`feat/unified-design-system-g`), **tree-identical to 550d2e32** | clean | `jekgwafobrzamoupehnn` (Brain TEST) |
| 8096 | another session's scratchpad `ui550` | 550d2e32 | clean | Brain TEST |
| 8080, 8081 | `~/agentory-brain-test` | 550d2e32 | clean | Brain TEST |

All four frontends serve the same code against Brain TEST. None points at ATLAS TEST or production.

### 3b. Brain TEST `jekgwafobrzamoupehnn` [HOSTED]

`brain-test deploy-status` compares deployed bundles byte-for-byte:

| Function | Version | Deployed from | vs 550d2e32 |
|---|---|---|---|
| lead-pipeline | v19 (2026-12-11) | 550d2e32 | CURRENT |
| lisa-monitor | v22 | 550d2e32 | CURRENT |
| daily-brief | v21 | 550d2e32 | CURRENT |
| workforce-dashboard | v4 | 550d2e32 | CURRENT |
| **pilot-chat** | **v31 (2026-12-12 15:27)** | **a0307abc** (ORION O1 first commit; bundle = a0307abc exactly; ≠ 8433549a, ≠ e5853e8e) | differs |
| company-brain-memory | v19 | 49df27c1 | CURRENT |
| generate-company-brain-draft | v17 | 76da2f30 | CURRENT |
| provider-connections | v12 | 5ffda067 | CURRENT |
| setup-company-brain | v17 | 76da2f30 | differs (older) |
| run-monitoring-scan | v21 | cc292449 | differs (older) |
| run-radar-scan | v21 | cc292449 | differs (older) |

**Not deployed on Brain TEST:** enqueue-lead-mission, run-lead-action, resume-stalled-leads, provider-discovery, run-monitoring-tick, orchestrate, agent-collaboration.

**Flags (digest-matched):**
- `AGENTORY_DELEGATION_ENABLED=false`, `AGENTORY_MISSION_CONTRACT_V4=enabled`.
- `AGENTORY_ORION_EVIDENCE_CONTEXT=true`, **`AGENTORY_ORION_EXECUTIVE_CONTEXT=true`**, plus a workspace scope.
- `LEAD_PIPELINE_ENABLED=true`, `LEAD_PIPELINE_VERIFY_ENABLED=enabled`.
- `PROVIDER_DISCOVERY_ENABLED=true`, `PROVIDER_LEADOCEAN_ENABLED=true`.
- `LISA_V2_ENABLED=true`, `LISA_SOURCE_READING_ENABLED=true`, `LISA_FIXTURE_MODE=true`.
- LISA run caps, workspace allowlists, `MODEL_SPEND_*`.
- No Apify secrets.

**Migrations:** the Management API migrations list returned 0 rows. Migrations are evidently not CLI-tracked here, so the applied schema is **[UNVERIFIED]**. A command for this is in §10.

**Stored execution records (Northwind, RLS, re-read today):**
- 17 `signal_events`, all `lisa-v2.1`, none with a `prospect_status`, newest 2026-12-09 13:57.
- 10 `lead_candidates`, all `new`, no atlas verdict, newest 2026-12-04.
- 1 plan: "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees", completed.

**Net:** no LISA V2.2 assessment, no LISA → ATLAS handoff and no native verification has run on hosted data yet.

### 3c. ATLAS TEST `tlvnfrxzjhsjgdofwehb` [HOSTED]

- **Functions:** lead-pipeline v50 (2026-11-24), pilot-chat v16 (2026-11-25), provider-connections v31, daily-brief v8. No lisa-monitor.
- **Flags:** delegation false; Contract v4 enabled; `AGENTORY_MISSION_CONTRACT` also set; ORION evidence context true; `LEAD_PIPELINE_ENABLED`; `PROVIDER_DISCOVERY_ENABLED`. No `LEAD_PIPELINE_VERIFY_ENABLED`.
- **Revision:** the lead-pipeline date matches the `launch/hardening` era (Flexible Discovery, #280). Its bundle was not compared, so the exact revision is **[UNVERIFIED]**.
- **Net:** ATLAS TEST has the Brain size policy and the shared engine. It has no LISA V2.2, no handoff and no native verification.

### 3d. Production `ohsdatpvfdjdemstoiuj` [HOSTED]

- **Functions:**
  - pilot-chat v211 (2026-11-20), daily-brief v49, setup-company-brain v51, company-brain-memory v1;
  - **orchestrate v117, enqueue-lead-mission v10, run-lead-action v43, resume-stalled-leads v51, run-monitoring-scan v111 (2026-10-11), run-monitoring-tick v31, run-radar-scan v51**, run-agent v275, continue-workflow v54, unlock-founders v66, and others.
  - **No lead-pipeline, lisa-monitor or provider-connections.**
- **Flags:** delegation false; ORION evidence context true; `LEAD_V2_WORKER_WORKSPACES` set. **No `AGENTORY_MISSION_CONTRACT_V4`.**
- **Cron (from migrations; whether they're applied in production is [UNVERIFIED]):**
  - `supabase/migrations/20260825140000_monitoring_cron.sql:35` schedules `monitoring-tick` every 15 minutes → production `run-monitoring-tick` → `run-monitoring-scan` (`run-monitoring-tick/index.ts:163`).
  - `20260826170000_resume_stalled_leads_cron.sql:37,77` schedules `resume-stalled-leads`.
- **Bundle revisions:** none are comparable from here **[UNVERIFIED]**. Dates place them at 2026-10-11 to 2026-11-20 code.

### 3e. Which code paths the running app (8095 → Brain TEST) actually invokes [CODE + HOSTED]

| Concern | Entry | Module(s) actually executed |
|---|---|---|
| Company Brain context | pilot-chat, lead-pipeline, lisa-monitor | `companyBrainContextLoader`, `missionContract/brain.ts`, `leadPipeline/brainContext.ts`, `companyBrainAgentViews` |
| Chat Brain understanding | pilot-chat (a0307abc) | `chatBrain.ts` RequestV1 (550d2e32 contract, without e5853e8e's `constraints`), `missionContract/interpret.ts`, `workforce/route.ts` |
| LISA monitoring and extraction | lisa-monitor (550d2e32) via `src` `lisa-monitor` invoke | `lisa/pipeline.ts`, `extract.ts`, `eventFacts.ts`, `relevance.ts`, `assessment.ts`, `weekly.ts` |
| ATLAS discovery | lead-pipeline `strategy_plan/run` (UI flag `VITE_STRATEGY_DISCOVERY` off by default); chat lead route returns a plan card only (delegation off) | `discoveryProviders/requirements.ts`, `sharedQualification.ts`, `candidateEligibility.ts`, `leadPipeline/pipeline.ts`, `flexibleDiscovery.ts` |
| ATLAS verification | lead-pipeline `verify_plan/run` (`src/lib/leadVerification.ts:141,149`) | `verifyExisting.ts`, `lisaHeldEvidence.ts`, `businessModelCheck.ts` |
| LISA → ATLAS handoff | lead-pipeline (`buildSignalAtlasHandoff(row, ws, null)`); pilot-chat specialist turn | `signalHandoff.ts`; **`specialistTurns.ts` `assessQualification` + `atlasExclusionScreen.ts`** |
| ORION | daily-brief (550d2e32); pilot-chat converse (a0307abc) | `executiveBriefContext.ts`, `executiveBrief.ts`; `orionIntelligence.ts`, `orionEvidenceContext.ts`, **`orionExecutiveContext.ts`** |
| Lead ranking | lead-pipeline; daily-brief; ORION chat (model) | `pipeline.ts` match tier; `executiveBriefContext.ts` score; O1 converse ranking |

Today's network trace could not be read: the tab's request buffer was empty, and reloading the dashboard could trigger a daily-brief model call, so I didn't.

---

## 4. Deployed vs implemented matrix (single source of truth)

| Component | Latest GitHub | Integration (550d2e32) | Brain TEST deployed | ATLAS TEST | Production | Active flags | Filtering behaviour | GPT's role | Session | Outstanding |
|---|---|---|---|---|---|---|---|---|---|---|
| Company Brain → contract | 550d2e32 (unchanged on all branches) | `brain.ts:159–167`, `brainContext.ts:86` | ✔ (pilot-chat a0307abc, lead-pipeline 550d2e32) | ✔ (Nov) | ✘ (no v4 flag; legacy Brain merge) | CONTRACT_V4 | Brain size → **hard**; geo/industry/model/stage → preferred | none | Company Brain (cloud) | Required vs preferred: **not started** anywhere visible |
| Chat Brain understanding | e5853e8e: RequestV1 `execution` + `constraints` | RequestV1 without constraints | a0307abc (= 550d2e32 contract) | older | older | — | Exclusions and "X only" in chat feed LISA monitoring only (e5853e8e) | Interprets, never decides fit | Company Brain (cloud) | Not consumed by the ATLAS contract |
| Provider discovery | 550d2e32 (+058f7cfa Apify scoping) | `requirements.ts:161–200` | ✔ | ✔ | ✘ (legacy discovery) | PROVIDER_* | Hard criteria become provider filters | Strategy enum pick | ATLAS | — |
| Shared eligibility | 550d2e32 | `candidateEligibility.ts:322,808` | ✔ | ✔ | partial (older copy via legacy) | — | Band wholly outside → fail | Verdicts only lower | ATLAS | — |
| Flexible discovery | 550d2e32 | `flexibleDiscovery.ts` | ✔ | ✔ | ✘ | per plan | Industry and excluded types relaxable; **size not** | Plan-time industry list | ATLAS | — |
| LISA assessment | e5853e8e (mixed-use) | `lisa/assessment.ts:127,141,168` | ✔ 550d2e32 (no hosted V2.2 rows yet) | ✘ | ✘ | LISA_V2, SOURCE_READING, FIXTURE | Size/geo outside → `not_a_prospect` | Extraction only | LISA (cloud) | Mixed-use rule unmerged |
| LISA weekly | 550d2e32 | `lisa/weekly.ts:29–30` | ✔ | ✘ | ✘ | — | Drops `not_a_prospect` | none | LISA | — |
| Handoff | 550d2e32 | `signalHandoff.ts:113,225` | ✔ | ✘ | ✘ | — | Refuses icp_mismatch, excluded, unverified | none | ATLAS/LISA | Scope null at call site |
| ATLAS chat qualification (**new in this report**) | 550d2e32 | `specialistTurns.ts` `assessQualification`, `atlasExclusionScreen.ts` (1ed06792, 2026-12-01) | ✔ pilot-chat | ? | ✘ | — | Disqualified only on exclusion or rejected account; size always "unknown"; answers only | none | ATLAS | — |
| Native verification | 058f7cfa (Apify scoping) | `verifyExisting.ts` | ✔ | ✘ (no flag) | ✘ | VERIFY_ENABLED | Disproven size → buy nothing, rejected | Grounded business model | ATLAS | Apify branch unmerged |
| ORION brief | 550d2e32 | `executiveBriefContext.ts:74,347–445`, `executiveBrief.ts:13` | ✔ daily-brief | older | older (v49) | EVIDENCE_CONTEXT | Hides closed/rejected leads; deterministic score | Wording only | ORION | O2 planned (signal size filter) |
| ORION chat (O1) | 8433549a (PR #294) / e5853e8e | — | **✔ a0307abc** | ✘ | ✘ | EXECUTIVE_CONTEXT (Northwind) | Digest of all leads when ≤12 | **GPT ranks existing leads in its answer** using Brain fit examples; **instructed that off-target-size or disqualified companies are "NOT a priority, however large the event"** (`orionExecutiveContext.ts:193`); nothing persisted | ORION | Deploy 8433549a or combined; still model-ranked only within surviving leads |
| Legacy compound sourcing | 550d2e32 | `compoundSourcingPipeline.ts:538`, `leadQualityGate.ts:136` | in bundles; not reached (delegation off, no tick/enqueue) | ? | **reachable**: enqueue-lead-mission, resume-stalled-leads, run-monitoring-scan (cron) | delegation off; cron [UNVERIFIED] | Brain evidence evaluation, disqualifier match | Semantic fit classifier (legacy) | none | Retire or keep explicitly |
| `filterByIcp` / giants list | 550d2e32 | `companyIcpFilter.ts:282` | **no callers** | — | — (production copy [UNVERIFIED]) | — | — | — | none | Dead code in current tree |
| `leadDecision.ts`, `collab/*`, `agent-collaboration` | 550d2e32 | present | unreachable / not deployed | — | not deployed | — | — | — | none | Dead code |
| Radar scorer | 550d2e32 | `icpSignalScorer.ts:212–238` | run-radar-scan v21 (cc292449); frontend invoke `src/hooks/useSignalFeed.ts:123` | ✘ | v51 | — | Score thresholds | none | — | — |

---

## 5. Company Brain and ORION session findings

**ORION** ([Local host software launch](#local_1390441f-ac77-4b86-bc1b-a29f1259e081), PR #294). It was asked today and replied [SESSION]. Its claims about code are cross-checked against [GIT]/[CODE]:

| Topic | ORION's answer | Verified? |
|---|---|---|
| Branch | `claude/orion-o1-context` @ 8433549a, local = pushed, nothing uncommitted | ✔ [GIT] |
| Who made the combined and instruction branches | Not ORION, "probably the Company Brain/LISA one" | ✔: commit trailer names cloud session `session_01PWerRSuB6HLLnkRLE3AdxX` |
| Size hard / CLOSED_LEAD / LISA not_a_prospect | Unchanged by O1 | ✔ [CODE]: O1 diff touches only `orion*` files and 6 lines of pilot-chat |
| GPT commercial evaluation | O1 gives ORION every lead (≤12), goal progress, credits and Brain fit examples. **The model ranks in its reply**, with no scoring code and nothing saved | ✔ `orionExecutiveContext.ts` header (a0307abc:1–22) |
| Size in O1's prompt | A fixed instruction says companies outside the Brain's target size are not a priority | ✔ [CODE] a0307abc:193 / 8433549a:250, **deployed** on Brain TEST pilot-chat |
| Exclusions in O1 | Read for display only: `brainExamplesFact` shows negative_examples and disqualifiers as context; doesn't filter | ✔ [CODE] |
| Worktree | `~/Projects/agentory-o1`; only an untracked handoff doc in agentory-v4-test | [SESSION] |
| Planned | **O2: size-filtering of suggested signals + matching to leads**, not started; concerns signals, not the lead-pipeline size requirement | [SESSION] only |
| RequestV1 / Brain ICP schema | O1 changes neither | ✔ [GIT] |
| Required vs preferred, flexible qualification, strategic exceptions, rejected visibility | Not implemented or planned by ORION | [SESSION] |

**Company Brain / LISA owner.** Not reachable. It's a **cloud** session (`https://claude.ai/code/session_01PWerRSuB6HLLnkRLE3AdxX`, per the e5853e8e trailer), and no local session matches. From its pushed work [GIT]:
- RequestV1 now carries per-part `constraints.exclusions`, `requirements_exclusive`, `evidence`, `limits`, `conditions` and a top-level `execution`. These are consumed only by `monitoringInstructions.ts`, `monitoringPlan.ts` and routing (`git grep` on e5853e8e). They **do not** reach the ATLAS contract, `brainContext`, eligibility or LISA's ICP assessment.
- No change to Brain ICP schema necessity, `employee_policy`, prospect assessment for size or geography, or rejected visibility.

Any unpushed work is unknown.

**Message to forward to the Company Brain session** (copy as-is):

> Read-only alignment request from the ATLAS filtering-audit session. Please reply with:
> 1. Your current branch, HEAD SHA, and any unpushed or uncommitted work beyond `claude/integration-lisa-orion-o1` @ e5853e8e.
> 2. Whether you've implemented or planned any of:
>    - (a) required vs preferred Company Brain ICP criteria, especially size. Today `leadPipeline/brainContext.ts:86` sets `employee_policy:true` for any stored range, so `missionContract/brain.ts:159–167` makes it a hard requirement;
>    - (b) flexible qualification;
>    - (c) exclusions beyond RequestV1 `constraints` (do they reach the ATLAS contract?);
>    - (d) GPT commercial evaluation;
>    - (e) opportunity scoring;
>    - (f) strategic exceptions;
>    - (g) evidence-based prioritisation;
>    - (h) keeping rejected or pending companies visible;
>    - (i) LISA `not_a_prospect` on size or geography (`lisa/assessment.ts:127,141`).
>
>    For each, say implemented (with SHA), planned, or not planned.
> 3. Your intended merge order for e5853e8e into `claude/brain-v2-integration`, and the Brain TEST deployment plan. Brain TEST pilot-chat currently runs a0307abc.
>
> Reference: `docs/integration/AGENTORY_CURRENT_FILTERING_ARCHITECTURE_VERIFICATION.md` in agentory-v4-test. Please don't change filtering until the owner approves a design.

---

## 6. Original audit conclusions — verification status

| # | Finding (original audit) | Status | Evidence |
|---|---|---|---|
| 1 | Brain's preferred employee range compiles to a mandatory requirement | **Confirmed current** (integration, all branches, Brain TEST, ATLAS TEST). **Not applicable to production** (no v4 flag; legacy merge has its own size policy, `employee_policy` → `company_brain_policy`, seen in older transcripts) | `brainContext.ts:86` unchanged on 550d2e32, e5853e8e, 058f7cfa; `brain.ts:159–167`; `compile.ts:40`; also `launch/hardening` `brainContext.ts:61` |
| 2 | Provider discovery excludes out-of-range companies before GPT | **Confirmed current** (Brain TEST, ATLAS TEST). Production: legacy discovery [UNVERIFIED] | `requirements.ts:168–200`; simulation B/C/D/J |
| 3 | LISA marks out-of-range companies `not_a_prospect` | **Confirmed in code, not yet observed hosted.** No hosted V2.2 rows; production and ATLAS TEST have no LISA at all | `lisa/assessment.ts:127,168` (unchanged on e5853e8e apart from mixed-use); Brain TEST signals all `lisa-v2.1` |
| 4 | Handoff refused on preferred-ICP mismatch | **Confirmed current (code + Brain TEST bundle).** Only on Brain TEST (handoff absent elsewhere). Never exercised on hosted data (no verified signals) | `signalHandoff.ts:225` |
| 5 | ATLAS auto-rejects outside the preferred range | **Confirmed current** (verify + discovery). Note ATLAS's chat-answer qualification does **not**: it leaves size "unknown" | `candidateEligibility.ts:322–336`; `specialistTurns.ts` `assessQualification` |
| 6 | Rejected companies discarded or hidden | **Confirmed current** | `leadPipeline/service.ts:641` (qualified + review only); `executiveBriefContext.ts:74` |
| 7 | ORION uses deterministic commercial ranking | **Partially current.** Brief: deterministic (`executiveBrief.ts:13`). **Chat (O1 a0307abc, deployed, flag on for Northwind): GPT ranks existing leads in its answer.** Rejected leads are still hidden first, so the model ranks only survivors | `orionExecutiveContext.ts` (a0307abc:1–22); flags §3b |
| 8 | GPT cannot recommend strategic exceptions | **Confirmed current, and reinforced.** O1's model sees only surviving leads and Brain examples, and its prompt **forbids** prioritising off-target-size companies "however large the event". No output field for exceptions; nothing persisted | O1 diff; `orionExecutiveContext.ts:193`; `executiveBrief.ts` |
| 9 | GPT cannot evaluate attractive companies outside the preferred ICP | **Confirmed current.** Out-of-range companies are filtered or hidden before any model context, and where one does reach ORION as a signal, the prompt tells it to deprioritise it | §1 of audit; O1 digest built after `CLOSED_LEAD`; `orionExecutiveContext.ts:193` |
| 10 | Geography, industry, business model inconsistent across agents | **Confirmed current, with an addition.** LISA geo hard vs ATLAS preference; ATLAS chat qualification treats geo as met/unknown only; exclusions now have **four** evaluators (contract, handoff `exclusionMatch`, `atlasExclusionScreen`, ORION −30) with different inputs | `lisa/assessment.ts:141`; `brain.ts:182`; `atlasExclusionScreen.ts`; `signalHandoff.ts:113`; `executiveBriefContext.ts:373,445` |
| 11 | Legacy filters reachable | **Partially incorrect in the original.** `filterByIcp` and the giants list have **no callers** (dead). The live legacy gate is `compoundSourcingPipeline.ts:538` `evaluateCompanyBrainEvidence` (+ `leadQualityGate.ts:136`). It is **not reachable on Brain TEST** (delegation off; enqueue, resume and tick not deployed), but **reachable in production** via `enqueue-lead-mission`, `resume-stalled-leads` and the cron-driven `run-monitoring-scan` (cron and bundle revision [UNVERIFIED]) | `git grep filterByIcp` (0 callers); production function list; cron migrations |
| 12 | PR #295 reflects intended architecture | **Partially current.** It reflects the *implemented* architecture on 550d2e32 and e5853e8e (it merges cleanly; no filtering file changed). S2/S8 encode the size-as-hard decision, which is the open product question | PR #295 diff (tests only); unchanged modules |

**Additions to the original audit:**
- `specialistTurns.ts` + `atlasExclusionScreen.ts` (1ed06792, 2026-12-01, pilot-chat): five-outcome exclusion screening, including **rejected accounts**.
- O1 model ranking in chat.
- Production architecture (§3d).

---

## 7. Superseded or dead implementations

| Implementation | Status | Evidence |
|---|---|---|
| `companyIcpFilter.ts` `filterByIcp`, giants list | **In Git, unreachable** (no callers). Helper exports still used by `compoundSourcingPipeline` | `git grep` |
| `leadDecision.ts` | In Git, unreachable | no import graph |
| `collab/*` (Phase 5, 10451883) | In Git; only `agent-collaboration`, which is deployed on no project | function lists |
| Legacy compound sourcing (`compoundSourcingPipeline`, `companyBrainSemanticFit`, `companyFirstStages`) | Unreachable on Brain TEST; **active candidate in production** | §3d |
| `launch/hardening` lead stack | Superseded by integration; deployed nowhere as a whole (ATLAS TEST is close to it) | §2, §3c |
| `fix/lisa-extract-lint-escapes` | Superseded (#287) | §2 |
| LISA V2.1 relevance-only rows | Historical data on Brain TEST; superseded by V2.2 code, but **the only hosted data** | §3b |
| Original audit claim "legacy filter in pilot-chat/run-monitoring-scan bundles" | Correct about bundles; the specific function named was dead. Corrected in §6 row 11 | — |

---

## 8. Remaining contradictions

1. **The three environments run three architectures.**
   - Production: legacy chain, no Contract v4, no LISA.
   - ATLAS TEST: Contract v4 lead-pipeline, no LISA.
   - Brain TEST: integration plus O1 a0307abc.

   Any finding has to name its environment.
2. **Brain TEST pilot-chat is a0307abc,** neither the accepted O1 (8433549a) nor the combined branch. Its other functions are 550d2e32, and run-monitoring-scan, run-radar-scan and setup-company-brain are older still.
3. **Size is hard in the contract, verify, provider and LISA, but "unknown" in ATLAS's chat qualification.**
4. **Geography is hard in LISA, preferred in ATLAS, unknown-or-met in ATLAS chat, and not applied in ORION.**
5. **Exclusions have four evaluators with different inputs.** Only `atlasExclusionScreen` handles rejected accounts; the handoff runs with no scope.
6. **The O1 model ranks leads after ORION has hidden rejected ones.** That looks like commercial judgment but runs over a pre-filtered set.
7. **Size now has a gate written into a prompt as well as in code.** O1 instructs the model that off-target-size companies are not a priority (`orionExecutiveContext.ts:193`, deployed). Planned O2 would add a code gate for signals [SESSION]. A redesign that makes size a preference must change this prompt line too, or ORION will keep enforcing it.
8. **RequestV1 can now carry "exclude" and "X only" (e5853e8e), but only LISA monitoring consumes them.** ATLAS keeps its own interpreter (`missionContract/interpret.ts`). Two understandings of the same sentence.
9. **No hosted evidence yet for LISA V2.2 or the handoff;** all V2.2 conclusions rest on code and simulation.

---

## 9. Recommended authoritative baseline

**Baseline for the filtering redesign: `claude/integration-lisa-orion-o1` @ e5853e8e**, read together with the ATLAS deltas in `claude/atlas-workspace-apify-discovery` @ 058f7cfa.

**Why this and not the alternatives:**

| Candidate | Verdict | Reason |
|---|---|---|
| e5853e8e | **Chosen** | Contains all of 550d2e32 (0 behind), the accepted O1 (8433549a unchanged inside it), LISA's instruction contract (the newest RequestV1 with constraints and execution), and the mixed-use rule. It is the declared integration direction (Company Brain session → combined Brain TEST deployment). Filtering modules are identical to 550d2e32 apart from mixed-use, so every audit finding transfers. |
| 550d2e32 | Not alone | What Brain TEST mostly runs, but it lacks the RequestV1 constraints a redesign must build on. A redesign started here would conflict with e5853e8e. |
| 058f7cfa | Fold in | 11 behind integration; touches `verifyExisting`, `strategy`, `service`. A redesign of the verify planner must respect its Apify scoping. |
| a0307abc (Brain TEST pilot-chat) | No | Pre-acceptance O1; superseded by 8433549a. |
| `launch/hardening` / production | No | Older architecture; keep only as the "what customers run today" reference. |

**Conditions before design work starts:**
- Get the Company Brain session's answer (§5) on unpushed work and merge order.
- Record that production is out of scope for the first design, or plan its migration separately.
- Merging or deploying e5853e8e stays the owner's decision. This report recommends it as the *design* baseline only.

---

## 10. Evidence and access limitations

| Item | Status | Read-only command (from `~/agentory-brain-test`) |
|---|---|---|
| Company Brain cloud session's current and unpushed work | Unreachable | Forward the §5 message in claude.ai/code |
| Production bundle revisions | Not comparable | `supabase functions download pilot-chat --project-ref ohsdatpvfdjdemstoiuj` writes files locally; it doesn't change anything, but run it in an empty temp folder |
| Production cron jobs actually scheduled | [UNVERIFIED] | Production SQL editor, read-only: `select jobname, schedule, active from cron.job;` |
| Brain TEST and production applied schema | Migrations API returned 0 | SQL editor: `select version, name from supabase_migrations.schema_migrations order by version desc limit 20;` |
| ATLAS TEST lead-pipeline revision | Not compared | `supabase functions download lead-pipeline --project-ref tlvnfrxzjhsjgdofwehb` (empty temp folder), then diff against `git show d46474e4:supabase/functions/lead-pipeline/index.ts` |
| Provider spend and repeat fetches | RLS-blocked | Brain TEST SQL editor: `select provider, count(*), sum(cost_usd) from provider_usage_ledger group by 1;` |
| Today's network trace from your app | Buffer empty; I avoided reload | In the browser devtools Network tab, filter `functions/v1` while you use Chat, Signals and Leads |
| Production frontend (Lovable or hosted) revision | Not observed | Check the hosting dashboard's deployed commit |

---

## 11. Answers

- **Is the previous audit still accurate?** Yes for its stated scope (integration code and Brain TEST), with the corrections in §6: O1's model ranking in chat, legacy reachability (`filterByIcp` is dead; compound sourcing is the live legacy gate), and the omitted ATLAS chat qualification and exclusion screen.
- **Does it represent the latest GitHub code?** Yes. No pushed branch changes the filtering modules it analysed. The newest branch (e5853e8e) changes only the mixed-use facility rule and request-understanding constraints.
- **Does it represent the app you're running?** Your app (localhost 8095 → Brain TEST) runs 550d2e32-equivalent frontend code and backend, **except pilot-chat, which is O1 a0307abc**. The audit's conclusions hold there. It does **not** describe production or ATLAS TEST.
- **Have Company Brain or ORION addressed any problems?** **No.** ORION confirms O1 changes no filtering, and plans an O2 that would add size filtering. The Company Brain session's pushed work doesn't touch necessity, size, geography, rejection visibility or opportunity scoring. Its unpushed work is unknown.
- **Which filtering is active today?**
  - Brain TEST: Contract v4 with Brain size as hard; provider hard filters; shared eligibility; flexible mode; native verification; LISA V2.2 assessment and weekly (code deployed, no hosted V2.2 runs yet); handoff; ATLAS chat qualification and exclusion screen; ORION deterministic brief; O1 model ranking in chat.
  - ATLAS TEST: Contract v4 lead-pipeline (Nov 24).
  - Production: legacy compound sourcing and monitoring (cron), no Contract v4, no LISA.
- **Which problems genuinely remain?** All of the core ones:
  - Brain size always hard, at five or six points;
  - LISA geography hard while ATLAS treats it as a preference;
  - opportunity forced to "none" on mismatch;
  - rejected companies not persisted, and hidden by ORION;
  - no strategic-exception path for GPT;
  - four inconsistent exclusion evaluators;
  - environments diverging.
- **Which revision for the new design?** `claude/integration-lisa-orion-o1` @ **e5853e8e**, plus the ATLAS deltas of 058f7cfa, after the Company Brain session confirms nothing newer is unpushed.
