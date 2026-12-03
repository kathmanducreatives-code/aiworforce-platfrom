# Brain TEST deployment: hosted acceptance fixes (2026-12-03)

**Status: prepared, NOT deployed.** The owner runs everything below on the Mac, after approving it.
Project `jekgwafobrzamoupehnn` (Brain TEST) only. Production and `launch/hardening` are not involved.
This document supersedes §§1–4 of `FINAL_DEPLOY_AND_PILOTS_2026-12-03.md`. Its §5 (pilots) still applies, from this commit.

**Final commit: `5a60866f475cab4778e333ee24ec6b9fd46a5009`** (merge of `abdeff8f` with the shared branch, which adds the owner-merged premium dashboard V2, PR #283: frontend only, plus an optional `BRAIN_TEST_UI_PORT` for `brain-test ui`). Shared branch: `claude/brain-v2-integration` (fast-forwarded from `8845e64a`; the tip adds docs only).
**Currently deployed (per owner): `49df27c1`** for `pilot-chat` and `lead-pipeline`.

## 1. What changes since 49df27c1

| Commit | What |
|---|---|
| `26802c74` (ATLAS) | Mission card: the planning-only note sits above the discovery panel; the closed panel reads "Open the discovery plan"; "LeadOcean‑only" with pasted Unicode hyphens is the restriction |
| `44f59b53` | **Same-turn dependency:** `part2 → prior_result "companies found in part1"` becomes `depends_on: [part1]`, so there is no `referent_unresolved` / `no_prior_results`. Research of what the same request sources is a qualification stage of that discovery |
| `f9ce0e3e` (ATLAS) | **Hosted 422 not_approvable:** a provider restriction ("LeadOcean-only") and a run instruction ("Planning only", "Do not execute it yet") are recorded as such, never as uncheckable company requirements |
| `abdeff8f` | Dependent research keeps ORION's plan-only exception; combined acceptance tests for both hosted prompts |
| `5a60866f` | Merge with `claude/brain-v2-integration` (PR #283, premium dashboard V2; no `supabase/` file). No conflicts |

## 2. Verification on `abdeff8f`

| Check | Result |
|---|---|
| Edge functions | **10,593 passed / 0 failed** |
| Frontend (Deno) | **873 / 0** |
| Frontend (node .cjs) | 13 / 0 |
| `deno check` | `pilot-chat`, `lead-pipeline` entry points and the 7 changed shared files: clean |
| `tsc` (app) | 23 = baseline |
| `npm run build` | OK |

**Both hosted prompts, end to end (offline, recorded model readings shaped like the hosted ones):**
- **Long:** "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet."
- **Short:** "Create a LeadOcean-only discovery plan for 5 US manufacturing companies with 10–200 employees. Planning only."

| Expected | Evidence |
|---|---|
| ATLAS mission card, no previous-result question (new conversation) | `sameRequestDependency.test.ts`: both prompts, 6 readings including the hosted `part2` reference → `lead_mission` |
| "Open the discovery plan" toggle | `oneExecutionPath.test.ts` |
| LeadOcean only enforced, Apify $0, no fallback | Q3a, Q4a (`strategy=leadocean_only`, `selectedBy=request`); Q1f (Apify choice → 409); Q1i, Q3b, Q4b |
| Planning words are not company attributes | Q3a, Q4a: recorded as `provider_constraint` / `execution_instruction` / `brain_reference`; no "Not checked" requirement |
| Genuine unsupported mandatory requirements still block | Q3c, Q4c ("owned by their founders" → `not_approvable`, naming only that) |
| Company Brain exclusions effective | Q4a: Consumer retail (profile) and Crypto (approved memory) |
| No execution without a signed approval | every plan returns an approval token and calls nothing; Q1e, Q1f |
| **LeadOcean not connected (Brain TEST today):** blocked by provider availability, not semantics | Q4b, both prompts: `blocked`, "the requested strategy leadocean_only cannot run: leadocean …", no `not_approvable`, no token, 0 calls |

Q4a–c fail on `44f59b53` (before the ATLAS fix) and pass now.

On the merge `5a60866f`: frontend Deno **882 / 0** (with the dashboard tests), node 13 / 0, tsc 23 = baseline, build OK, the 49 hosted-acceptance edge tests pass. The `pilot-chat` and `lead-pipeline` bundles are **identical** to `abdeff8f`'s.

## 3. Deploy set (`5a60866f` bundles compared with 49df27c1, build stamp ignored)

| Function | Changed | Deploy |
|---|---|---|
| `pilot-chat` | yes (parser, router, ORION routing, contract classes) | **Yes** |
| `lead-pipeline` | yes (contract interpretation, provider/run classes, hyphen) | **Yes** |
| `orchestrate`, `run-agent` | shared code only; not managed by `deploy-fn`, already on older bundles | No |
| `company-brain-memory` and all others | no | No |
| **Local frontend** | mission card copy and panel toggle; the premium dashboard V2 (#283) | Yes: check out the commit and run `npm ci` |

There is no migration, secret, flag or data change.

## 4. Commands (owner, on the Mac)

**Checkout** (stop the running UI first):
```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach 5a60866f475cab4778e333ee24ec6b9fd46a5009 && git log -1 --format='%H %s' && npm ci
```
**Preflight (read-only):**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
Confirm that `pilot-chat` and `lead-pipeline` report build `49df27c1`. If they report anything else, stop: the rollback below would then be wrong.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
Expect READY and passed. Note the `execution credits: b808bdab-…=N` line.

**Deploy (after approval; guarded: refuses without the exact project ref):**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 5a60866f475cab4778e333ee24ec6b9fd46a5009 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```
**Post-deployment verification:**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
`pilot-chat` and `lead-pipeline` should report `5a60866f`; everything else is unchanged. Then repeat the `atlas-v5 --preflight` and `lisa --postflight` commands, with the same results, and start the UI:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test ui --discovery
```
**Rollback (to the deployed 49df27c1):**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 49df27c1c85405bb297405e0fb9bafd2b76f29a8 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```
```bash
cd ~/agentory-brain-test && git checkout --detach 49df27c1c85405bb297405e0fb9bafd2b76f29a8 && npm ci
```

## 5. Hosted acceptance (short; no approvals, no provider calls)

Northwind, each prompt in a **new** conversation:
1. **Long prompt** → ATLAS mission card. Not "I don't have an earlier result to point back to", and not ORION text.
2. **Short prompt** → ATLAS mission card.
3. On each card:
   - The "Planning only" note sits above "Open the discovery plan · provider, limits and approval".
   - Opening the plan shows **LeadOcean only · chosen from your request**, blocked because LeadOcean is not connected. There is no "Not checked: LeadOcean-only / Planning only" and no `not_approvable`.
   - Apify $0, nothing to approve.
4. Exclusions listed: Consumer retail (Company Brain profile) and Crypto (approved memory).
5. **History still asks:** in a new conversation, "Research these companies for hiring activity." → "I don't have an earlier result to point back to — which company do you mean?".
6. **Routing record:** `scripts/test-project/brain-test/compare-routing-turns.sql` shows the two prompts with `route = lead_mission`, empty `references`, no `no_prior_results`.
7. **Fixture Lab:** "@ATLAS qualify Kestrel" still lists the profile exclusions and stays planning only.

## 6. After acceptance (each step its own approval; `FINAL_DEPLOY_AND_PILOTS_2026-12-03.md` §5)
1. Northwind internal credits: 5 (§5.1; guarded scripts).
2. LISA Firecrawl configuration (§5.2): key in the Supabase dashboard only; caps 12 requests / 30 candidates / $1. Stop before "Run once".
3. ATLAS LeadOcean (§5.3): confirm terms and allowance; run the installer **from `5a60866f`**; `search`-scope key in Integrations only; Verify. Stop before "Approve up to 10 LeadOcean records".
4. Approved real-provider pilots, then evaluate the real signals and leads.

Recurring monitoring, delegation, outreach, enrichment and real-provider execution stay disabled until each is separately approved.
