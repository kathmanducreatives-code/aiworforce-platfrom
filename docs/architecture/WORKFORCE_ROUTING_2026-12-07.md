# One workforce: root-level routing and agent collaboration (2026-12-07)

**Status: implemented on `claude/brain-v2-integration`. NOT deployed.** No hosted migration, no paid
provider call, no production change. The Brain TEST deploy (§12) needs the owner's approval.

## 1. Architecture

```
 message ── addressed agent? (selected / @mention / Signals panel)  ─ a HINT only
    │
    ├─ fast paths that cannot misroute (unchanged): workspace counts, evidence lookups, card actions, approved Start
    │
    ▼
 Chat Brain  understandRequest(message, {Company Brain, recent turns, ADDRESSED TO: <agent>})  → RequestV1
    │          parts[] · objective · entity · references · requirements(events) · depends_on · ambiguity
    ▼
 directives.ts   approval / spend / plan controls only: plan-only · do-not-verify · no-purchase · run/stop/resume
    ▼
 workforce/route.ts  decideWorkforce(RequestV1, hint, directives)      PURE · one decision
    ├─ lisa_discovery   → monitoring plan DRAFT (existing monitor route)   → Approve → Run once (lisa-monitor)
    ├─ lisa_analysis    → LISA over recorded signals (no provider)
    ├─ atlas_verify     → verify_plan card (lead-pipeline)                 → owner approves capped spend
    ├─ atlas_plan       → ATLAS qualification plan + signal→ATLAS handoff (planning only)
    ├─ lyra_ideas       → LYRA topics from verified intelligence
    ├─ mission          → ORION mission card + the first agent's own step (LISA draft, or ATLAS preview card)
    ├─ plan_control     → points at the existing control (Run once / Pause) · resume re-derives the mission
    └─ router           → objectiveRouter (unchanged): ORION read/converse, compose, ATLAS sourcing,
                          market research, URL analysis, monitor
    ▼
 mission state = DERIVED each time from monitoring_plans · lisa_scan_runs · signal_events ·
                 lead_candidates · workspace_provider_connections(status) · content_item · ORION's evaluation message
```

When understanding itself fails (an outage, or an answer it cannot read), an addressed agent still answers.
It uses the previous deterministic reading, recorded as `basis: "fallback"` (`fallbackDecision`). An
unaddressed message gets the existing clarification.

## 2. Root cause

| Defect | Where | Effect |
|---|---|---|
| **Specialists dispatched before understanding** | `pilot-chat/index.ts`: `mayAddress` → `routeSpecialist` → LISA / ATLAS / LYRA prose turns that `return`ed before `understandRequest` | An @mention or a keyword chose the agent and the work. "@LISA find new expansion announcements" was answered as an analysis of old signals. Every new wording needed another regex (`lisaModeForMessage`, `QUALIFY_RE`, `CONTENT_RE`). |
| **A second pre-understanding regex for ATLAS** | the `detectVerifyIntent` block | "Verify…" meant verification however it was meant |
| **One route per request** | `objectiveRouter.routeRequest` returns ONE surface | "Find, qualify, recommend" could only ever reach one agent |
| **No path from "find market events" to LISA** | a `source` part on signal events matched `planSignalSourcing` → `engagement` (LinkedIn) | LISA's market-event engine was reachable only through `monitor` |
| **Dependencies were dropped** | Chat Brain emitted `depends_on`; nothing downstream used it across agents | No LISA → ATLAS → ORION ordering, no resume |

## 3. Reused modules (nothing parallel was built)

- **Understanding:** `chatBrain.understandRequest`, `RequestV1`. Two prompt rules were added: market events vs recorded signals, and checking known companies vs sourcing new ones. The addressed agent is passed as a hint.
- **Routing and serving:**
  - `objectiveRouter`, `bindRoute` and every existing surface, unchanged.
  - `monitoringPlan.buildMonitoringPlan` / `asMonitorRequest` (LISA).
  - `lead-pipeline` `verify_plan` / `verify_run` with `VerifyLeadsPanel` (ATLAS).
  - `specialistTurns`, `atlasPlanningPrompt`, `signalHandoff` (signal → ATLAS) and `lyraContentPrompt`.
  - `daily-brief` / `executiveBrief` (ORION). There is still one call site.
- **Shared intelligence:** `loadWorkforceIntelligence` (signals with recorded verification level, scans, plans).
- **Collaboration contract:** the mission's per-task `HandoffContext` carries the same identifiers as `collab/contract.ts` `Handoff`. ATLAS's planning turn still emits the contract-shaped signal → ATLAS handoff.
- **UI:**
  - `PlanStatusPill` and `AgentBadge` inside a new `WorkforceMissionCard`;
  - `VerifyLeadsPanel` and the Monitoring plans panel for approvals;
  - the existing ATLAS preview/Start card.

## 4. Unified routing design

| Step | Implementation |
|---|---|
| 1. Context and references | `priorTurns` + Company Brain block → Chat Brain; `referenceOrigin()` places a reference in LISA's signals, ATLAS's leads or a name |
| 2. Semantic understanding | `understandRequest`, with an `ADDRESSED TO:` hint |
| 3. Agent and capability | `classifyPart` → `decideWorkforce` (pure) |
| 4. Structured mission plan | `TaskSpec[]` with `depends_on` and `soft_depends_on` |
| 5. Dependency resolution | from `depends_on` (and order for a back-reference); `deriveMission` |
| 6. Evidence and provider checks | Apify connection status; recorded evidence level per signal; `verify_plan` |
| 7. Approval | unchanged gates: monitoring plan approve, ATLAS Start, `verify_plan` approval, LYRA draft |
| 8. Execution | never from chat. Run once and Start are pressed by the owner |
| 9. Persistence | the mission on its message. State is derived, so there is no new table |
| 10. Follow-up | "Resume the previous incomplete mission", or the card's Resume link |

- **Deterministic rules** (`directives.ts`) cover only:
  - plan-only;
  - do-not-verify, which removes verification tasks;
  - no-purchase;
  - run once, stop and resume of an existing plan. These are answered by pointing at the existing control and never executed.
- **Bounded cost:**
  - One understanding read per addressed message (the Luna tier, about $0.01; one repair at most). This is new for LISA, ATLAS and LYRA turns, which used to skip it.
  - No model is consulted for the decision itself.
  - On a model failure the router falls back to a clarification, or to the labelled fallback for an addressed agent.

## 5. Responsibility matrix

| Agent | Capabilities | Served by | May spend? |
|---|---|---|---|
| **LISA** | `market_event_discovery`, `signal_analysis` | monitoring plan draft → Approve → Run once (Firecrawl, capped per run); analysis over `signal_events` | only after the owner presses Run once |
| **ATLAS** | `company_discovery`, `identity_resolution`, `company_verification`, `company_research_planning` | preview → Start (existing); account reuse; `verify_plan` / `verify_run`; planning turn + signal handoff | only after Start or an approved `verify_plan`. Blocked honestly while Apify is not connected |
| **ORION** | `opportunity_evaluation`, `opportunity_prioritisation`, `workspace_answer`, coordination | `daily-brief` / `executiveBrief`; read / converse surfaces; mission card | no provider spend. Never upgrades evidence |
| **LYRA** | `content_ideas`, `content_draft` | ideas turn; compose → `content_item` draft | never publishes |

LISA separates event validity, identity confidence, ICP relevance, missing qualification and sales
readiness. Its relevance step drops only stale, excluded or unnamed events. A valid event with missing
qualification is kept and sent to ATLAS.

## 6. Mission and dependency model

- `WorkforceMission` (`workforce/mission.ts`) holds:
  - what was understood (each part's objective, entity, events, filters, references and dependencies);
  - the directives;
  - its tasks;
  - the mission status, unknowns and result.
- Each `MissionTask` has an agent, a capability, `depends_on` (hard), `soft_depends_on`, `optional`, a status, `next`, `blocker`, spend (estimated and actual) and outputs. It also carries a `HandoffContext`:
  - workspace, mission and task IDs;
  - account, signal and lead IDs;
  - evidence references and recorded authority;
  - the Brain fingerprint, gaps, provider requirements and approval state.
- **Lifecycle:** planned → awaiting_approval → executing → completed / blocked / failed / cancelled. A downstream task becomes `ready` when its hard dependencies are complete.
- **ORION's dependency on ATLAS verification is soft.** A blocked ATLAS never stops ORION; ORION's output is labelled "unverified evidence".

The workflow "find US manufacturers with expansion plans → ICP match → recommend" becomes these tasks:

| Step | Agent | Task | Depends on |
|---|---|---|---|
| t1 | LISA | Discover market events | — |
| t2 | ATLAS | Resolve identities | t1 |
| t3 | ATLAS | Verify and qualify | t2 |
| t4 | ORION | Evaluate | t1 (hard), t3 (soft) |
| t5 | ORION | Prioritise | t4 |
| t6 | LYRA | Draft content (optional) | t5 |

LYRA's step is added only if a draft was asked for.

**One orchestration path.** The mission is stored on its message. Its state is derived from each agent's
own records, so it cannot drift and needs no migration. Resuming finds the completed steps; it does not
rerun them.

The `agent-collaboration` ledger stays the single path for durable cross-agent proposals and approvals:
`agent_handoffs` (held migration `20261112120000_agent_collaboration.sql`), with `AGENT_COLLAB_ENABLED` and
`LISA_V2_ENABLED`. Its contract is the one the mission's handoffs mirror. No third system was added;
`task_plans` / `tasks` (the delegation executor) are not used for missions, because they have no
dependency column and are wired to paid execution.

## 7. Evidence and entity design

- **Identity** follows the account (`accounts.id`):
  - `signal_events.account_id` when LISA resolved one;
  - `lead_candidates.account_id` for ATLAS.
- A LISA company with no account is **provisional, by name only**. The mission says so, and only ATLAS (LinkedIn record + website) confirms it.
- `executiveBrief.sameCompany` matches by account, or by normalised name, for display only. It never merges records.
- **Evidence authority is recorded, never upgraded:**
  - LISA's level (corroborated / self_reported / provider_structured / single_source / contradicted);
  - ATLAS's per-fact status. In `persistRows` the stronger status wins, and provider-reported data never overwrites a source-backed fact.
- **Reuse.**
  - `verify_plan` reuses stored and cached evidence within each fact's freshness window, so a second plan costs $0.
  - The cross-run cache is held migration `discovery_evidence_cache`.
  - `company_web_evidence` stays the website evidence store; nothing is bought twice (ledger idempotency).
- **Isolation.** Every read is scoped by `workspace_id`. The mission loader reads the Apify connection's status, never its key.
- **Company Brain** is the approved-knowledge layer. Agents read it; only approved proposals change it.

## 8. Files

| File | Change |
|---|---|
| `supabase/functions/_shared/workforce/route.ts` | **new**: the one router (pure) and the fallback |
| `supabase/functions/_shared/workforce/directives.ts` | **new**: approval, spend and plan controls |
| `supabase/functions/_shared/workforce/mission.ts` | **new**: mission model, derivation, rendering |
| `supabase/functions/_shared/workforce/missionFacts.ts` | **new**: read-only facts from each agent's records |
| `supabase/functions/_shared/workforceRouting.ts` | `addressedAgent()` (explicit or mention only; no keyword guessing) |
| `supabase/functions/_shared/chatBrain.ts` | addressed-agent hint; market-event and known-company rules |
| `supabase/functions/_shared/lisaConverse.ts` | `lisaModeForMessage` marked fallback-only; `asksAnalysisAfterDiscovery` removed |
| `supabase/functions/pilot-chat/index.ts` | specialist bypass and verify-intent regex removed; understand → decide → serve; mission, controls, resume; one `daily-brief` call site |
| `src/components/chat/workspace/plan/WorkforceMissionCard.tsx` | **new**: the mission card (reuses PlanStatusPill and AgentBadge) |
| `src/components/chat/workspace/ChatView.tsx` | renders `workforce_mission` |
| `tests/edge-functions/_shared/workforce/workforceRouting.test.ts` | **new**: 20 requests + paraphrases + guards + fallback |
| `tests/edge-functions/_shared/workforce/workforceMission.test.ts` | **new**: dependencies, blocked ATLAS, resume, failure |
| `tests/edge-functions/_shared/workforce/workforcePilotChat.test.ts` | **new**: end-to-end acceptance through pilot-chat |
| `tests/edge-functions/_helpers/{workforceReading,fakeNetwork,pilotTurn}.ts` | reading helper; `like` / `or` / JSON-path filters; `depends_on` |
| 4 existing tests | updated from "keyword overrides meaning" to "meaning decides" (see §10) |

`leadPipeline/verifyIntent.ts` is no longer called by pilot-chat (only its frontend test still uses it). It
can be deleted in a follow-up.

## 9. Migrations and flags

- **No new migration.** Nothing new is required for routing or missions.
- **Optional, existing, held (each needs separate approval):**
  - `20261112120000_agent_collaboration.sql` with `AGENT_COLLAB_ENABLED` + `LISA_V2_ENABLED`: the durable handoff ledger;
  - `20261101120000_discovery_evidence_cache.sql`: the cross-run evidence cache.
- **Existing flags used:**
  - `LEAD_PIPELINE_VERIFY_ENABLED=enabled` (ATLAS verify card; without it a verify request gets ATLAS's planning turn);
  - `LISA_PROVIDER_WORKSPACES` and the `LISA_RUN_MAX_*` caps (unchanged).

## 10. Test results

Measured on this branch. The full-suite numbers are in the commit message.

- New tests:
  - routing: 35 (the 20 required requests, paraphrases, engagement / monitor / panel guards, directives, fallback, addressing);
  - mission: 6;
  - pilot-chat acceptance: 5.
- Updated tests, now asserting that meaning decides:
  - `crossAgentIntelligence` #11: given the reading, qualification → ATLAS, topics → LYRA;
  - `signalsAudit` LISA brief: understood first, with the LISA hint;
  - `lisaDiscoveryRouting`: the correct reading → plan + deferred analysis, and a history reading → analysis;
  - `briefSurface` #7: one `daily-brief` call site, reached only after understanding.
- **What is not tested here:** the live model's readings. The tests fix the reading and test the decision. On Brain TEST, check the readings with §13 and `request_understanding_log`.

## 11. Blockers

- **Apify:** ATLAS identity confirmation and verification are blocked; the mission shows this and stays resumable. LISA's job-postings hiring source also waits for it; hiring news still works through Firecrawl.
- **Owner approvals:** the Brain TEST deploy, the `LEAD_PIPELINE_VERIFY_ENABLED` secret, any held migration, and any Run once.
- **Brain TEST access:** this session cannot read Brain TEST. Live readings and results are confirmed only by §13.
- **Behaviour change to accept.** A company search defined only by market news (expansion, funding, launch, leadership change) now goes to LISA's scan plan instead of ATLAS's sourcing preview, because ATLAS has no capability that observes those events. Company searches with hiring, technology or role evidence are unchanged.

## 12. Brain TEST deploy (after approval only)

```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach <SHA> && npm ci
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref <SHA> --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline lisa-monitor
```
Frontend (mission card): `scripts/test-env/brain-test ui --discovery` from the same checkout.

Rollback: run `deploy-fn` again with the builds `diagnose` reported. No migration and no secret are
changed by this deploy.

## 13. Acceptance scenario (Northwind, no paid step)

1. Chat (no agent selected): *"Find US manufacturers that recently announced expansion plans, determine which match our ICP, and recommend the best opportunities."*
   - **Expect:** an ORION mission card with 5 steps. LISA is *awaiting your approval*; ATLAS ×2 and ORION ×2 are *waiting*.
   - Then LISA's reply: "Draft monitoring plan saved — nothing is running".
   - Check: `monitoring_plans` has one draft; `lisa_scan_runs` and `provider_usage_ledger` are unchanged.
2. Signals page → Monitoring plans → Approve. **Run once is the paid step** (≤ $1 cap, ≈ $0.10). Press it only with approval.
3. Chat: *"Resume the previous incomplete mission."*
   - **Expect:**
     - LISA *done* (N events, M corroborated or self-reported);
     - ATLAS *blocked: Apify is not connected* (known accounts are reused; the rest are listed as name-only);
     - ORION *done* ("evaluated from unverified evidence"), with its brief's next steps (ask ATLAS to verify; LYRA "Turn into post");
     - no LISA rerun.
4. Chat: *"@ATLAS verify the ten previous companies"* → the verification card, **blocked: Apify not connected**. Nothing is bought.
5. Chat: *"@LISA explain my previous signals"* → LISA's analysis of the recorded events. No new plan.
6. Afterwards, `provider_usage_ledger` has no new rows, except Firecrawl if step 2's Run once was approved.
