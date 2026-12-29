# Final integration candidate, 27 December 2026

**Status: deployed to Brain TEST on 28 December 2026, 13:46 UTC, with the owner's approval.** It replaces `3c69319f`. See "Deployment result".

| | |
|---|---|
| Deploy SHA | **`9fd0d0922df3c791ab27fffa1e95bf115bc3a622`** on `claude/execution-reliability` |
| Contents | Account 1's `3c69319f` (which holds `dc1328e4`), plus one commit: rejections are read again before an approved check buys anything |
| Functions | `pilot-chat`, `daily-brief`, `lead-pipeline` |
| Migrations, secrets, flags, limits, hosted frontend | None |
| Live before, and the rollback | `857740db` on all three (read again just before deploying) |

## Why `3c69319f` was not deployed

| # | Asked | `3c69319f` | This candidate |
|---|---|---|---|
| 1 | ORION and ATLAS share the same qualification and rejection rules | **Partly**, see below | Unchanged |
| 2 | Discovery and saved-company checks skip rejected companies before spending | Yes | Yes |
| 3 | Rejections are read again before an approved automatic check runs | **No.** The run treated the approved companies as a person's choice | Yes |
| 4 | Repeated feedback works and the newest decision wins | Yes | Yes |
| 5 | Verification budgets and clear provider errors | Yes | Yes |
| 6 | Database test type error fixed, `fencedWrite` failure documented | Yes | Yes |
| 7 | The canonical frontend works with the backend | Yes | Yes, see below |

**Point 3.** The signed approval now says who chose the companies. If Agentory did, `verify_run` reads the team's decisions as its last step before spending, on every request of a long run. Rejected companies are not bought, read by the model or written, and the result names them. If all were rejected (409), or the decisions cannot be read (503), nothing runs. A company a person selected is still checked. An approval made before this change counts as automatic. The remaining companies keep the approved batch's purchase key, so a run already started or bought is adopted or replayed, never bought again. Discovery already read the decisions when it runs, not when it plans.

**Limit:** a decision made while a provider run is already in progress cannot undo that purchase.

**Point 1: what is shared and what is not.** Both use `_shared/teamRejections.ts`, so "Not a fit" means the same everywhere. Company Brain exclusions do not match yet:

| Exclusion | ORION, chat, outreach and paid contact lookups | ATLAS discovery and saved-company checks |
|---|---|---|
| Industry | Applied | Applied |
| Company name or website | Applied | **Not applied from the Company Brain** |
| Place | Applied | **Not applied from the Company Brain** |
| Keyword | Applied | **Not applied from the Company Brain** |

So ATLAS can spend on a company ORION will then refuse to recommend. This was so before this work and is live today. ATLAS reads only the industry lists (`workspaceExclusionsOf` in `missionContract/brain.ts`); ORION uses `brainExclusionFor`. Closing it changes the shared rules, so it needs both accounts and the owner's decision. Suggested: ATLAS leaves out, before spending, what `brainExclusionFor` calls `stated` (name, website, place); `reported` matches stay pending, as the owner decided.

## Frontend

`claude/agentory-canonical` (`67218b3f`) and `claude/outreach-order-ui` (`f4c314a0`) both merge into this candidate without conflicts, and neither changes the backend. With `f4c314a0` merged: 1,024 + 16 frontend tests pass, 23 type findings (the baseline). The canonical frontend works against this backend unmerged too: the new response fields are additions it ignores, so it does not name the companies that were left out until it is merged.

## Regression on the deploy SHA

| Suite | Result |
|---|---|
| Edge functions | 11,513 passed, 0 failed |
| Database contracts, 61 files, type check on | 582 passed, **1 failed**: `fencedWrite.contract.test.ts:122` |
| Frontend | 963 + 16 passed, 0 failed |
| Type findings / lint findings | 23 / 1,258 (baselines 23 / 1,259) |
| Function type check (10 functions), production build | Pass |

The `fencedWrite` test expects this PostgREST to reject one old query form with error 42703. It failed here before this work and passes in Account 1's environment, so it depends on the local PostgREST. The deployed code does not use that form.

## Deploy (only after approval of this SHA)

These are Account 2's C1 to C4. No file on `claude/pre-apify-rc` at `3c69319f` holds a C1 to C4 procedure. If Account 1's differ, compare them first.

Before: `deploy-status` must show `857740db` on all three. If not, stop. Take a spend snapshot and keep it:

```bash
scripts/test-env/brain-test deploy-status --ref 857740dbd4aa00b429e433dae9bdab5a85e8a17d pilot-chat daily-brief lead-pipeline
```

```bash
scripts/test-env/d1-spend-snapshot.sh
```

Deploy:

```bash
scripts/test-env/brain-test deploy-fn --ref 9fd0d0922df3c791ab27fffa1e95bf115bc3a622 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```

| # | No-spend check | Pass |
|---|---|---|
| C1 | `deploy-status` for the three functions, and a signed-out POST to each | `9fd0d092` on all three; 401 |
| C2 | Signed in: open the Company Brain and its Learning panel | Loads; decision count unchanged |
| C3 | Signed in: open saved signals, leads, the brief and an old ORION chat with cards | They load; no 5xx. Send nothing, press no feedback, plan no check (planning reads the request with a model) |
| C4 | Spend snapshot again | Identical to the one before |

Not proven by these: ORION's live wording and a real check with a late rejection. Both need a model or provider call.

## Deployment result, 28 December 2026

| # | Result |
|---|---|
| C1 | Pass. `pilot-chat` v48, `daily-brief` v32, `lead-pipeline` v35 on `9fd0d092`; signed-out POST 401. That 401 comes from the gateway, so a preflight request was added: each function starts and reports `9fd0d092` |
| C2 | Pass. Company Brain and Learning load; decision counts unchanged |
| C3 | Pass. Signals, leads, the brief and an old ORION chat with memory, monitoring, draft and lead-check cards load; no 5xx. Used the canonical frontend `67218b3f` |
| C4 | **Not a pass.** Two model calls, $0.00184 in total, at 13:48:50 UTC. No Apify, LeadOcean or platform credits, and no database rows changed. Cause below |

**Why C4 did not pass.** During C3 the tester opened an ORION chat holding a lead-verification card. `VerifyLeadsPanel` calls `verify_plan` whenever it is shown, and that reads the original request with a model (`mission_compilation`). The panel says "nothing is bought", which is not quite true. The two calls are in the function logs only, not in the 30-day model meter. For the next C3, open a chat without a lead-verification card.

"Any charge" is a rollback trigger below, so this went to the owner, who decided on 28 December 2026 to **keep `9fd0d092`**: the previous release makes the same call.

`company-brain-memory` and `lisa-monitor` were not deployed: their bundles at this commit are the same as the live ones.

Seen, not from this release: the app calls `tool-availability`, which is not deployed on Brain TEST (404), so Overview says the Firecrawl connection could not be checked.

## Rollback

On a 5xx, a wrong stamp, a sign-in failure, any charge, or leads or signals that do not load. No database step.

```bash
scripts/test-env/brain-test deploy-fn --ref 857740dbd4aa00b429e433dae9bdab5a85e8a17d --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```

## For Account 1

1. Take `9fd0d0922df3c791ab27fffa1e95bf115bc3a622` into `claude/pre-apify-rc` as a fast-forward, and point section 17 at it.
2. Confirm the point 1 table, and whether you agree with the suggested rule.
3. `verify_run` can now return `rejected_by_team`, and codes `all_rejected_by_team` (409) and `rejections_unavailable` (503).
