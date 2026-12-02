# Coordinated Brain TEST deployment: ATLAS exclusions, plan routing and finding A (2026-12-03)

**Status: prepared, NOT deployed.** The owner runs every command below, on the Mac, after approval.
Project: `jekgwafobrzamoupehnn` (Brain TEST). Production is not involved.

## 1. What is in it

| Commit | What |
|---|---|
| `db8f57f4` | Base: the latest unified app with the premium chat UI (includes `cb1823c1` Northwind readiness and `4847887a` LISA evidence retrieval) |
| `4f3685e8` | The chat signal → ATLAS **planning handoff** uses the effective canonical exclusions (profile + approved memory, with provenance), each kind to its own matcher |
| `02ef9459` (ATLAS) | `exclusionRefsOf` reads `canonical.disqualifiers` (legacy `target_customer` still read); ORION plan-only sourcing goes to the ATLAS card; a run instruction ("do not execute it yet") is not a company exclusion; **finding B**: "matching our Company Brain" is a Brain reference, and an empty Brain asks |
| `5bc98ee6` | The merge (no conflicts) |
| `0f06ec9d` | **Finding A**: a discovery/sourcing plan is a stage of sourcing, not a writing task; "explain which capabilities are disabled" is never drafted |

**Code commit for the deploy: `0f06ec9d6abbff9e5314111c01d6aae3a0b685bd`.** Later commits on the branch add docs and an unapplied SQL script only. Function and frontend code are byte-identical.

**Finding D (explicit "LeadOcean only" strategy selection) is NOT included**, because ATLAS has not published it. If it lands before the deploy, the bundle comparison in §3 is re-run and this SHA changes.

## 2. Tests on the integrated commit

The tested commit is `0f06ec9d`, not the individual branches. See §2.1 for the results.

Targeted regression tests. Each fails without its fix:

| Defect | Test | Without fix → with fix |
|---|---|---|
| Profile exclusions never reached ATLAS (`exclusionRefsOf`) | `atlasExclusionScreen.test.ts` (ATLAS, real canonical builder) | fail → pass |
| Profile-excluded industry passed the chat signal handoff | `atlas/planningHandoffExclusions.test.ts` (real loader → `atlasView` → `planningHandoff`; Northwind shape: Consumer retail in the profile, Crypto in approved memory, company types kept separate) | 2 of 4 fail without the `exclusionRefsOf` fix; the handoff fix is needed as well (it previously passed memory industries only) |
| Plan-only sourcing answered by ORION as text | `workforce/orionR12Routing.test.ts` (ATLAS) | fail → pass |
| "Prepare the discovery plan first" sent to drafting (**finding A**) | `workforce/orionR12Routing.test.ts`, "finding A" cases: 6 readings across 4 prompts + 3 guards | 5 fail → 46/46 pass |
| "Do not execute it yet" read as an exclusion | `missionContractSemanticClasses.test.ts` (ATLAS) | fail → pass |
| "Matching our Company Brain" read as an uncheckable requirement (**finding B**) | `leadPipeline/integratedAcceptance.test.ts` Q1b–Q1d (ATLAS) | fail → pass |

Finding A cases (all through the real parser, reference policy, ORION routing, router and binder):
- "Find 5 manufacturing companies. Prepare the discovery plan first." → ATLAS lead mission.
- "Find 5 companies. Create a sourcing plan, but do not execute it." → ATLAS lead mission.
- "Prepare a discovery plan using LeadOcean only." → ATLAS lead mission, for both the [compose] and [source, compose] readings.
- "Find companies and write personalized outreach emails." → keeps its compose (content) objective.
- "Explain which capabilities are disabled. Do not execute anything." → ORION conversation, for the [converse], [compose] and [source, compose] readings.
- Research and monitoring parts are never rewritten. A bare "prepare a plan" is not a sourcing plan.

The lead mission only previews ("Plan ready · not started"). Nothing runs without the signed approval.

### 2.1 Results
| Check | Result on `0f06ec9d` |
|---|---|
| Edge functions (Deno) | **10,561 passed / 0 failed** |
| Frontend (Deno) | **872 passed / 0 failed** |
| Frontend (node .cjs) | **13 / 0** |
| `npm run build` | OK |
| `tsc` (app) | 23 errors, **the unchanged baseline** (not resolved) |
| eslint, changed `.ts` files | 27 issues before and after, all pre-existing (not resolved) |
| `deno check` pilot-chat, lead-pipeline, company-brain-memory | OK |

## 3. Which functions change on the host

Every function was bundled at `0f06ec9d` and at the deployed refs, then compared ignoring the build stamp:

| Function | Deployed from | Changes? | Deploy now? |
|---|---|---|---|
| `pilot-chat` | `7a2648cb` | **Yes**: evidence join (`4847887a`), per-workspace plan readiness (`cb1823c1`), canonical exclusion refs, planning handoff, ORION plan routing, finding A | **Yes** |
| `lead-pipeline` | `cc292449` | **Yes**: finding B (Brain reference, empty-Brain question), run-instruction negation | **Yes** |
| `company-brain-memory` | `cc292449` | **Yes**: canonical exclusion refs only (`exclusionRefsOf`) | **Yes**: keeps the Brain endpoint's ATLAS view consistent with chat |
| `daily-brief`, `run-radar-scan`, `run-monitoring-scan`, `lisa-monitor` | `cc292449` | No (build stamp only) | No |
| `agent-collaboration`, `orchestrate`, `run-agent` | older bundles (not managed by `deploy-fn`; `run-agent` ships with the ATLAS release) | Shared-code changes only: exclusion refs; mission-contract Brain reference | **No**: they were deliberately left on their bundles in earlier releases, and redeploying them would pull in unrelated commits. ATLAS discovery in chat runs through `pilot-chat` → `lead-pipeline`. |
| all other functions | — | No | No |

No migration, secret, setting, ATLAS installer step or provider configuration is involved.

## 4. Deployment sequence (owner, Mac)

**4.0 Stop the running app** (Ctrl-C in the `brain-test ui` terminal).

**4.1 Code**
```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach 0f06ec9d6abbff9e5314111c01d6aae3a0b685bd && git log -1 --format='%H %s'
```
```bash
cd ~/agentory-brain-test && npm ci
```

**4.2 Read-only preflight** (changes nothing):
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
Expect `preflight: READY`, and note the execution-credit line for `b808bdab-…`.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
Expect it to pass. LISA secret names are unchanged: there is no `FIRECRAWL_API_KEY` or `APIFY_API_TOKEN`, and no `LISA_PROVIDER_WORKSPACES` until the pilot step.

**4.3 Guarded function deployment.** `deploy-fn` writes no secret and refuses functions outside its allowlist:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 0f06ec9d6abbff9e5314111c01d6aae3a0b685bd --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline company-brain-memory
```

**4.4 Postflight.** Re-run both 4.2 commands. Expect READY and passed, with the same credit balance.

**4.5 Frontend**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --discovery
```
Open http://localhost:8082. `--discovery` turns on the ATLAS discovery panel, which you need for the Northwind mission-card checks.

## 5. Browser acceptance (no live provider calls; plans only)

**Fixture Lab** (`88def1a7-…`):
1. Ask LISA to analyze Kestrel. It should list all three evidence URLs, each marked "(synthetic fixture)".
2. The Signals card shows "Fixture confidence (synthetic, not real-world)".
3. Ask "@ATLAS qualify Kestrel". The exclusions target lists all five configured profile disqualifiers with "(profile)". Exclusions are screened (met or needs verification), never "not applicable". Employee count and decision-maker are unknown. The verdict is "Not qualified yet". The reply is labelled planning only.
4. Ask ATLAS to run discovery for Kestrel. It refuses: synthetic only, no execution.

**Northwind** (`b808bdab-…`):
5. The workspace switcher shows Northwind as the active workspace.
6. Ask "@ATLAS Find 5 US manufacturing companies matching our Company Brain. Prepare the discovery plan first." You should see the ATLAS V5 mission card ("Plan ready · not started"), not a text draft and not an ORION text answer.
7. Ask "@ATLAS Find 5 US manufacturing companies … Prepare a discovery plan using LeadOcean only. Do not execute it yet." You should get the same card.
   - Strategy selection: Auto stays selected until finding D ships (see §7).
8. On the card, exclusions show Consumer retail from the profile and Crypto from approved memory. The other company-type disqualifiers are listed separately.
9. Approval is required: the card offers Edit / Cancel and an approval step with the LeadOcean record limit. **Do not approve.** No provider call happens while planning.
10. A LISA plan drafted in Northwind is labelled as needing the LISA provider key and allowlist, never "fixture mode, 0 credits".

**Premium UI:**
11. The agent selector (Auto / Orion / Atlas / Lisa / Lyra) routes as chosen. An @mention overrides it.
12. Mission card, approval buttons, composer and layout render. LISA signal cards, ORION evidence and the memory-offer card and LYRA content ideas all render.

## 6. Rollback (exact)
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 7a2648cbadc9e05e70e628f1294cca54639b9db1 --confirm jekgwafobrzamoupehnn pilot-chat
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref cc292449b0ff6b4c2bea1d47120ef78cd27e0038 --confirm jekgwafobrzamoupehnn lead-pipeline company-brain-memory
```
Frontend: `git checkout --detach 7a2648cbadc9e05e70e628f1294cca54639b9db1 && npm ci`, then `brain-test ui`. Nothing else needs undoing: there are no migrations, secrets or data writes.

## 7. Open items
- **Finding D** (ATLAS): "LeadOcean only" should select the LeadOcean-only strategy. It is not published yet. Until it ships, step 7 leaves Auto selected, and the owner picks LeadOcean on the card before approving.
- When finding D lands, verify:
  - LeadOcean is the only authorized provider;
  - the plan hash covers the strategy;
  - the signed approval binds it;
  - the execution limits are unchanged;
  - there is no silent fallback.

  Then re-compare the bundles and redeploy only the functions whose bundles changed.

## 8. Northwind pilot readiness (after the deploy; separate approvals)
- **Credits.** The ATLAS preflight line `execution credits: b808bdab-…=N` gives the balance. The LISA pilot needs N ≥ 5 (1 credit per search, 5 searches).
- **If N < 5:**
  - `grant-test-credits.sql` cannot top up: it refuses a balance of 1–4, and does nothing if Northwind was already granted under its key.
  - Use the new `scripts/test-project/brain-test/topup-pilot-credits.sql` instead (guarded, idempotent, target 5–10, refuses at ≥ 5, one audit row).
  - It was exercised against a local Postgres database: a target of 11 was refused, a wrong workspace name was refused, 3 → 10 was granted, and a re-run changed nothing.
  - **It needs approval:**
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v ws=b808bdab-224a-4dff-84e1-35273cd2b2d7 -v ws_name='<exact Northwind workspace name>' -v target=10 -f scripts/test-project/brain-test/topup-pilot-credits.sql
```
- **Firecrawl pilot:** steps N3–N5 in `LISA_FIRECRAWL_PILOT_2026-12-02.md`, each needing approval:
  - the LISA-only key, set in the dashboard;
  - `LISA_PROVIDER_WORKSPACES` set to Northwind only;
  - caps of 12 requests, 30 candidates and $1;
  - no schedule, no delegation, no outreach;
  - the Fixture Lab stays synthetic-only;
  - ATLAS stays LeadOcean-only.
- **LeadOcean pilot:** after the deploy, approve one Northwind mission card within its record limit. This is a separate approval.
