// LISA · RECURRING MONITORING SCHEDULER (2026-12-01). PURE: it decides; it never runs, sleeps or
// schedules anything. There is NO external cron: a future tick (service key + LISA_V2_SCHEDULE_ENABLED,
// both off) would ask `duePlans` which plans may run now, and record each outcome with
// `afterRun` — the same rules the database applies in monitoring_plan_record_run (held migration
// 20261201120000), so a local simulation and the database agree.
//
//   lifecycle   draft → approved → active ⇄ paused ; active → degraded (3 failures) → resume → active
//               any non-final → cancelled (final) ; draft → rejected (final)
//   activation  explicit (a person, edit role) and only for daily / weekly plans — never `once`
//   retries     bounded: retry delay = min(cadence, 6h × 2^(n−1)); 3 consecutive failures → degraded
//   limits      per-tick concurrency, per-period run cap, emergency stop (LISA_EMERGENCY_STOP=true)

export type PlanStatus = "draft" | "approved" | "active" | "paused" | "rejected" | "cancelled" | "degraded";
export type Frequency = "once" | "daily" | "weekly";
export type Decision = "approve" | "reject" | "activate" | "pause" | "resume" | "cancel";

export interface SchedulePlan {
  id: string;
  workspace_id: string;
  status: PlanStatus;
  frequency: Frequency;
  next_run_at: string | null;
  last_run_at: string | null;
  last_success_at: string | null;
  last_failure_at: string | null;
  consecutive_failures: number;
}

export const MAX_CONSECUTIVE_FAILURES = 3;
export const BASE_RETRY_HOURS = 6;
const HOUR = 3_600_000;

export function cadenceMs(f: Frequency): number | null {
  return f === "daily" ? 24 * HOUR : f === "weekly" ? 7 * 24 * HOUR : null;
}

/** The lifecycle as the database enforces it (monitoring_plan_decide). Returns the new status or a refusal. */
export function decide(plan: Pick<SchedulePlan, "status" | "frequency">, d: Decision): { ok: true; status: PlanStatus } | { ok: false; outcome: string } {
  const s = plan.status;
  switch (d) {
    case "approve": case "reject":
      return s === "draft" ? { ok: true, status: d === "approve" ? "approved" : "rejected" } : { ok: false, outcome: "invalid_transition" };
    case "activate": case "resume":
      if (plan.frequency === "once") return { ok: false, outcome: "once_plan_not_recurring" };
      if (d === "activate" && (s === "approved" || s === "paused")) return { ok: true, status: "active" };
      if (d === "resume" && (s === "paused" || s === "degraded")) return { ok: true, status: "active" };
      return { ok: false, outcome: "invalid_transition" };
    case "pause":
      return s === "active" || s === "degraded" ? { ok: true, status: "paused" } : { ok: false, outcome: "invalid_transition" };
    case "cancel":
      return s === "cancelled" || s === "rejected" ? { ok: false, outcome: "invalid_transition" } : { ok: true, status: "cancelled" };
  }
}

/** Apply a decision to a plan's schedule fields (activation makes the first run due now). */
export function applyDecision(plan: SchedulePlan, d: Decision, now: Date): SchedulePlan | { refused: string } {
  const r = decide(plan, d);
  if (!r.ok) return { refused: r.outcome };
  const next = { ...plan, status: r.status };
  if (r.status === "active") { next.next_run_at = now.toISOString(); next.consecutive_failures = 0; }
  if (r.status === "paused" || r.status === "cancelled") next.next_run_at = null;
  return next;
}

export interface DueOptions {
  now: Date;
  /** LISA_V2_SCHEDULE_ENABLED — off everywhere today. */
  scheduleEnabled: boolean;
  /** LISA_EMERGENCY_STOP — stops everything, including runs already due. */
  emergencyStop: boolean;
  /** Plans already running (claimed and not finished). */
  running: number;
  maxConcurrent: number;
  /** Runs recorded per workspace in the current period, and the cap. */
  runsInPeriod?: Record<string, number>;
  maxRunsPerPeriod?: number;
}

/** Which ACTIVE plans may start now, and why every other plan does not. */
export function duePlans(plans: SchedulePlan[], o: DueOptions): { due: SchedulePlan[]; skipped: Array<{ id: string; reason: string }> } {
  const skipped: Array<{ id: string; reason: string }> = [];
  const due: SchedulePlan[] = [];
  if (o.emergencyStop) return { due, skipped: plans.map((p) => ({ id: p.id, reason: "emergency_stop" })) };
  if (!o.scheduleEnabled) return { due, skipped: plans.map((p) => ({ id: p.id, reason: "schedule_disabled" })) };
  let slots = Math.max(0, o.maxConcurrent - o.running);
  const used: Record<string, number> = { ...(o.runsInPeriod ?? {}) };
  const ordered = [...plans].sort((a, b) => String(a.next_run_at).localeCompare(String(b.next_run_at)) || a.id.localeCompare(b.id));
  for (const p of ordered) {
    if (p.status !== "active") { skipped.push({ id: p.id, reason: `status_${p.status}` }); continue; }
    if (p.frequency === "once") { skipped.push({ id: p.id, reason: "once_plan_not_recurring" }); continue; }
    if (!p.next_run_at || Date.parse(p.next_run_at) > o.now.getTime()) { skipped.push({ id: p.id, reason: "not_due" }); continue; }
    if (o.maxRunsPerPeriod !== undefined && (used[p.workspace_id] ?? 0) >= o.maxRunsPerPeriod) { skipped.push({ id: p.id, reason: "period_run_cap" }); continue; }
    if (slots <= 0) { skipped.push({ id: p.id, reason: "concurrency_cap" }); continue; }
    slots--; used[p.workspace_id] = (used[p.workspace_id] ?? 0) + 1;
    due.push(p);
  }
  return { due, skipped };
}

/** Record one run's outcome. Mirrors monitoring_plan_record_run. */
export function afterRun(plan: SchedulePlan, ok: boolean, now: Date): SchedulePlan {
  const cadence = cadenceMs(plan.frequency);
  if (plan.status !== "active" || cadence === null) return plan;
  const t = now.toISOString();
  if (ok) {
    return { ...plan, last_run_at: t, last_success_at: t, consecutive_failures: 0, next_run_at: new Date(now.getTime() + cadence).toISOString() };
  }
  const n = plan.consecutive_failures + 1;
  if (n >= MAX_CONSECUTIVE_FAILURES) {
    return { ...plan, last_run_at: t, last_failure_at: t, consecutive_failures: n, status: "degraded", next_run_at: null };
  }
  const delay = Math.min(cadence, BASE_RETRY_HOURS * HOUR * 2 ** (n - 1));
  return { ...plan, last_run_at: t, last_failure_at: t, consecutive_failures: n, next_run_at: new Date(now.getTime() + delay).toISOString() };
}

export interface SimulationStep { at: string; ran: string[]; skipped: Array<{ id: string; reason: string }> }

/**
 * A LOCAL simulation: ticks every `tickMinutes` from `start` for `days`, running every due plan and
 * recording `outcome(plan, at)`. Nothing is sent anywhere. Used by tests and the readiness report.
 */
export function simulate(plans: SchedulePlan[], i: {
  start: Date; days: number; tickMinutes: number; outcome: (p: SchedulePlan, at: Date) => boolean;
  scheduleEnabled?: boolean; emergencyStopAt?: Date | null; maxConcurrent?: number;
}): { plans: SchedulePlan[]; steps: SimulationStep[]; runs: Record<string, number> } {
  let state = plans.map((p) => ({ ...p }));
  const steps: SimulationStep[] = [];
  const runs: Record<string, number> = {};
  const end = i.start.getTime() + i.days * 24 * HOUR;
  for (let t = i.start.getTime(); t <= end; t += i.tickMinutes * 60_000) {
    const now = new Date(t);
    const stop = !!i.emergencyStopAt && t >= i.emergencyStopAt.getTime();
    const { due, skipped } = duePlans(state, { now, scheduleEnabled: i.scheduleEnabled ?? true, emergencyStop: stop, running: 0, maxConcurrent: i.maxConcurrent ?? 5 });
    for (const p of due) {
      runs[p.id] = (runs[p.id] ?? 0) + 1;
      const ok = i.outcome(p, now);
      state = state.map((x) => (x.id === p.id ? afterRun(x, ok, now) : x));
    }
    if (due.length) steps.push({ at: now.toISOString(), ran: due.map((p) => p.id), skipped });
  }
  return { plans: state, steps, runs };
}
