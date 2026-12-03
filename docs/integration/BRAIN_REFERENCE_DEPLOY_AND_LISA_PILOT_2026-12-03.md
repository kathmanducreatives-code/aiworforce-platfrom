# Brain TEST: ATLAS Brain-reference fix deployment + LISA Firecrawl pilot (2026-12-03)

**Status: prepared, NOT deployed, nothing granted or configured.** The owner runs each block on the Mac, after approving it.
Project `jekgwafobrzamoupehnn` only. Production and `launch/hardening` are not involved.
This document supersedes §4 of `HOSTED_ACCEPTANCE_DEPLOY_2026-12-03.md`; its acceptance checklist (§5) still applies.

**Deploy commit: `2be5f2decc8fac353b7dfbdec3d9e19aa55e6790`** on `claude/brain-v2-integration` (the tip adds docs and a read-only SQL file only).

## A. ATLAS Brain-reference fix

| Commit | What |
|---|---|
| `dce8e474` | Shared branch: PR #284 (CI mutation script, a frontend type). No `supabase/` change |
| `56abe272` (ATLAS) | The bare "Company Brain" quoted by the model is the Brain reference **only** when the request itself links it ("matching our Company Brain"); "… and a Company Brain" is not explained away. Genuine unsupported company requirements still block |
| `2be5f2de` | Merge (no conflicts). Keeps the same-turn dependency, dependent research, provider restriction, run-instruction, dashboard V2 and premium chat changes |

**Tests on `2be5f2de`:** edge **10,597 / 0**; frontend Deno **882 / 0** + node **13 / 0** (= ATLAS's 895); `deno check` of the `pilot-chat` and `lead-pipeline` entry points clean; app `tsc` 23 = baseline; `npm run build` OK.

**Bundles** (build stamp ignored):

| Function | vs `5a60866f` | vs `49df27c1` | Deploy |
|---|---|---|---|
| `pilot-chat` | 14 lines (the Brain-reference check) | 176 lines | **Yes** |
| `lead-pipeline` | 14 lines (the Brain-reference check) | 181 lines | **Yes** |
| `orchestrate`, `run-agent` | shared code only | shared code only | No (not managed by `deploy-fn`) |
| `lisa-monitor`, `company-brain-memory`, everything else | unchanged | unchanged | No |

No migration, secret, flag or data change.

### Commands
```bash
cd ~/agentory-brain-test && git fetch origin && git checkout --detach 2be5f2decc8fac353b7dfbdec3d9e19aa55e6790 && git log -1 --format='%H %s' && npm ci
```
**Preflight (read-only).** Note the build that `pilot-chat` and `lead-pipeline` report: that is the rollback target (`5a60866f` if the previous candidate was deployed, otherwise `49df27c1`).
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test diagnose
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
```
**Deploy (after approval):**
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 2be5f2decc8fac353b7dfbdec3d9e19aa55e6790 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```
**Postflight:** `diagnose` shows `2be5f2de` for both; repeat the `atlas-v5 --preflight`; then `scripts/test-env/brain-test ui --discovery` and run §5 of `HOSTED_ACCEPTANCE_DEPLOY_2026-12-03.md` (long and short prompts → mission card, LeadOcean only, blocked only because LeadOcean is not connected, no "Not checked: Company Brain").

**Rollback** (use the build the preflight reported):
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 5a60866f475cab4778e333ee24ec6b9fd46a5009 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test deploy-fn --ref 49df27c1c85405bb297405e0fb9bafd2b76f29a8 --confirm jekgwafobrzamoupehnn pilot-chat lead-pipeline
```

## B. LISA Firecrawl pilot (Northwind only) — independent of A

`lisa-monitor` is unchanged by A; this can proceed before, after or without the ATLAS deploy.
Detailed run and close-out steps: `LISA_FIRECRAWL_PILOT_2026-12-02.md` (Northwind variant).

### B1. Readiness (read-only)
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -f scripts/test-project/brain-test/lisa-pilot-readiness.sql
```
Gives the exact Northwind workspace name, `balance_credits` / `reserved_credits` / `available`, and past grants.
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --postflight
```
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --plans
```
Expect: Fixture Lab passes; Northwind has no `active` plan and no enabled schedule.
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets list --project-ref jekgwafobrzamoupehnn
```
Names only (values are never shown). Expect **no** `LISA_FIRECRAWL_API_KEY` yet, **no** `LISA_V2_SCHEDULE_ENABLED`, `FIRECRAWL_API_KEY`, `APIFY_API_TOKEN` or `LISA_APIFY_API_TOKEN`.

### B2. Credits to 5 (approval: "grant five internal credits")
One guarded, idempotent script covers a zero balance and a partial one. It refuses if the balance is already ≥ 5, if the workspace name does not match, or if it already ran (key `brain-test-northwind-pilot-2026-12-03`). Use the exact name from B1:
```bash
cd ~/agentory-brain-test && AGENTORY_TEST_CONF=$HOME/.config/agentory/brain-test-db.conf scripts/test-env/agentory-test-env run -- psql -w "$TEST_DB_URL" -X -v ON_ERROR_STOP=1 -v ws=b808bdab-224a-4dff-84e1-35273cd2b2d7 -v ws_name='<exact Northwind workspace name>' -v target=5 -f scripts/test-project/brain-test/topup-pilot-credits.sql
```
Re-run B1's SQL: `balance_credits = 5` and one grant row with that key. Undo: delete that row and set the balance back to the value the notice printed.

### B3. Firecrawl configuration (approval: "configure Firecrawl")
1. Create a Firecrawl key named `agentory-lisa-pilot`. In the **Supabase dashboard** → Project `jekgwafobrzamoupehnn` → Edge Functions → Secrets, add `LISA_FIRECRAWL_API_KEY`. Never in chat, a file or the shell history.
2. Northwind-only authorization and the caps (Fixture Lab stays in `LISA_FIXTURE_WORKSPACES` only, so it remains synthetic):
```bash
cd ~/agentory-brain-test && SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s agentory.brain-test.supabase-token -a jekgwafobrzamoupehnn -w)" supabase secrets set --project-ref jekgwafobrzamoupehnn LISA_V2_WORKSPACES="88def1a7-a9b8-4445-9ea1-f42aece359bb,b808bdab-224a-4dff-84e1-35273cd2b2d7" LISA_PROVIDER_WORKSPACES="b808bdab-224a-4dff-84e1-35273cd2b2d7" LISA_RUN_MAX_REQUESTS=12 LISA_RUN_MAX_USD=1.00 LISA_RUN_MAX_CANDIDATES=30
```
   Do **not** set `LISA_V2_SCHEDULE_ENABLED` (recurring monitoring stays off: the schedule endpoint answers 409).
3. Re-run `secrets list` and the Fixture Lab `--postflight`: names present, Fixture Lab still synthetic.

### B4. Plan (no spend)
In Northwind chat, ask LISA for a **one-time** ICP monitoring plan for expansion and funding signals. The planner yields 5 searches (3 expansion, 2 funding), about 20 Firecrawl credits, at most $0.10, inside the 12-request / 30-candidate / $1 caps. Approve the **plan** only. Then:
```bash
cd ~/agentory-brain-test && scripts/test-env/brain-test lisa --workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --plans
```
Expect: approved, `once`, no enabled schedule.

### B5. STOP
"Run once" (5 searches, 5 Agentory credits, real Firecrawl calls) is a separate approval. Close-out and emergency stop: the pilot doc's §Close-out.

## C. Remaining blockers (genuine)
1. Owner approvals: A deploy; B2 credit grant; B3 secrets; B5 live run.
2. A Firecrawl account and key (owner only).
3. This session cannot read Brain TEST (database and function access are denied), so the current balance, plans, secrets and hosted builds are confirmed only by the B1 and preflight commands above.
4. ATLAS LeadOcean pilot: terms and allowance confirmation, the installer run with `--leadocean-terms-confirmed` from `2be5f2de` (after A), and a `search`-scope key in Integrations (`FINAL_DEPLOY_AND_PILOTS_2026-12-03.md` §5.3).

Recurring monitoring, delegation, outreach, enrichment and real-provider execution stay disabled until each is separately approved.
