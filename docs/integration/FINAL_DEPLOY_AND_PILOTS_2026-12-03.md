# Final integration: Brain TEST deployment and Northwind pilots (2026-12-03)

> **Superseded for §§1–4 by `HOSTED_ACCEPTANCE_DEPLOY_2026-12-03.md` (commit `abdeff8f`).** §5 still applies; run the installer from `abdeff8f`.

**Status: prepared, NOT deployed.** The owner runs everything below, on the Mac, after approval.
Project `jekgwafobrzamoupehnn` (Brain TEST). Production and `launch/hardening` are not involved.
This document supersedes the deployment section of `COORDINATED_DEPLOY_ATLAS_EXCLUSIONS_2026-12-03.md` (whose browser checklist still applies; §4 below is the short form).

**Final code commit: `44f59b53` (updated 2026-12-03; previously `f6104d94`, before that `49df27c1`).** It adds the ATLAS card fix `26802c74` and the same-request dependency fix. The branch tip after it adds docs only.

## 1. Contents

| Commit | What |
|---|---|
| `db8f57f4` | Base: the unified app with the premium chat UI (includes `cb1823c1` Northwind readiness and `4847887a` LISA evidence retrieval) |
| `4f3685e8` | The chat signal → ATLAS planning handoff uses the effective exclusions (profile + approved memory, with provenance) |
| `02ef9459` (ATLAS) | Canonical exclusion refs; ORION plan-only routing; run-instruction negation; finding B |
| `0f06ec9d` | **Finding A**: a discovery/sourcing plan is a stage of sourcing, not a writing task |
| `88f505a9` (ATLAS) | **Finding D**: "LeadOcean only" selects `leadocean_only`, hashed in the contract, bound to plan and approval |
| `8552b0f6` (ATLAS) | ATLAS handoff doc |
| `0f5f34a8` | Finding A: the owner's acceptance wordings, verbatim |
| `49df27c1` | Finding D: Q1i, proving no fallback |
| `26802c74` (ATLAS) | Mission card: the planning-only note sits above the discovery panel it points to; the closed panel reads "Open the discovery plan" instead of a fixed "Apify / LeadOcean"; `providerOnlyCue` reads pasted Unicode hyphens in "LeadOcean‑only" |
| `f6104d94` | Merge of `26802c74` (no conflicts) |
| `44f59b53` | **Same-request dependency**: the hosted diagnostic (`part2` → prior_result "companies found in part1", `referent_unresolved`, `no_prior_results`) is now `depends_on: [part1]`; research of what the same request sources is a qualification stage of the discovery. Genuine back-references, the provider restriction and the spend gates are unchanged |

All merges were normal merges, with no conflicts and no history rewrite.

## 2. Verification

On `44f59b53`: edge functions **10,583 / 0** (8 new tests in `sameRequestDependency.test.ts`; each fix reverted alone fails 6 or 3 of them), frontend Deno **873 / 0**, `deno check` clean on the three changed files. Bundles `f6104d94` → `44f59b53`: only `pilot-chat` changes. Deploy set unchanged.

On `f6104d94`: edge functions **10,575 / 0**, frontend Deno **873 / 0**, node .cjs **13 / 0**, tsc 23 = baseline, `npm run build` OK. Bundles `49df27c1` → `f6104d94`: the only change is one line of `providerOnlyCue`, in `pilot-chat`, `lead-pipeline`, `orchestrate`, `run-agent`. The deploy set is unchanged (`orchestrate` and `run-agent` are not managed by `deploy-fn`; see §3).

The earlier results on `49df27c1` follow.


| Check | Result |
|---|---|
| Edge functions | **10,574 passed / 0 failed** |
| Frontend (Deno) | **872 passed / 0 failed** (the same command gives 867 on the ATLAS branch alone; ATLAS's reported 880 used a different invocation) |
| Frontend (node .cjs) | 13 / 0 |
| `npm run build` | OK |
| `tsc` (app) | 23 errors, **the unchanged baseline** (not resolved) |
| eslint, all `.ts`/`.tsx` changed since `db8f57f4` | 27 issues before and after, all pre-existing (not resolved); the changed `StrategyDiscoveryPanel.tsx` is clean |

**Finding A:** every owner wording routes as required (`workforce/orionR12Routing.test.ts`). Disabling the fix makes 5 tests fail.

| Wording | Result |
|---|---|
| "Find 5 manufacturing companies. Prepare the discovery plan first." | ATLAS mission |
| "Find 5 companies. Prepare a discovery plan using LeadOcean only. Do not execute it yet." | ATLAS mission, no execution |
| "Create a sourcing plan, but don't run it." | ATLAS mission, for both the [compose] and [source, compose] readings |
| The ATLAS handoff's verbatim test | ATLAS mission |
| "Find companies and write personalized outreach emails." | Keeps the content objective |
| "Explain which capabilities are disabled. Do not execute anything." | ORION conversation, for every reading |
| Research-only + "do not run" | Unchanged (never a mission) |

No case depends on an @ATLAS mention.

**Handoff exclusions:** all 4 `planningHandoffExclusions` tests pass with no temporary patch.

**Finding D** (`leadPipeline/integratedAcceptance.test.ts`):
- Q1e: on Auto, the request selects `leadocean_only`. The constraint `{leadocean, "LeadOcean only"}` is in the contract, and planning makes 0 provider calls.
- Q1f: Apify is refused with 409 `provider_constraint`, at both plan and run. Dropping the restriction changes the plan hash. A run is governed by the signed contract, so a prior approval cannot authorize a changed constraint.
- Q1g: LeadOcean unavailable → the plan is blocked.
- **Q1i (new):** with LeadOcean unavailable and Apify enabled, the plan is held to the forced strategy and blocked ("the requested strategy leadocean_only cannot run"). It is never re-chosen, and there is no token.
- With the constraint code removed, Q1e, Q1f and Q1i fail.

**Exclusions** (ATLAS tests, real canonical builder):
- Fixture Lab: all five profile disqualifiers reach ATLAS with "profile" provenance (Consumer retail and Cryptocurrency as industries; Consumer-only businesses, Sole traders and Recruitment agencies as company types).
- Kestrel's exclusion check is never "not applicable".
- Northwind: Consumer retail comes from the profile and Crypto from approved memory `mem-…`.
- Fixture Lab stays synthetic-only (lead-pipeline refuses runs there).

## 3. Functions on the host

Every bundle at `49df27c1` was compared with the deployed one, ignoring the build stamp:

| Function | Deployed from | Changed | Deploy |
|---|---|---|---|
| `pilot-chat` | `7a2648cb` | evidence join, Northwind readiness, exclusion refs, handoff, ORION plan routing, finding A | **Yes** |
| `lead-pipeline` | `cc292449` | finding B, run-instruction negation, finding D (75 lines) | **Yes** |
| `company-brain-memory` | `cc292449` | the exclusion read only (9 lines); visible only in the `atlas_contract` field of its context read, which the UI does not use | Optional (recommended, for consistent diagnostics) |
| `agent-collaboration`, `orchestrate`, `run-agent` | older bundles, not managed by `deploy-fn` | shared code only | No: unchanged policy from earlier releases |
| everything else | — | no | No |

No migration, secret or data change.

## 4. Deployment (owner)

Stop the running app, then:
```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach 44f59b53d85f26d0eb57e84ca51171f74cfddd78 && git log -1 --format='%H %s' && npm ci
```
**Read-only preflight:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
Expect READY and passed. Note the `execution credits: b808bdab-…=N` line.

**Deploy (after approval).** Add `company-brain-memory` to the command if you take the optional one:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 44f59b53d85f26d0eb57e84ca51171f74cfddd78 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```
**Postflight:** repeat both preflight commands, with the same results. Then:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --discovery
```

**Rollback:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 7a2648cbadc9e05e70e628f1294cca54639b9db1 --confirm jekgwafobrzamoupehnn pilot-chat
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref cc292449b0ff6b4c2bea1d47120ef78cd27e0038 --confirm jekgwafobrzamoupehnn lead-pipeline company-brain-memory
```
Then put the frontend back on `7a2648cb` (`git checkout --detach 7a2648cb… && npm ci`).

**Hosted browser acceptance (short; no approvals, no live calls):**
1. **Fixture Lab:**
   - LISA analysis of Kestrel lists all 3 evidence URLs as "(synthetic fixture)", and the card shows the fixture-confidence wording.
   - "@ATLAS qualify Kestrel" lists the 5 profile exclusions. Size and decision-maker are unknown, the result is "Not qualified yet", and it is planning only.
   - Asking ATLAS to run discovery is refused.
2. **Northwind:**
   - "Find 5 US manufacturing companies matching our Company Brain. Prepare the discovery plan first." → the ATLAS mission card, not a draft.
   - "… Prepare a discovery plan using LeadOcean only. Do not execute it yet." → the card shows "LeadOcean only · chosen from your request", Apify $0, Consumer retail (workspace rule) and Crypto (approved memory) excluded, and approval required. Do not approve.
   - Choosing Apify on that card is refused.
   - **The long prompt, in a NEW conversation:** "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first." → the ATLAS mission card, not "I don't have an earlier result to point back to". Then `scripts/test-project/brain-test/compare-routing-turns.sql`: the turn's `route` is `lead_mission`, `references` is empty, no `no_prior_results`.
   - **History still asks:** in a new conversation, "Research these companies for hiring activity." → "I don't have an earlier result to point back to — which company do you mean?".
3. **Premium UI:** check the agent selector routing, card and approval buttons, composer, and the LISA, ORION and LYRA cards.
4. **LISA plan labelling:** a Northwind LISA plan is labelled as needing the LISA key and allowlist, not "fixture mode".

## 5. Northwind pilots (prepared; each step needs its own approval)

The feature freeze applies. Recurring monitoring, delegation, enrichment and outreach stay off throughout.

### 5.1 Credits (LISA uses 5; LeadOcean uses none)
Read the balance from the preflight line above.
- **N ≥ 5:** nothing to do.
- **N = 0, and Northwind never received the 2026-11-28 grant:** grant 5 with the original guarded script.
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v ws=b808bdab-224a-4dff-84e1-35273cd2b2d7 -v ws_name='<exact Northwind workspace name>' -v amount=5 -f scripts/test-project/brain-test/grant-test-credits.sql
```
- **The grant script prints "already granted", or N is 1–4:** use `topup-pilot-credits.sql` with `-v target=5`, in the same form. It is guarded and idempotent, and refuses at N ≥ 5.

### 5.2 LISA Firecrawl pilot (Northwind only)
Detailed steps N3–N5 are in `LISA_FIRECRAWL_PILOT_2026-12-02.md`, Northwind variant.
1. Firecrawl account and key `agentory-lisa-pilot`. In the **Supabase dashboard** → Edge Functions → Secrets, add `LISA_FIRECRAWL_API_KEY`. Never paste it in chat, a file or the shell.
2. Scope and caps (one command):
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES="88def1a7-a9b8-4445-9ea1-f42aece359bb,b808bdab-224a-4dff-84e1-35273cd2b2d7" LISA_PROVIDER_WORKSPACES="b808bdab-224a-4dff-84e1-35273cd2b2d7" LISA_RUN_MAX_REQUESTS=12 LISA_RUN_MAX_USD=1.00 LISA_RUN_MAX_CANDIDATES=30
```
   - `LISA_FIXTURE_WORKSPACES` stays the Fixture Lab only.
   - There is no `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN` or `LISA_V2_SCHEDULE_ENABLED`.
3. In Northwind, draft a one-time ICP plan for expansion and funding (the planner yields 5 searches: 3 expansion and 2 funding, about 20 Firecrawl credits, at most $0.10). Approve the **plan** only.
4. Check `brain-test lisa --workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --plans`: approved, `once`, no enabled schedule.
5. **STOP.** The live "Run once" (5 searches, 5 Agentory credits) is a separate approval.

Close-out and emergency stop: §Close-out of the pilot doc.

### 5.3 ATLAS LeadOcean pilot (Northwind only, at most 10 records)
**The ATLAS figures are provisional:** a 1,000-record one-off Free allowance, $0 for this pilot, and HTTP 402 when the allowance is spent. On the pilot day, confirm both of these yourself:
- the current terms (`leadocean.io/pricing`, `/legal/terms`);
- the account's own allowance, through the free **Verify** call in step 3, which reads `GET /v1/usage`.

1. **Terms flag.** This re-runs the guarded ATLAS installer, which backs up first, applies only missing migrations, and refuses if Apify or Apollo keys or LISA schedules exist. A LISA Firecrawl key does **not** block it.
   - It re-deploys `lead-pipeline` and `provider-connections` **from the checked-out commit**, so run it from `abdeff8f`, after the deployment:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn --leadocean-terms-confirmed
```
2. **Key:** create a LeadOcean API key with the **`search` scope only** (no `enrich`).
3. **Connect:** run `VITE_PROVIDER_DISCOVERY=true scripts/test-env/brain-test ui --discovery`, then go to Settings → Integrations → LeadOcean → Connect, paste the key there only, and click **Verify**. Verify is free and shows the remaining allowance. If it is below 10, stop.
4. **Plan:** in Northwind chat, ask "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet."
   - Expect the card to show: LeadOcean only (from your request), up to 10 records, Apify $0, Consumer retail and Crypto excluded, enrichment and phones off.
5. **STOP.** "Approve up to 10 LeadOcean records" is the paid step and needs your approval. It is bound to the plan hash and the signed token. Results are "needs verification", with contacts limited to name and title.
