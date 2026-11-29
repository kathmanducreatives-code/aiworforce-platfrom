# LISA monitoring target extraction fix (Brain TEST acceptance, 2026-11-29)

## The report

Fixture workspace `88def1a7-a9b8-4445-9ea1-f42aece359bb` on Brain TEST. This prompt:

> Create a monitoring plan to identify US manufacturing and distribution companies with 10–200 employees that are expanding or hiring Account Executives. Follow our Company Brain qualification rules and exclusions. Do not execute it yet.

returned **"Draft monitoring plan saved — nothing is running. Watch Consumer retail"**. Consumer retail is the Company Brain's excluded industry.

## Root cause (reproduced before the fix)

The title format `Watch <X>` is produced only by the **named-company** branch of `buildMonitoringPlan`. The draft was therefore stored as:

- `kind: 'company'`
- `target = { label: 'Consumer retail', identifier: 'Consumer retail' }`

The wrong target is in the **execution configuration**, not only in the title. Approving and then activating the plan would have created an enabled `tracked_company` monitoring subject with the identifier `Consumer retail`.

How it got there:
1. The request reader is given the workspace context, which lists the Brain's exclusions. It returned the excluded industry as the request's subject: as a `named` reference, or as a `company_name` filter.
2. `planMonitor` took `references[0]` (any kind), or the `company_name` filter. With no resolver binding, it used that raw text as the company **identifier**.
3. `buildMonitoringPlan` accepted any non-empty identifier as a named company. It never compared it with the target industries or the exclusions.
4. The ICP branch ignored the industries, region and size stated in the request. A request naming several industries could not produce an ICP-wide plan once any "company" text was present.

The regression suite replays the exact prompt against the Brain TEST fixture Brain (runbook A5/A7, plus the approved Cryptocurrency memory exclusion), using five plausible reader outputs, through both chat and LISA Watch mode. On the code before the fix, **8 of 10 produced "Watch Consumer retail"**. On the fixed code, all 10 produce one ICP-wide plan.

## Fix

**Positive target and exclusions are kept structurally separate** (`monitoringPlan.ts`, `monitorTargetGuard.ts`):
- A named-company plan needs a real company identity: a domain or LinkedIn company URL from the resolver, or one typed by the user. An industry term (target or excluded) is never a company.
- A request stating industries, region or size becomes ICP-wide targeting. Several industries are **one ICP-wide plan**.
- `not` filters, the Brain's disqualifiers and approved memory exclusions all go to `excluded_industries` / `respects_exclusions`. They never become part of the positive target.
- If the target overlaps its own exclusions, the plan is refused (`target_excluded`). A "company" without an identity is refused (`unresolved_company`, which asks for the website).

**Approval and execution are blocked on contradictions, enforced in three places:**
- **Database:** held migration `20261129120000_monitoring_plan_target_guard`. `monitoring_plan_decide` refuses to `approve` or `activate` a plan whose target contradicts its exclusions (`target_excluded`), or whose company is not identifiable (`target_not_a_company`). `reject` still works, which is how the existing bad draft is cleared. Rollback is in `rollback/…down.sql`.
- **`lisa-monitor run_plan`:** refuses such a plan with 409 `plan_target_invalid`. Nothing is claimed or charged.
- **Signals page:** shows a warning on the plan and disables Approve, Run once and Activate.

**Zero-charge explanation in fixture mode.** The plan reply, the plan card and the Run once toast say that fixture mode uses synthetic test data and charges **0 credits**. The 6-credit estimate is labelled as the figure for a real provider.

**Run once is clear.** A one-time plan (`frequency: once`):
- says "Approve, then Run once … Recurring monitoring is not needed";
- puts **Run once** first;
- no longer offers *Activate*. Activate appears only for daily or weekly plans and is labelled "Activate weekly monitoring".

**UI fixes:**
- In the full chat view, multi-line or bulleted replies (every plan reply) went through the "structured" branch, which rendered raw `**`. That branch now uses the safe Markdown renderer too.
- The composer showed **Atlas** because a Signals-panel command had no view or mention and fell back to the legacy `scout` slug, which resolves to Atlas. A command from a department's panel now addresses that department's agent (LISA). The composer then names whoever actually replied.

## Regression coverage

- `tests/edge-functions/_shared/signals/monitorTargetExtraction.test.ts` (13 tests), using the exact prompt and the fixture Brain:
  - 5 reader outputs × chat or LISA Watch;
  - the stored bad draft is recognised as contradicting its exclusions;
  - target-is-exclusion and unidentifiable-company refusals;
  - fixture zero-charge and Run-once copy.
- `tests/edge-functions/lisaMonitorHandler.test.ts`: `run_plan` refuses an **approved** "Watch Consumer retail" plan, and no run is claimed.
- `tests/db-contract/signalsAudit.contract.test.ts` (real Postgres): the guard refuses approve and activate on the bad draft, even when it was already approved; it creates no subject; reject still works; an unidentifiable company and an ICP target that is excluded are refused; a consistent plan is approved as before.
- `tests/frontend/signalsPage.test.ts`: a plan reply renders without `**`, no assistant branch renders raw content, and the composer follows the department agent and the agent that replied.

## Focused deployment (Brain TEST only, requires approval)

The existing workspace and all data are preserved, and nothing is deleted. Run these on the owner's machine.

**1. Read-only diagnostic.** It prints the stored plans, including the `target_problem` column once the guard exists, the reader output logged for the turns that created them, and the monitoring subjects. None of those subjects should be enabled.

```bash
scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --plans
```

Expected today: one row with `kind = company`, `title = Watch Consumer retail`, `target_identifier = Consumer retail`, and no enabled monitoring subject.

**2. Install the update.** It is idempotent:
- the three existing migrations are skipped;
- it applies **only** `20261129120000_monitoring_plan_target_guard`;
- it redeploys `lisa-monitor`, `pilot-chat`, `run-radar-scan` and `run-monitoring-scan`;
- it re-sets the same four workspace-scoped flags;
- it does not set a provider key or schedule, and creates no cron job;
- postflight checks the Northwind counts.

```bash
scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --execute --confirm jekgwafobrzamoupehnn
```

**3. Restart the local UI** so it picks up the front-end fixes:

```bash
scripts/test-env/brain-test ui
```

**4. Read-only diagnostic again.** The old draft should now show `target_problem = target_excluded`.

```bash
scripts/test-env/brain-test lisa --workspace 88def1a7-a9b8-4445-9ea1-f42aece359bb --plans
```

The installer was rehearsed against a local replica in the Brain TEST state: LISA installed, no guard, and the bad draft stored. It skipped 3 migrations, applied the guard, built and deployed 4 bundles (stubbed CLI), passed postflight, and `--plans` then reported `target_problem = target_excluded`.

## Retest (in the fixture workspace)

1. **Signals → Monitoring plans:** the old "Watch Consumer retail" draft shows an amber warning. Approve is disabled. **Reject** it; rejecting is allowed and changes nothing else. Do not approve or run it.
2. In the LISA panel, **Watch** mode, send the exact prompt again. Expect:
   - "Draft monitoring plan saved — nothing is running. **Monitor United States Manufacturing, Distribution with 10–200 employees**";
   - Watching for: Expansion, Hiring;
   - Frequency: a one-time scan;
   - Estimated usage: 0 credits here (fixture mode). With a real provider, up to 6 searches, 6 credits per scan;
   - Target: United States Manufacturing, Distribution with 10–200 employees;
   - Excludes: Consumer retail, Cryptocurrency;
   - the instruction "Approve, then Run once … Recurring monitoring is not needed."
3. The reply renders bold as bold (no `**`) in both the panel and the full chat view. The composer header names **LISA**, not Atlas.
4. **Plan card:** ICP-wide, one-time scan, "fixture mode: synthetic test data, 0 credits charged", Excludes: Consumer retail, Cryptocurrency. There is no Activate button.
5. **Optional, only if you want to exercise execution:** Approve, then **Run once**. The toast says fixture mode, 0 credits charged. Scan history shows 0 credits, and the cards are marked *Test fixture*. This does not activate monitoring.
6. `--plans` again: no monitoring subject is enabled. The new plan's `target_industries` are Manufacturing and Distribution, and `target_problem` is empty.
