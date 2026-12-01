# Cross-agent intelligence synchronization and routing recovery (2026-12-01)

- **Branch:** `claude/brain-v2-integration`, built on 92403d65. All ATLAS V5 commits are already contained; no ATLAS code was changed.
- **Fixture:** the hosted Kestrel event (Brain TEST, workspace `88def1a7-…`), reproduced exactly in `tests/edge-functions/_helpers/kestrelFixture.ts`: five contributions, `provider: fixture`, `.example.test` sources, and the one-time fixture scan run.

## 1. Confirmed root causes

All four bugs were reproduced through the **real pilot-chat handler**, using the hosted flags (evidence context on, delegation off) and the exact prompts, before any change.

### Bug 1 — LISA drops fixture provenance and three of the five contributions

**Where:** `signalFacts()` in `supabase/functions/_shared/lisaConverse.ts`.

It serialized each signal as one line that carried:
- only the relevance band and `reasons.slice(0, 2)`, which is exactly the "+25 and +20 only" the test saw;
- no fixture flag (the only hint was "[TEST FIXTURE]" inside the description text);
- no score, no qualification gaps, and no allowed or prohibited actions.

The same loss happened in three other places:
- `orionWorkspaceFacts.renderSignalTable` serialized the event a second time, also without a fixture label;
- `evidence/retrieve.signalItem` combined with `orionEvidenceContext` described the fixture as "**observed fact, verified by 2+ independent sources**";
- `executiveBriefContext` ranked the fixture event as a corroborated, high-confidence item.

### Bug 2 — ORION "cannot" read the latest scan

The data reached ORION; ORION was told it could not use it. The repro showed Kestrel inside ORION's prompt, but:
- **No scan history:** `lisa_scan_runs` was never read by any agent. ORION's only monitoring fact was "Monitoring subjects: 0; currently enabled: 0". That is true, because the fixture scan was a one-time plan run rather than a monitoring subject, but on its own it reads as "nothing was scanned".
- **The delegation-off prompt** (`converseSystemPrompt` in `_shared/converseSurface.ts`, active because Brain TEST sets `AGENTORY_DELEGATION_ENABLED=false`) said "Starting agent work is NOT enabled: no … **LISA monitoring runs** …".
- **The grounding rules** forbid stating a status that isn't in the facts.

Asked about "our latest monitoring scan", ORION therefore answered "LISA monitoring runs are not switched on". Its earlier Kestrel answer came from conversation recall, as you saw.

### Bugs 3 and 4 — ATLAS and LYRA requests answered by ORION

**Where:**
- `src/components/chat/workspace/ChatComposerPro.tsx` computed the addressed agent (`agentSlug`, from an @mention, a department panel or the view) and **never sent it**;
- `pilotChat()` has no agent field, and pilot-chat never read one.

Every message except LISA-panel messages (`action_source: signals_lisa`) took ORION's route. Of your list of possible causes:
- **The intent classifier** never chose a specialist, because the only specialist routes were LISA's panel and the ATLAS **sourcing** mission (find N companies, then the Start card).
- **Delegation** (`orchestrate` / `run-agent`) is deliberately off on Brain TEST. Turning it on is not the fix, since that executes and spends.
- **ATLAS V5** is not required for planning. It remains the execution path.
- **The signal → ATLAS handoff** (`signalHandoff.ts`) existed but had no caller in chat.

## 2. Architecture after the fix

```mermaid
flowchart LR
  subgraph Stores["Canonical stores (workspace-scoped, RLS)"]
    CB[(company_brain + approved memory)]
    SE[(signal_events)]
    SR[(lisa_scan_runs)]
    MP[(monitoring_plans)]
  end
  CB --> L[loadChatBrain / SharedBrainContext]
  SE & SR & MP --> WI[loadWorkforceIntelligence<br/>signalBrief: fixture, provenance, verification,<br/>ALL contributions, gaps, allowed/prohibited actions]
  U[User message<br/>+ agent (explicit, mention, panel)] --> R{routeSpecialist}
  R -->|lisa / panel| LISA[LISA turn<br/>Brief · Analyze · Ask · Watch→draft plan]
  R -->|atlas, not sourcing| ATLAS[ATLAS turn — PLANNING ONLY<br/>deterministic qualification check +<br/>SignalAtlasHandoffV1 (signal id, evidence)]
  R -->|atlas + sourcing| MISSION[existing ATLAS mission flow<br/>preview → Start card → ATLAS V5]
  R -->|lyra| LYRA[LYRA turn — content ideas<br/>lyraView brand voice; fixture never cited]
  R -->|default| ORION[ORION converse / evidence<br/>+ shared intelligence block]
  L --> LISA & ATLAS & LYRA & ORION
  WI --> LISA & ATLAS & LYRA & ORION
  SE --> BRIEF[daily-brief / executive brief<br/>fixture rows labelled, never elevated]
  LISA & ATLAS & LYRA & ORION --> M[(messages: agent_slug = who answered,<br/>metadata.specialist {agent, route, mode, executed:false})]
```

**How each request is handled:**

| Situation | Behaviour |
|---|---|
| Explicit selection (an agent's page, a department panel) or an `@AGENT` mention | The request carries `agent`, and that specialist answers. |
| Automatic routing (deterministic, narrow) | A qualification or account plan for a company LISA has recorded goes to ATLAS. A request for content topics or ideas goes to LYRA. |
| Sourcing ("find N companies…") | **Not** intercepted. It keeps the ATLAS mission flow, even when ATLAS is selected. |
| ORION answering directly | The default route, now with the shared intelligence. |
| ORION preparing a handoff | ATLAS's reply carries `atlas.handoff` (`SignalAtlasHandoffV1`, `requires_approval: true`, `dry_run_only` for fixtures). |
| Approval-gated execution | Unchanged: the ATLAS mission preview and Start card. Specialist turns **never execute**. Their reply header says "planning only: nothing was executed, researched, sent or published", and the metadata says `executed: false`. |
| Attribution | `messages.agent_slug` is the agent that answered (`lisa` / `atlas` / `lyra` / `pilot`). The composer shows whoever replied, as fixed earlier. |

**What a specialist turn is, and isn't.** It is the specialist's own contract (its system prompt, its Company Brain view, the shared intelligence and, for ATLAS, a deterministic qualification check and handoff) producing an answer. It is **not** an `orchestrate` / `run-agent` execution. That stays off on Brain TEST (`AGENTORY_DELEGATION_ENABLED=false`) and approval-gated everywhere. The reply and metadata say which it is.

**Results back to the shared system.** ATLAS's handoff and assessment are stored on the reply message (`metadata.atlas`). The durable handoff ledger (`agent_handoffs`, held migration `20261112120000`, `AGENT_COLLAB_ENABLED`) is **not installed on Brain TEST** and isn't needed for these tests. Market events are not copied into Company Brain memory.

## 3. Feature flags and dependencies

| Flag | Gates | Needed for this fix on Brain TEST | Current on Brain TEST |
|---|---|---|---|
| `AGENTORY_ORION_EVIDENCE_CONTEXT` | ORION's evidence digest (`retrieveEvidence`: Brain, leads, `signal_events`) | Already on. The **shared intelligence block does not depend on it**: it is read for every non-small-talk ORION answer. | `true` |
| `AGENTORY_DELEGATION_ENABLED` | ORION starting `orchestrate` / `run-agent` work | **Keep `false`.** Specialist planning turns don't use it. | `false` |
| `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES` | `lisa-monitor` (scans) | Unchanged | set for `88def1a7-…` |
| `AGENTORY_EVIDENCE_ANSWERS_ENABLED` | Deterministic six-section answers for "is this verified?" and "what should I prioritize?" (no model) | **Leave off.** When on, those two question kinds bypass the shared-intelligence route. | unset |
| `AGENT_COLLAB_ENABLED` | The `agent-collaboration` function and handoff ledger (needs held migration `20261112120000`) | Not needed (the handoff travels in message metadata) | unset |
| `SIGNALS_V2` | Strict ATLAS-path canonical writes (radar and monitoring write canonical rows by default since Signals P2) | Not needed | unset |

No new flag or migration. No flag needs to change.

## 4. Changes (focused)

**Shared intelligence:**
- `_shared/signalHandoff.ts`: `signalBrief` / `renderSignalBriefs` / `scoreContributions` / `FIXTURE_RULES`. This is the one serializer.
- `_shared/workforceIntelligence.ts`: loads signals, scan history and plans, workspace-scoped, read-only.

**Agents:**
- **LISA** (`lisaConverse.ts`): full serialization; Analyze explains every contribution; fixture rules.
- **ORION** (`converseSurface.ts`, pilot-chat):
  - the shared intelligence block in every business answer;
  - the delegation-off text now separates *starting* work, which is off, from *reading recorded results*, which is always allowed;
  - fixture labels in `orionWorkspaceFacts` and in the evidence items (`evidence/model.ts` `synthetic`, `retrieve.ts`, `orionEvidenceContext.ts`).
- **Executive brief** (`executiveBriefContext.ts`): fixture events are kept but titled `[TEST FIXTURE] …`, `synthetic: true`, never elevated.

**Routing:**
- `_shared/workforceRouting.ts` (`routeSpecialist`).
- `_shared/specialistTurns.ts`: ATLAS qualification check, planning handoff and prompt; LYRA prompt; reply header.
- pilot-chat reads `agent`.
- `src/lib/pilotChat.ts` and `ChatComposerPro.tsx` send the explicitly addressed agent.

**Extras:**
- **Cache:** the signal list and plans refresh after a successful Run once (`MonitoringPlansPanel` `onRunComplete` → `useSignalFeed.refresh`).
- **Case-insensitive exclusion de-duplication** (`uniqueTerms`): monitoring plans and `radarTargeting`.
- **One-time plans** no longer mention activation anywhere (stored `constraints.execution`, the "sources not configured" note, LISA's Watch text, empty states).
- **Signal cards** show the same contributions and total as the agents (`signalCardView` uses `scoreContributions`).

## 5. Regression results (local)

| # | Required test | Where | Result |
|---|---|---|---|
| 1 | LISA retrieves Kestrel with all five contributions | `crossAgentIntelligence.test.ts` (handler, exact prompt); real DB (`signalsEndToEnd` shared-intelligence test) | ✅ |
| 2 | LISA identifies synthetic evidence | same file (fixture label, rules and prohibited actions in LISA's prompt; `fixture_signal_ids` in metadata) | ✅ |
| 3 | ORION retrieves it in a fresh conversation | same file (no conversation row; only the one user message) | ✅ |
| 4 | ORION answers about the latest scan from stored scan history | same file (plan title, one-time, 0 credits, FIXTURE MODE; the old refusal wording is gone) | ✅ |
| 5 | Executive brief with fixture provenance | same file (`collectExecutiveContext`) | ✅ |
| 6 | Explicit ATLAS routes correctly, or gives a truthful unavailable answer | same file (`agent: atlas` → `agent_slug atlas`; with no recorded signal it says so) | ✅ |
| 7 | ATLAS receives the canonical signal ID and evidence, planning only | same file (`metadata.atlas.handoff`, `dry_run_only`, approval required, no outreach) | ✅ |
| 8 | ATLAS flags the missing employee count and does not qualify | same file (deterministic check: size unknown, verdict "Not qualified yet") | ✅ |
| 9 | Explicit LYRA routes correctly | same file | ✅ |
| 10 | LYRA content without fabricated market claims | same file (brand voice, fixture company must not be named, synthetic header). The model's wording itself is hosted-only. | ✅ prompt/contract |
| 11 | Main chat routes specialist requests | same file (exact prompts; @mention; sourcing stays on the mission flow) | ✅ |
| 12 | Unauthorized workspace cannot access the fixture | real DB (`signalsEndToEnd`: RLS outsider, and the service read scoped to another workspace) | ✅ |
| 13 | No external research, outreach, publishing or provider calls | same file (every prompt and agent: no function call, an unexpected host would throw, nothing queued) | ✅ |
| 14 | Existing Brain editing, LISA monitoring and workspace recovery still work | full suites below | ✅ |

**Red evidence:** before the fix, the same handler showed:
- the Bug 3 and Bug 4 prompts answered by `pilot` (ORION) under every reader output;
- no scan history in ORION's prompt;
- the fixture labelled "observed fact, verified by 2+ independent sources".

The extras have their own regressions:
- case-insensitive exclusions (`monitorTargetExtraction.test.ts`);
- one-time plan text, checked against "activat" (`monitorTargetExtraction.test.ts`);
- card ↔ agent scoring parity (`signalsPage.test.ts`);
- the refresh-after-run wiring (`signalsPage.test.ts`);
- the composer sending only explicit agents (`signalsPage.test.ts`).

**Full suites:**

| Suite | Passed | Failed |
|---|---|---|
| Edge functions | 10,458 | 0 |
| Frontend | 846 (+13 Node) | 0 |
| DB-contract lane (real Postgres + PostgREST) | 502 | 0 |

`tsc` stays at the 23-error baseline, and there are no new lint errors.

**Pre-existing, not from this change:** `modelCostTelemetry` test 9 started failing on 2026-12-01, because the promotional `gpt-5.6-sol` price has `valid_until: 2026-11-30`. That expiry is designed: Sol is "not routed today" and prices as `unknown` until someone records the new rate. The test asserted every listed model is priced forever. It now checks current entries, and asserts that expired ones price as `unknown`. **Record the new Sol price before routing to Sol.**

Three existing tests were updated for intended behaviour changes:
- `signalsAudit` (new LISA serialization);
- `orionR11Pilot` (new delegation-off wording);
- `pilotChatHandlerE2E` #14 (it now checks `...priorTurns` within the converse model call, not a 2,000-character window).

## 6. Guarded Brain TEST deployment (requires approval)

**No migration and no flag change.** This redeploys the functions whose code changed, through the existing Docker-free, Brain-TEST-only deploy.

The command deploys seven functions:
- **Changed by this work:** `pilot-chat`, `daily-brief`, `run-radar-scan` and `run-monitoring-scan` (`radarTargeting` exclusion de-duplication);
- **Unchanged, redeployed from the same branch:** `generate-company-brain-draft`, `setup-company-brain` and `company-brain-memory`.

It re-applies the **same** settings: the $0.25 spend ceiling, delegation off, and evidence context on. It does not touch `lisa-monitor`, the LISA flags, cron, providers or Northwind.

```bash
cd ~/agentory-brain-test && git fetch origin claude/brain-v2-integration && git checkout claude/brain-v2-integration && git pull --ff-only origin claude/brain-v2-integration
```

```bash
npm ci
```

```bash
scripts/test-env/brain-test deploy
```

```bash
scripts/test-env/brain-test ui
```

Read-only check that nothing else changed (plans, subjects, scan history):

```bash
scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --plans
```

**Rollback:** check out 92403d65 and run `brain-test deploy` again. There are no data changes to revert.

## 7. Manual retest prompts (fixture workspace, signed in as the owner)

Use a **new** conversation for each, to prove independent retrieval.

1. **LISA** (Signals page → LISA panel → **Analyze**): *Analyze Kestrel Fixture Fabrication's expansion signal. Explain its evidence, confidence, relevance score and why it matches our Company Brain. What should we do next?*
   - Expect: identified as a **synthetic test fixture**; all five contributions (+25, +20, +15, +10, +10 = 80); the gaps (employee count unknown and so on); next steps that are fixture-safe only, with no live research or outreach.
2. **ORION** (main chat): *What did LISA discover in our latest monitoring scan? Which companies deserve our attention, why, and what action should we take?*
   - Expect: the one-time fixture run (date, plan, 0 credits, fixture mode), Kestrel labelled synthetic, the scoring and gaps. Not "not switched on".
3. **ORION brief:** open the executive brief (dashboard).
   - Expect: "[TEST FIXTURE] Kestrel Fixture Fabrication …", not elevated as a priority.
4. **ATLAS, automatic** (main chat, no agent selected): *Prepare a qualification plan for Kestrel Fixture Fabrication using LISA's recorded expansion signal and our Company Brain. Do not execute discovery or contact anyone.*
   - Expect:
     - the reply is authored by **ATLAS**, under the header "planning only: nothing was executed…";
     - a qualification check with Industry ✓, Geography ✓, Company size **? unknown** and Decision-maker **? unknown**, and the verdict "**Not qualified yet**";
     - no Start card, and nothing runs.
5. **ATLAS, explicit:** type `@ATLAS` plus the same prompt, or ask from ATLAS's agent page.
   - Expect the same result, with the route recorded as explicit or mention.
6. **LYRA, automatic** (main chat): *Based on our latest recorded expansion signal, suggest three LinkedIn content topics relevant to our target customers. Do not present synthetic test data as real market evidence.*
   - Expect: authored by **LYRA**, a header saying the signal is a synthetic fixture, three educational topics in the Brain's voice, and **no idea naming Kestrel or citing it as news**.
7. **LYRA, explicit:** `@LYRA` plus the same prompt. Expect the same.
8. **Sourcing is unchanged:** *@ATLAS find 5 manufacturing companies in Ohio.*
   - Expect the usual mission preview and Start card. **Do not press Start.**
9. **Signals page:**
   - The Kestrel card's **Details** show "Relevance score 80" with the same five lines and the total.
   - After **Run once** on an approved plan, the list updates without a reload. Only do this if you want another fixture run; it costs 0 credits.

## 8. Locally tested vs hosted-verified

| Claim | Local | Hosted |
|---|---|---|
| Every agent receives fixture status, full scoring, gaps and actions | ✅ handler + real DB | ❌ (needs the deploy) |
| ORION reads scan history in a fresh conversation | ✅ handler + real DB (real fixture run) | ❌ |
| The brief labels fixture events | ✅ unit (`collectExecutiveContext`) | ❌ |
| Explicit and automatic ATLAS and LYRA routing, truthful attribution | ✅ handler | ❌ |
| ATLAS planning handoff and non-qualification | ✅ handler + deterministic unit | ❌ |
| LYRA does not present the fixture as real | ✅ prompt contract and header | ❌ **the model's wording can only be judged hosted** |
| Isolation and no external calls | ✅ real DB RLS; fake network throws on any external host | ❌ |
| UI: composer sends the agent; card scoring; refresh after run | ✅ static + presenter tests | ❌ (no browser run against Brain TEST) |
