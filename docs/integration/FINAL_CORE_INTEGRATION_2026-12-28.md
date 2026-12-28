# Final core integration, 28 December 2026

**Status: deployed to Brain TEST on 28 December 2026, 15:44 UTC, with the owner's approval.** See "Deployment result".

| | |
|---|---|
| Code SHA | `c3a2bd9972b4f5f5d599a9bc3d72ffab35bf6390` on `claude/final-core-integration` (later commits are documents only) |
| Contents | Account 1's `d3a31a48` with the approved shared exclusion patch, the canonical frontend `67218b3f`, outreach order `f4c314a0`, three small frontend fixes, and the recruitment fix below. Replaces `ed4f6936` |
| Functions to deploy | `pilot-chat`, `daily-brief`, `lead-pipeline`, together |
| Live before, and the rollback | `9fd0d0922df3c791ab27fffa1e95bf115bc3a622` on all three (deployed 28 December, 13:46 UTC; read again the same day) |
| Migrations, secrets, flags, limits | None |

The rollback baseline is no longer `857740db`.

## The exclusion patch

Applied unchanged. On `112044f7` it gives exactly the tested tree `747ce7d9eee3f7f694fcec90d2f8b93cfa875b14`.

| Approved behaviour | Result |
|---|---|
| Missing Company Brain exclusions apply in ATLAS | Yes: industry, company type, name, website, place and keyword, using ORION's rule |
| Mandatory exclusions beat a manual choice | Yes. A person's choice still overrides an earlier "Not a fit" |
| Changed rules need a fresh approval | Yes. The approval holds a fingerprint of the rules, and an approved run reads the rules again before it spends |

If the rules cannot be read, nothing runs (503). If every company is excluded, nothing runs (409).

### Compared with the saved rules on Brain TEST (read only)

| Workspace | Saved | ATLAS before | ATLAS now |
|---|---|---|---|
| Northwind | Consumer retail; Crypto (approved memory); Consumer-only businesses, Sole traders, Recruitment agencies | Consumer retail, Crypto | The full saved list, nothing extra |
| LISA Fixture | Consumer retail, Cryptocurrency; the same three company types | The two industries | The full saved list, nothing extra |

Both fingerprints change, so approvals made before this deployment must be planned again. Production workspaces were not checked.

### Recruitment agencies (owner approved, 28 December)

"Recruitment agencies" now also matches "Staffing and Recruiting", "recruiting agency" and "recruiting firm", in one shared rule (`_shared/exclusionPhrase.ts`, `INDUSTRY_NAMES`). As before, the company's own record excludes it; a provider's label alone keeps it pending.

"Recruiting" alone deliberately does not match. Discovery reads website text and LISA reads event text with this rule, so "we are recruiting engineers" would have excluded ordinary companies.

Saved rules keep their words, so this fix alone does not change an approval's fingerprint. An older approval can only lead to fewer companies being bought, never more.

### Limits

- LISA applies exclusions saved as approved memories, not those in the Company Brain profile. This was so before this work. Both TEST workspaces keep "Recruitment agencies" in the profile, so LISA does not screen signals for it.
- LinkedIn's broader "Human Resources Services" does not count as a recruitment agency.
- "Sole traders" can only be recognised from text, not from an industry label.
- A search for an excluded place asks whether to include it anyway, although a mandatory place cannot be lifted there. Approval stays blocked and nothing is spent.

## Frontend

All three branches merge without conflicts. Checked in the real app, offline, with responses produced by the integrated backend code (at `ed4f6936`; no frontend file has changed since):

| Item | Result |
|---|---|
| Outreach order | Lead Library column, sort, filter and company desk; no "fit" wording or colour |
| Verification budgets | Editing a limit locks Verify until the plan is updated; above $1.00 is refused |
| Provider errors | Names the provider, the reason, that nothing was charged, and what to do |
| Excluded companies | Named with the rule, in the plan and in the result |

Fixed here:

1. A selected company the Company Brain excludes disappeared from the plan without a word. It is now named.
2. **Opening an old chat could spend model money.** The verification card planned whenever it was shown (check C4, 28 December). It now waits for "Prepare the plan" and says that planning uses a small AI call.
3. In development mode each plan was requested twice, so every plan on the TEST development server made two model calls. Now one.

## Functions

| Function | Deploy | Why |
|---|---|---|
| `lead-pipeline` | Yes | Applies the rules to discovery and saved-company checks |
| `pilot-chat`, `daily-brief` | Yes | Share the same rule and views; keep them on one version |
| `company-brain-memory` | No | Only a display field changes (`atlas_contract`: places listed as geography), and the app does not read it |
| `lisa-monitor` | No | It uses the recruitment rule, but only for approved memories, and no TEST workspace has one for recruitment. Deploy it before anyone relies on that |
| `run-radar-scan` | No | Only added code it does not call |
| `generate-company-brain-draft`, `provider-connections` | No | Same bundle |
| `workforce-dashboard`, `setup-company-brain`, `run-monitoring-scan` | No | Already behind before this work; nothing here needs them |

`deploy-status` will therefore still list some of these as different. That is expected.

## Regression on `c3a2bd99`

| Suite | Result |
|---|---|
| Edge functions | 11,573 passed, 0 failed |
| Database contracts, 62 files | 584 passed, **1 failed**: `fencedWrite.contract.test.ts:122` |
| Frontend | 1,026 + 16 passed, 0 failed |
| Lead quality; benchmark and routing checks | 74; 85 passed |
| Lead readiness replay | 280 passed, 1 known gap |
| Deployment safety | 341 passed |
| Type findings / lint findings | 23 / 1,250 (baselines 23 / 1,259) |
| Type check of every function except the generated `mcp` one, production build | Pass |

The `fencedWrite` test expects PostgREST to refuse one old query form (42703). This Mac has version 16.4; the pinned one is 12.2.3. It failed here before this work too, and the deployed code does not use that form.

Run the edge suite as separate processes. With `deno test --parallel`, four tests failed because files in one process share environment variables; all four pass this way.

## Deploy (only after approval of this SHA)

The SHA must be on GitHub or in this checkout. First, all three must show `9fd0d092`. If not, stop.

```bash
scripts/test-env/brain-test deploy-status --ref 9fd0d0922df3c791ab27fffa1e95bf115bc3a622 pilot-chat daily-brief lead-pipeline
```

Take a spend snapshot and keep it:

```bash
D1_CEILING_USD=0.25 scripts/test-env/d1-spend-snapshot.sh
```

Deploy:

```bash
scripts/test-env/brain-test deploy-fn --ref c3a2bd9972b4f5f5d599a9bc3d72ffab35bf6390 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```

## Acceptance without spending

Use this commit's frontend. `67218b3f` also works, but opening a chat with a verification card there makes model calls.

| # | Check | Pass |
|---|---|---|
| F1 | `deploy-status` for the three functions; a signed-out POST and a preflight to each | `c3a2bd99` on all three; 401; each starts |
| F2 | Signed in: Company Brain and its Learning panel | Loads; exclusions and decision counts unchanged |
| F3 | Signed in: signals, leads, the saved brief, an old ORION chat | They load; no 5xx; the column says "Outreach order" |
| F4 | Open a chat with a verification card. Do not press "Prepare the plan" | The card waits; the network list shows no `lead-pipeline` call |
| F5 | Spend snapshot again, including the function-log section | Identical to the first |

Do not send a message, update the brief, prepare a plan or press Verify. Each can use a model.

**Not proven by these:** the exclusions on live data, an old approval being refused live, and ORION's live wording. The first two need one plan (a small model call), so they belong to product validation. Tests cover all three offline.

## Deployment result, 28 December 2026

| # | Result |
|---|---|
| F1 | Pass. `pilot-chat` v49, `daily-brief` v33, `lead-pipeline` v36 on `c3a2bd99`; signed-out POST 401; each starts and reports `c3a2bd99` |
| F2 | Pass. Company Brain and Learning load with the saved exclusions; nothing was written |
| F3 | Pass. Signals, leads, approvals, the saved brief and an old ORION chat load, every recorded call 200; the column says "Outreach order" |
| F4 | Pass. The chat that made two model calls in the earlier C4 check now waits at "Prepare the plan"; no `lead-pipeline` call |
| F5 | Pass. The spend snapshots are identical, 0 model calls in the function logs |

The 30-day model meter stands at $0.2520 against the $0.25 ceiling, unchanged by this deployment. Metered model work for Northwind stays refused until older calls leave the 30-day window.

## Rollback

On a 5xx, a wrong stamp, a sign-in failure, any charge, or leads or signals that do not load. No database step.

```bash
scripts/test-env/brain-test deploy-fn --ref 9fd0d0922df3c791ab27fffa1e95bf115bc3a622 --confirm jekgwafobrzamoupehnn pilot-chat daily-brief lead-pipeline
```

The older rules return with it, so plans approved on the new version must be approved again.
