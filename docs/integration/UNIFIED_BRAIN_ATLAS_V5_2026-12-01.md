# Unified Agentory Brain V2, LISA and ATLAS V5: integration report (2026-12-01)

**Branch:** `integration/unified-brain-atlas-v5`, created from the shared Company Brain branch head `76da2f30` (`claude/brain-v2-integration`). ATLAS PR #282 (`1e6df6db`) is already an ancestor, so it is not merged again.

**Status:** local code integration and local tests are done. Nothing is installed on Brain TEST, nothing is merged into `launch/hardening`, and no real provider has been called.

## 1. Local commits reconciled

| Local commit | Result | Why |
|---|---|---|
| `ab6c16d9` a person's own Brain exclusion applies; agent memories still need approval | applied → `8998cb48` | |
| `12e2a613` reviewed industry aliases (cryptocurrency = crypto) | applied → `741f27c6` | |
| `1ac57c12` LeadOcean-only profile tests | applied → `aadfdf25` | |
| `096e42bd` corrected LeadOcean-only installer | applied → `f3464d12`, then reworked in `86c62187` | one comment conflict (header): kept the shared branch's `lisa` and `workspaces` commands |
| `79868347` dashboard "conversation context was missing" | **skipped** | the shared branch already fixes it its own way (`sendAgentCommand` starts a conversation) |
| `637baa18` workflow defaults from the Brain's target customer | **skipped** | already fixed on the shared branch (`brainTargetingDefaults.ts`); one test repointed (`1457f770`) |
| `f7a0f0d1` ATLAS reads the canonical Brain (target_customer) | applied → `aeca6699` | |
| `9ac7cecd` open requests inherit the Brain ICP; one approval, one budget | applied → `610a574c` | |
| `d1e14ae9` installer backs up workspace DATA; requires Vault | applied → `54f5b9df` | |
| `875fb175` guarded test-only credit grant (prepared, not applied) | applied → `a13ba8c9` | |
| `66470e4a` local integrated ATLAS backend | applied → `5acfd085` | |
| `50fa51c2`, `45d57f45` (PR #281) | not needed | the shared branch has the identical clock pin (`14a265e4`) |

## 2. New work on the unified branch

| Commit | What |
|---|---|
| `fe44b66b` | **ATLAS-side handoff consumer.** `lead-pipeline` takes `signal_id` only. It loads the canonical row in the caller's workspace and rebuilds `SignalAtlasHandoffV1` with the shared builder. The signal id and fixture flag are bound into the plan hash. **Execution boundary:** a fixture signal, a synthetic-only workspace, or a `.example`/`.test`/`.invalid` company → `409 execution/synthetic_dry_run` before any provider is called. Real signals are recorded on the run plan. **One exclusion matcher:** `signalHandoff.exclusionMatch` and the ATLAS turn's qualification check now use `exclusionPhrase.ts` (whole words plus reviewed aliases) instead of substring matching. CI hygiene on shared code (no behaviour change). |
| `86c62187` | **Installer rework** (§5). |
| `9a6a6913` | **The Brain's size is the Brain's.** A range the model filled (often copied from the Brain it was shown) no longer outranks the Brain or reads as "inferred"; numbers in the user's own words stay theirs. `company_brain_policy` gets a label. Multiword industries stay one phrase. |
| `3b577adb` | **One execution path.** While the discovery panel is on a mission card, the legacy Start (orchestrate, outside the plan) is withdrawn and the card says "Planning only". **Opt-in live interpretation** for the local backend (capped, off by default). |

## 3. Shared interface compatibility

- `SignalAtlasHandoffV1` is unchanged. ATLAS consumes it by `signal_id`; the client never sends handoff content.
- `ContractBrainInput.excluded_industries_memory` (ATLAS V5) is unchanged. Brain still owns the G1 loader change.
- One exclusion policy: `supabase/functions/_shared/exclusionPhrase.ts`, `phrase-v1` plus `INDUSTRY_WORD_ALIASES`.
- New deployment variable: `ATLAS_SYNTHETIC_ONLY_WORKSPACES`. `LISA_FIXTURE_WORKSPACES` is read too, never written.

## 4. LeadOcean: capability and readiness

**What ATLAS uses** (from `providers.ts` / `strategy.ts`, not invented):
- `leadocean.people_search`: decision-makers by roles or seniority, HQ/person geography, employee range, industry from a **closed list of 534 labels**, known companies, excluded types.
- `leadocean.people_by_domain`: people at named company domains.

**Not used by the planner:** company search and contact enrichment are listed in the registry but no plan step uses them.

**Billing:** one credit per record returned, capped by the approved record limit.

**Evidence:** LeadOcean *claims* and proves nothing. The recorded verdict is that HQ is wrong for about 29% of companies and headcount is understated. LeadOcean-only results therefore stay "needs verification" on HQ, size and hiring unless other evidence closes them. A non-label industry (for example "industrial distribution") is **not sent**; it's checked on each returned company, so searches are broad.

**Mock-tested locally** (`integratedAcceptance.test.ts`, mocked LeadOcean HTTP):

| Area | Tests |
|---|---|
| Discovery and normalization | A, E |
| De-duplication: one company, one lead | H |
| Memory exclusion screening | C |
| Qualification and evidence status | D |
| Record limits and approval safeguards | M, G |
| Lead Library persistence (in-memory tables with the real unique keys) | |
| Zero Apify calls, no fallback | E, M |

**Smallest useful real pilot (for later approval):**
- **Where:** Northwind (`b808bdab-…`), LeadOcean only.
- **What:** the ICP from the Brain (Manufacturing / Distribution, United States, 10–200), seniority owner / founder / C-suite.
- **Limits:** 10 records maximum.
- **Prerequisites:** the owner's commercial-terms confirmation, a stored workspace key and one signed plan approval.
- **Expected:** up to 10 records; leads "needs verification" for HQ, size and hiring unless corroborated.

## 5. Installer (`scripts/test-project/brain-test/install-atlas-v5.sh`)

**Modes:**
- **plan** (offline, the default);
- **`--preflight`** (read-only hosted);
- **`--execute --confirm jekgwafobrzamoupehnn`** (guarded).

**Workspaces:**
- `--discovery-workspace` (Northwind): LeadOcean only.
- `--synthetic-workspace` (LISA Fixture Lab): `ATLAS_SYNTHETIC_ONLY_WORKSPACES`, no provider flag.
- The same workspace for both roles is refused.

**Flags:** `=true`. Apify, Apollo, company search, phones, signals enrichment, evidence cache and `LISA_V2_SCHEDULE_ENABLED` are refused if present. `LISA_*` is never written. An active LISA/monitoring/discovery cron job refuses the install.

**Migrations:** only the missing ones, detected by their own objects. A partially installed one stops the install, and reruns never apply anything twice.

**Backup:**
- covers secret names, the public schema, and the **data** of `workspaces`, `workspace_members`, the Brain, memory and revisions, signals, scan runs, monitoring plans, accounts, contacts, leads, task plans, outreach drafts and credits;
- verified row-for-row against live counts before any change;
- protected records are re-counted after the install.

**Other:** Docker-free. Production, ATLAS TEST and AgriDrone refs are refused.

**Offline self-test:** `scripts/test-project/brain-test/install-atlas-v5.selftest.sh`, 34 of 34 pass.

## 6. Migration and function requirements

**Migrations** (applied only if missing): `20261027120000_provider_connections`, `20261031120000_lead_pipeline_checkpoints`, `20261108120000_lead_pipeline_one_lead_per_company`. The unified work adds no new migration.

**Functions:** `lead-pipeline` and `provider-connections`, built from the commit above (Docker-free bundles). pilot-chat is **not** deployed by this installer; the Company Brain session owns that.

## 7. Acceptance matrix (30)

The 16-section specification wasn't available to this session. These 30 are the G2/G3, memory-exclusion and approval-execution lists from the ATLAS V5 brief.

**Status levels:**
- **I:** implemented.
- **L:** locally tested (offline, real handler).
- **HF:** hosted fixture tested.
- **HR:** hosted real-data tested.

No test is HF or HR yet: ATLAS isn't installed on Brain TEST.

| # | Test | Evidence | Status |
|---|---|---|---|
| 1 | Explicit request, no Brain defaults | sim `v5-provenance-request-only` | I, L |
| 2 | Supplemented by Brain defaults | sim `v5-provenance-brain-defaults`; integrated A | I, L |
| 3 | Supplemented by approved memories | sim `v5-memory-exclusion`; integrated C | I, L |
| 4 | Request conflicts with memory | sim `v5-memory-conflict`; `workspaceExclusions` CONFLICT | I, L |
| 5 | Flexible with visible provenance | sim `v5-flexible-memory-kept` | I, L |
| 6 | Apify-only: zero LeadOcean | sim `v5-apify-only` (on Brain TEST, Apify is refused by profile) | I, L |
| 7 | LeadOcean-only: zero Apify | sim `v5-leadocean-only`; integrated E, M | I, L |
| 8 | Both, distinct budgets | sim `v5-both-providers` (not applicable on Brain TEST) | I, L |
| 9 | Auto, explained | sim `v5-auto-total-budget` | I, L |
| 10 | Budget too low | sim `v5-budget-too-low` | I, L |
| 11 | Provider changed after approval | sim `v5-changed-provider` | I, L |
| 12 | Budget changed after approval | sim `v5-changed-budget` | I, L |
| 13 | Consequential change needs re-approval | sim `v5-brain-changed-after-approval`; integrated G, N3 | I, L |
| 14 | Approved industry exclusion | integrated C; sim `v5-memory-exclusion` | I, L |
| 15 | Multiple exclusions | sim `v5-memory-exclusion` (crypto, oil) | I, L |
| 16 | Whole-word matching | `workspaceExclusions` MATCH | I, L |
| 17 | Multiword industry | MATCH; integrated P2 | I, L |
| 18 | No substring false positives | MATCH (oil/toilet, ai/retail); sim (Porcelain Works kept) | I, L |
| 19 | Duplicate exclusion, different sources | DEDUPE; sim `v5-memory-duplicate-sources`; integrated C | I, L |
| 20 | Request conflicts with approved memory | as #4 | I, L |
| 21 | Legacy discovery respects exclusions | `workspaceExclusions` LEGACY | I, L |
| 22 | Valid approval | every completed scenario | I, L |
| 23 | Stale approval | sim `v5-changed-*` (`plan_changed`) | I, L |
| 24 | Expired approval | sim `v5-expired-approval`; checked in the browser | I, L |
| 25 | Duplicate execution | sim `v5-duplicate-execution` (no second purchase) | I, L |
| 26 | Changed workspace | sim "Another workspace" (403); token `approval_other_workspace` | I, L |
| 27 | Changed provider | as #11 | I, L |
| 28 | Changed spending limit | as #12 | I, L |
| 29 | Correct 409 handling | stage and code on every response; frontend `runStateOf` | I, L |
| 30 | UI accurate when approval succeeds but execution fails | `runStateOf` (`execution_failed`/`refused`); integrated N2; checked in the browser | I, L |

**Signal handoff (Kestrel, canonical row by id), integrated N1–N6, I and L:**
- ids are bound to the workspace;
- three evidence rows and five contributions are carried;
- the fixture is refused at execution with zero provider calls;
- fixture status can't be stripped;
- another workspace's signal isn't found;
- a synthetic-only workspace never runs;
- real signals are recorded on the run;
- fictional domains run as a dry run only.

**Test totals on the unified branch:**
- edge: 10,489 passed, 0 failed;
- frontend: 848 passed;
- installer self-test: 34 of 34;
- lint and type ratchets: at or below baseline.

## 8. Commands

```bash
# Integrated app (Brain TEST frontend + local ATLAS backend; recorded readings, no model call)
/Users/prasidha/Projects/agentory-unified/scripts/test-env/brain-test ui --atlas-local
# …with live reading of any request (opt-in; your key in ATLAS_LOCAL_OPENAI_KEY; capped)
/Users/prasidha/Projects/agentory-unified/scripts/test-env/brain-test ui --atlas-local --live-interpretation
# Installer: plan, read-only preflight, then (after approval) install
/Users/prasidha/Projects/agentory-unified/scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --preflight
/Users/prasidha/Projects/agentory-unified/scripts/test-project/brain-test/install-atlas-v5.selftest.sh
```

The app is at **http://localhost:8088**, and you sign in to Brain TEST yourself.

## 9. Read-only hosted preflight: READY (2026-12-01, re-run after the pooler recovered)

The environment tool enforced read-only (a probe write was refused). Secret values were never read.

| Item | Result |
|---|---|
| Project | `jekgwafobrzamoupehnn`, PostgreSQL 17.12 |
| Northwind (`b808bdab-…`) | 1 member (owner/admin), 0 signals, 1 Brain row, 1 approved memory |
| LISA Fixture Lab (`88def1a7-…`) | 1 member (owner/admin), 1 signal (fixture: Kestrel), 1 Brain row, 0 approved memories |
| Migrations | all three ATLAS migrations **missing** (none partial) |
| Workspace provisioning fix (`20261129130000`) | installed |
| Functions | `generate-company-brain-draft` v6, `lisa-monitor` v7, `setup-company-brain` v6, `company-brain-memory` v6, `daily-brief` v6, `run-radar-scan` v9, `pilot-chat` v9, `run-monitoring-scan` v9. **No `lead-pipeline` or `provider-connections` yet.** |
| ATLAS secret names | none set |
| LISA secret names | `LISA_FIXTURE_MODE`, `LISA_FIXTURE_WORKSPACES`, `LISA_V2_ENABLED`, `LISA_V2_WORKSPACES`, all kept |
| Model and limit secret names | `OPENAI_API_KEY`, `MODEL_SPEND_CEILING_USD` |
| Forbidden secrets (Apify, Apollo, …) | none |
| Active LISA/monitoring/discovery cron jobs | 0 |
| Execution credits for both workspaces | **none**. ATLAS discovery spends under its own plan approval and provider ledger, not these credits; the prepared, unapplied test-credit grant (`a13ba8c9`) is a separate decision. |
| Backup readiness | pg_dump 17.11, server 17.12 (same major version), 18 GiB free |

**What the install would do:** apply the three missing migrations, deploy `lead-pipeline` and `provider-connections`, and set the ATLAS flags. **Nothing has been installed.**

## 10. Remaining blockers

1. **Preflight: READY.** The installation is waiting only on your approval.
2. **The Company Brain session** must agree to bring `integration/unified-brain-atlas-v5` into `claude/brain-v2-integration`. It owns the Brain TEST tooling, plus the G1 loader change (`excluded_industries_memory`).
3. **LeadOcean decisions for you:**
   - commercial-terms confirmation;
   - a workspace key;
   - whether a non-label industry should be searched by company keyword. Today it's checked after discovery, so searches are broad.
4. **Hosted UI acceptance** needs you to sign in to Brain TEST at http://localhost:8088. I can't enter credentials.
5. **The 16-section specification** wasn't available to this session. The 30-test matrix above is built from the ATLAS V5 brief.

## 11. Hosted installation approval request

When the preflight reports READY, the installation is one guarded command. It installs the missing migrations from the list above, deploys `lead-pipeline` and `provider-connections`, and sets the ATLAS flags:
- **Northwind:** LeadOcean planning; a real run still needs your terms confirmation, a key and a plan approval.
- **LISA Fixture Lab:** synthetic only.
- Apify and Apollo stay off.

It first takes a verified data backup and keeps LISA's flags and records unchanged:

```bash
/Users/prasidha/Projects/agentory-unified/scripts/test-env/brain-test atlas-v5 --discovery-workspace b808bdab-224a-4dff-84e1-35273cd2b2d7 --synthetic-workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
```

## 12. Hosted installation: DONE (owner-approved, 2026-12-01 15:59 UTC)

- **Backup:** verified (15 tables, row counts matched). A private copy is at `~/agentory-backups/brain-test-atlas-v5-2026-12-01/` (mode 0700).
  - `company_brain_memory` has circular foreign keys, so a data-only restore needs `SET session_replication_role = replica` for the session.
- **Applied:** the three migrations (listed in `applied.txt`).
- **Deployed:** `lead-pipeline` v2 and `provider-connections` v2.
- **Protected records re-counted after the install, unchanged:**

| Table | Rows |
|---|---|
| workspaces | 5 |
| memberships | 5 |
| Brain | 5 |
| memory | 1 |
| revisions | 20 |
| signals | 1 |
| scan runs | 1 |
| monitoring plans | 3 |

**Post-install read-only preflight:**
- all migrations installed;
- the ATLAS flags `AGENTORY_MISSION_CONTRACT_V4`, `ATLAS_SYNTHETIC_ONLY_WORKSPACES`, `LEAD_PIPELINE_ENABLED`, `LEAD_PIPELINE_WORKSPACES`, `PROVIDER_DISCOVERY_ENABLED`, `PROVIDER_DISCOVERY_WORKSPACES` and `PROVIDER_LEADOCEAN_ENABLED` are set;
- the four LISA flags are kept;
- no forbidden secrets and no cron jobs;
- `lead-pipeline` answers 401 without auth and with the publishable key alone.

**Not deployed:** pilot-chat; the Company Brain session owns it. Other functions' version numbers went up only because Supabase restarted them after the secrets were set.

## 13. Activation round (2026-12-01, after the install)

| Item | Root cause | Change | Evidence |
|---|---|---|---|
| "isn't switched on" for sourcing | The card's Start sends the confirmed request to orchestrate; `AGENTORY_DELEGATION_ENABLED=false` refuses it. | Approval-gated runs go through the card's embedded discovery plan (`lead-pipeline`), which withdraws Start (`3b577adb`). The preview is saved under ATLAS, planning only (`74f12d21`). **Delegation stays off.** | `atlasDiscoveryActivation.test.ts` (delegation OFF: ATLAS card, nothing delegated; a forged Start is still refused) |
| Exclusions "met" without evidence | `atlasView` carried memory exclusions only; `assessQualification` marked "met" whenever nothing matched. | `exclusion_refs` with provenance; `atlasExclusionScreen.ts` with five outcomes and the shared matcher (`1ed06792`) | `atlasExclusionScreen.test.ts` (6) |
| Raw pipes and underscores in chat | The chat Markdown subset had no tables or italics. | Tables and word-bounded italics (`ecdbdc07`) | `miniMarkdownTables.test.ts` |
| Conflicting plan-card states | The legacy spend line and provider panel sat beside the plan. | One spend statement and no competing panel while the plan owns execution (`ecdbdc07`) | `oneExecutionPath.test.ts` |
| Dashboard context and defaults | Already fixed on the shared branch | None needed | `dashboardWorkflowEntry.test.ts` |
| First Northwind request | — | End to end with mocked LeadOcean (`a53abb20`) | integrated Q1/Q2 |

**ATLAS execution authorization, independent of delegation.** Only `lead-pipeline` (`strategy_plan` / `strategy_run`) executes discovery. It enforces:
- the workspace allowlist;
- membership, with owner/admin required for runs;
- a signed, expiring, walk-bound approval token bound to the plan hash (meaning, limits, provider choice, Brain fingerprint, signal);
- provider isolation, which passes no client for a provider the plan doesn't use;
- server-side limits and the ledger;
- the synthetic boundary.

Specialist chat turns and ORION can't call it. They produce plans only (`executed: false`). The browser calls it as the signed-in user.

**Deployment state:**
- `lead-pipeline` v2 on Brain TEST was deployed from `5ffda067`. That includes the handoff consumer and the synthetic boundary (`fe44b66b`). The only later `lead-pipeline` change is the system-default necessity label in provenance (`a53abb20`); it isn't deployed.
- **The pilot-chat changes** (ATLAS attribution, exclusion screening) reach Brain TEST only when the Company Brain session deploys pilot-chat from this branch.
- **The frontend changes** (renderer, card) are live in the local app.
