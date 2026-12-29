// ANALYTICS: the read model behind the Analytics page and the Overview's Business intelligence section.
//
// Pure and deterministic: rows the workspace already stores go in, counts come out. `now` is an input.
// Rules every figure follows:
//   1. NOTHING IS INVENTED. No projection, no smoothing, no growth percentage.
//   2. ZERO IS NOT UNKNOWN. A read that failed is `null`; a read that hit its cap is a lower bound ("12+"), and
//      the time before it is reported as unknown, never drawn as zero.
//   3. A FUNNEL IS ONE COHORT. Every stage counts accounts that also passed every stage before it.
//   4. SIGNALS ARE NOT PROSPECTS. Verified signals and qualified accounts are never added or divided together.
//
// No `@/` imports and no React: unit-tested under Deno (tests/frontend/analyticsModel.test.ts).

import { planState, STALE_PLAN_HOURS, type PlanLike, type WorkflowState } from "../dashboard/premiumDashboardModel.ts";

export const time = (iso: string | null | undefined): number => { const t = iso ? Date.parse(iso) : NaN; return Number.isNaN(t) ? NaN : t; };

/** Rows newest first, and whether the read stopped at its cap. `null` instead of a Read = could not be read. */
export interface Read<T> { rows: readonly T[]; capped: boolean }

// ── periods ──────────────────────────────────────────────────────────────

export type RangeId = "7d" | "30d" | "90d" | "all";
export const RANGES: readonly { id: RangeId; label: string; days: number | null; before: string }[] = [
  { id: "7d", label: "7 days", days: 7, before: "in the 7 days before" },
  { id: "30d", label: "30 days", days: 30, before: "in the 30 days before" },
  { id: "90d", label: "90 days", days: 90, before: "in the 90 days before" },
  { id: "all", label: "All time", days: null, before: "" },
];

export interface Period {
  id: RangeId;
  /** Local midnight of the first day; -Infinity for all time. */
  start: number;
  /** Start of the equally long period before it; null for all time. */
  previous: number | null;
  now: number;
}

const midnight = (t: number, addDays = 0): number => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + addDays); return d.getTime(); };

export function periodOf(id: RangeId, now: number): Period {
  const days = RANGES.find((r) => r.id === id)?.days ?? null;
  if (days === null) return { id, start: -Infinity, previous: null, now };
  return { id, start: midnight(now, -(days - 1)), previous: midnight(now, -(days * 2 - 1)), now };
}

export const inPeriod = (iso: string | null | undefined, p: Period): boolean => {
  if (p.start === -Infinity) return true;
  const t = time(iso);
  return Number.isFinite(t) && t >= p.start;
};

/** From when on the read is complete. -Infinity when nothing was cut off. */
export function knownFrom<T>(read: Read<T>, at: (r: NoInfer<T>) => string | null | undefined): number {
  if (!read.capped) return -Infinity;
  let min = Infinity;
  for (const r of read.rows) { const t = time(at(r)); if (t < min) min = t; }
  return min;
}

export interface PeriodCount {
  n: number;
  /** The read stopped inside the period: `n` is a lower bound. */
  atLeast: boolean;
  /** The same count in the period before. null when there is none or the read does not reach that far back. */
  before: number | null;
}

export function periodCount<T>(read: Read<T>, p: Period, at: (r: NoInfer<T>) => string | null | undefined, keep: (r: NoInfer<T>) => boolean = () => true): PeriodCount {
  const from = knownFrom(read, at);
  let n = 0, before = 0;
  for (const r of read.rows) {
    if (!keep(r)) continue;
    if (inPeriod(at(r), p)) n++;
    else if (p.previous !== null && time(at(r)) >= p.previous) before++;
  }
  return { n, atLeast: from > p.start, before: p.previous !== null && from <= p.previous ? before : null };
}

// ── time buckets ─────────────────────────────────────────────────────────

export interface Bucket {
  start: number;
  end: number;
  /** Per series, in the order given. */
  values: number[];
  total: number;
  /** full: exact. partial: the read stopped inside it, a lower bound. none: before the read, nothing is known. */
  coverage: "full" | "partial" | "none";
}
export type BucketUnit = "day" | "week" | "month";
export const MAX_MONTHS = 24;

/** Days for a week or a month, weeks for a quarter, months for all time (from the first record, at most two years). */
export function bucketsFor(p: Period, first: number): { unit: BucketUnit; starts: number[] } {
  if (p.id === "7d" || p.id === "30d") return { unit: "day", starts: Array.from({ length: p.id === "7d" ? 7 : 30 }, (_, i) => midnight(p.start, i)) };
  if (p.id === "90d") {
    // Whole weeks counted back from today, so the last bar is a full week and the first may be short.
    const starts: number[] = []; for (let t = midnight(p.now, -6); t > p.start; t = midnight(t, -7)) starts.unshift(t);
    return { unit: "week", starts: [p.start, ...starts] };
  }
  const from = new Date(Number.isFinite(first) ? first : p.now), to = new Date(p.now), starts: number[] = [];
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  while (cursor <= to) { starts.push(cursor.getTime()); cursor.setMonth(cursor.getMonth() + 1); }
  // One month alone is not a trend; the month before it is shown too (it is known to be empty, or marked unknown).
  if (starts.length === 1) starts.unshift(new Date(to.getFullYear(), to.getMonth() - 1, 1).getTime());
  return { unit: "month", starts: starts.slice(-MAX_MONTHS) };
}

export function series<T>(
  read: Read<T>, p: Period, at: (r: NoInfer<T>) => string | null | undefined, groups: readonly ((r: NoInfer<T>) => number | boolean)[],
  /** The first record of everything drawn together, so several reads share the same months. */
  first = Infinity,
): Series {
  for (const r of read.rows) { const t = time(at(r)); if (t < first) first = t; }
  const { unit, starts } = bucketsFor(p, first);
  const from = knownFrom(read, at);
  const buckets: Bucket[] = starts.map((start, i) => {
    const end = i + 1 < starts.length ? starts[i + 1] : p.now + 1;
    return { start, end, values: groups.map(() => 0), total: 0, coverage: end <= from ? "none" : start < from ? "partial" : "full" };
  });
  for (const r of read.rows) {
    const t = time(at(r));
    if (!Number.isFinite(t) || t < starts[0] || t > p.now) continue;
    let i = buckets.length - 1; while (i > 0 && t < buckets[i].start) i--;
    groups.forEach((g, k) => { const v = Number(g(r)); buckets[i].values[k] += v; buckets[i].total += v; });
  }
  return { unit, buckets };
}

export interface Series { unit: BucketUnit; buckets: Bucket[] }
export const firstOf = <T>(read: Read<T>, at: (r: NoInfer<T>) => string | null | undefined): number => read.rows.reduce((m, r) => { const t = time(at(r)); return t < m ? t : m; }, Infinity);

/** Each bucket plus everything before it in the period. Once part of it is unknown, every later total is a lower bound. */
export function runningTotal(s: Series): Series {
  const sum = (s.buckets[0]?.values ?? []).map(() => 0); let cut = false;
  return { unit: s.unit, buckets: s.buckets.map((b) => {
    if (b.coverage !== "full") cut = true;
    b.values.forEach((v, i) => { sum[i] += v; });
    return { ...b, values: [...sum], total: b.total, coverage: b.coverage === "none" ? "none" : cut ? "partial" : "full" };
  }) };
}

/** Several reads over the same buckets, side by side. A bucket is only as well known as its least known read. */
export function joinSeries(parts: readonly Series[]): Series {
  const rank = { none: 0, partial: 1, full: 2 } as const;
  return { unit: parts[0].unit, buckets: parts[0].buckets.map((b, i) => {
    const same = parts.map((p) => p.buckets[i]);
    return { start: b.start, end: b.end, values: same.flatMap((x) => x.values), total: same.reduce((a, x) => a + x.total, 0), coverage: same.map((x) => x.coverage).sort((x, y) => rank[x] - rank[y])[0] };
  }) };
}

/** A round axis top at or above `max`, with whole steps for counts. */
export function niceMax(max: number, whole = true): number {
  if (!(max > 0)) return whole ? 4 : 1;
  if (whole && max <= 4) return 4;
  // Close steps, so the tallest mark nearly fills the plot; each halves to a whole number for the middle line.
  const pow = 10 ** Math.floor(Math.log10(max));
  for (const m of [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10]) { const v = Math.round(m * pow * 1e6) / 1e6; if (v >= max && (!whole || v % 2 === 0)) return v; }
  return 10 * pow;
}

/** The latest record's time, and the shortest period that would show it. null when nothing is recorded. */
export function latestRecord<T>(read: Read<T>, p: Period, at: (r: NoInfer<T>) => string | null | undefined, keep: (r: NoInfer<T>) => boolean = () => true): { at: number; range: RangeId } | null {
  let last = -Infinity;
  for (const r of read.rows) { const t = keep(r) ? time(at(r)) : NaN; if (t > last) last = t; }
  if (last === -Infinity) return null;
  return { at: last, range: RANGES.find((r) => last >= periodOf(r.id, p.now).start)!.id };
}

export interface Slice { key: string; n: number; /** How many of them satisfy the second question (e.g. verified). */ of?: number }

/** Counts by key, largest first; past `limit` the rest fold into "Other". */
export function tally<T>(rows: readonly T[], key: (r: T) => string | null | undefined, sub?: (r: T) => boolean, limit = 7): Slice[] {
  const m = new Map<string, Slice>();
  for (const r of rows) {
    const k = key(r); if (!k) continue;
    const s = m.get(k) ?? { key: k, n: 0, of: sub ? 0 : undefined };
    s.n++; if (sub?.(r)) s.of!++;
    m.set(k, s);
  }
  const all = [...m.values()].sort((a, b) => b.n - a.n || a.key.localeCompare(b.key));
  if (all.length <= limit) return all;
  const rest = all.slice(limit - 1);
  return [...all.slice(0, limit - 1), { key: "Other", n: rest.reduce((a, x) => a + x.n, 0), of: sub ? rest.reduce((a, x) => a + (x.of ?? 0), 0) : undefined }];
}

// ── signals (Lisa) ───────────────────────────────────────────────────────

export type ReviewState = "actioned" | "saved" | "reviewed" | "ignored" | "new";
export interface AnalyticsSignal {
  id: string; at: string | null; verified: boolean; type: string; title: string; company: string | null; url: string | null;
  /** Distinct source websites. null: the evidence records could not be read. */
  hosts: string[] | null;
}

export interface EvidenceQuality { several: number; one: number; none: number }
export function evidenceQuality(signals: readonly AnalyticsSignal[]): EvidenceQuality | null {
  const q = { several: 0, one: 0, none: 0 };
  for (const s of signals) {
    if (s.hosts === null) return null;
    if (s.hosts.length > 1) q.several++; else if (s.hosts.length === 1) q.one++; else q.none++;
  }
  return q;
}
export const evidenceKey = (s: AnalyticsSignal): keyof EvidenceQuality | null => s.hosts === null ? null : s.hosts.length > 1 ? "several" : s.hosts.length === 1 ? "one" : "none";

// ── accounts (Atlas) ─────────────────────────────────────────────────────

/** Where qualification stands. An outreach score never decides this. */
export type FitState = "qualified" | "undecided" | "watch" | "rejected" | "archived";
export interface AnalyticsAccount {
  id: string; name: string; at: string | null; detail: string | null; source: string | null;
  fit: FitState; buyer: boolean; drafted: boolean; /** A stored outreach record says it was sent. */ sent: boolean;
}

export type FunnelStage = "found" | "qualified" | "buyer" | "drafted" | "sent";
export const FUNNEL_STAGES: readonly FunnelStage[] = ["found", "qualified", "buyer", "drafted", "sent"];
/** The furthest stage an account reached with every earlier one passed: 0 (found) to 4 (sent). */
export function stageReached(a: AnalyticsAccount): number {
  if (a.fit !== "qualified") return 0;
  if (!a.buyer) return 1;
  if (!a.drafted && !a.sent) return 2;
  return a.sent ? 4 : 3;
}
export interface Funnel { stages: { id: FunnelStage; n: number }[]; /** Accounts with contact or outreach work that have not passed the stages before it: in no later stage. */ outside: number }
export function accountFunnel(accounts: readonly AnalyticsAccount[]): Funnel {
  const at = accounts.map(stageReached);
  return {
    stages: FUNNEL_STAGES.map((id, i) => ({ id, n: at.filter((x) => x >= i).length })),
    outside: accounts.filter((a, i) => (at[i] < 2 && a.buyer) || (at[i] < 3 && (a.drafted || a.sent))).length,
  };
}
export const fitCounts = (accounts: readonly AnalyticsAccount[]): Record<FitState, number> => {
  const c: Record<FitState, number> = { qualified: 0, undecided: 0, watch: 0, rejected: 0, archived: 0 };
  for (const a of accounts) c[a.fit]++;
  return c;
};

// ── workforce ────────────────────────────────────────────────────────────

export interface AnalyticsTask { id: string; agent: string | null; status: string | null; at: string | null; startedAt: string | null; endedAt: string | null; planId: string | null }
export type TaskOutcome = "completed" | "partial" | "failed" | "stopped" | "waiting" | "open" | "stalled" | "other";
export const TASK_OUTCOMES: readonly TaskOutcome[] = ["completed", "partial", "failed", "stopped", "stalled", "waiting", "open", "other"];

export function taskOutcome(t: AnalyticsTask, now: number): TaskOutcome {
  const s = (t.status ?? "").toLowerCase();
  if (["complete", "completed", "ok", "succeeded"].includes(s)) return "completed";
  if (["partial", "completed_with_shortfall", "partially_supported"].includes(s)) return "partial";
  if (s.startsWith("failed") || s === "error" || s === "timed_out") return "failed";
  if (s.startsWith("blocked") || s.startsWith("skipped") || ["cancelled", "canceled", "rejected"].includes(s)) return "stopped";
  if (s === "awaiting_approval" || s === "paused") return "waiting";
  if (["running", "executing", "continuation_required"].includes(s)) {
    const from = time(t.startedAt ?? t.at);
    return Number.isFinite(from) && now - from > STALE_PLAN_HOURS * 3_600_000 ? "stalled" : "open";
  }
  if (["pending", "queued", "planned", "planning"].includes(s)) return "open";
  return "other";
}

export interface AnalyticsApproval { id: string; agent: string | null; status: string | null; at: string | null; resolvedAt: string | null; title: string | null; planId: string | null }
export interface ApprovalSummary { waiting: number; approved: number; rejected: number; other: number; /** Median hours from request to decision, over decided requests that recorded both times. */ medianHours: number | null; timed: number }
export const approvalState = (a: AnalyticsApproval): "waiting" | "approved" | "rejected" | "other" => {
  const s = (a.status ?? "").toLowerCase();
  return s === "pending" ? "waiting" : s === "approved" ? "approved" : s === "rejected" ? "rejected" : "other";
};
export function summarizeApprovals(rows: readonly AnalyticsApproval[]): ApprovalSummary {
  const out: ApprovalSummary = { waiting: 0, approved: 0, rejected: 0, other: 0, medianHours: null, timed: 0 };
  const waits: number[] = [];
  for (const a of rows) {
    const s = approvalState(a); out[s]++;
    if (s !== "approved" && s !== "rejected") continue;
    const h = (time(a.resolvedAt) - time(a.at)) / 3_600_000;
    if (Number.isFinite(h) && h >= 0) waits.push(h);
  }
  waits.sort((a, b) => a - b); out.timed = waits.length;
  if (waits.length) { const m = waits.length >> 1; out.medianHours = waits.length % 2 ? waits[m] : (waits[m - 1] + waits[m]) / 2; }
  return out;
}

export interface AgentWork { agent: string; tasks: number; outcomes: Record<TaskOutcome, number>; waiting: number; lastAt: string | null }
/** One row per agent, in the order given. Work whose agent is not recorded goes to "unattributed". */
export function agentWork(agents: readonly string[], tasks: readonly AnalyticsTask[], approvals: readonly AnalyticsApproval[], now: number): AgentWork[] {
  const blank = (agent: string): AgentWork => ({ agent, tasks: 0, outcomes: Object.fromEntries(TASK_OUTCOMES.map((o) => [o, 0])) as Record<TaskOutcome, number>, waiting: 0, lastAt: null });
  const m = new Map([...agents, "unattributed"].map((a) => [a, blank(a)]));
  const of = (a: string | null) => m.get(a ?? "") ?? m.get("unattributed")!;
  for (const t of tasks) {
    const w = of(t.agent); w.tasks++; w.outcomes[taskOutcome(t, now)]++;
    const at = t.endedAt ?? t.startedAt ?? t.at; if (at && (!w.lastAt || time(at) > time(w.lastAt))) w.lastAt = at;
  }
  for (const a of approvals) if (approvalState(a) === "waiting") of(a.agent).waiting++;
  return [...m.values()].filter((w) => w.agent !== "unattributed" || w.tasks > 0 || w.waiting > 0);
}

export const WORKFLOW_ORDER: readonly WorkflowState[] = ["completed", "partial", "running", "planned", "awaiting_approval", "stalled", "refused", "failed"];
export function workflowCounts(plans: readonly PlanLike[], now: number): Record<WorkflowState, number> {
  const c = Object.fromEntries(WORKFLOW_ORDER.map((s) => [s, 0])) as Record<WorkflowState, number>;
  for (const p of plans) c[planState(p, now)]++;
  return c;
}

// ── usage and costs ──────────────────────────────────────────────────────

export interface AnalyticsCredit { id: string; kind: string; status: string; actual: number | null; reserved: number | null; at: string | null; reason: string | null }
const ADDS = new Set(["grant", "adjustment"]);
/** Credits a row consumed. A reservation is held, not spent; a grant or correction is not usage. */
export const creditsUsed = (c: AnalyticsCredit): number => ADDS.has(c.kind) || c.status === "reserved" ? 0 : Math.max(0, c.actual ?? 0);

export interface AnalyticsCall {
  id: string; kind: "provider_call" | "model_call"; provider: string; status: string; at: string | null; agentTask: string | null;
  /** Charge stated by the provider. */ actualUsd: number | null; /** Priced by Agentory. */ estimatedUsd: number | null; accepted: number | null;
}
/** The recorded cost of one call, preferring what the provider reported. null: no cost is recorded, which is not zero. */
export const callUsd = (c: AnalyticsCall): number | null => c.actualUsd ?? c.estimatedUsd;

export interface SpendSummary {
  calls: number; succeeded: number; failed: number; usd: number; reportedUsd: number; estimatedUsd: number;
  /** Calls with no recorded cost. The total does not include them. */
  unpriced: number;
  /** Over calls that recorded both a cost and how many results were accepted. */
  results: number; perResult: number | null; measured: number;
}
export function summarizeCalls(calls: readonly AnalyticsCall[]): SpendSummary {
  const s: SpendSummary = { calls: 0, succeeded: 0, failed: 0, usd: 0, reportedUsd: 0, estimatedUsd: 0, unpriced: 0, results: 0, perResult: null, measured: 0 };
  let measuredUsd = 0;
  for (const c of calls) {
    s.calls++;
    if (c.status === "succeeded" || c.status === "reused") s.succeeded++; else if (c.status === "failed" || c.status === "timed_out") s.failed++;
    const usd = callUsd(c);
    if (usd === null) { if (c.status !== "reused") s.unpriced++; } else { s.usd += usd; if (c.actualUsd !== null) s.reportedUsd += usd; else s.estimatedUsd += usd; }
    if (usd !== null && c.accepted !== null) { s.measured++; s.results += c.accepted; measuredUsd += usd; }
  }
  if (s.results > 0) s.perResult = measuredUsd / s.results;
  return s;
}
export function spendByProvider(calls: readonly AnalyticsCall[]): (SpendSummary & { provider: string })[] {
  const m = new Map<string, AnalyticsCall[]>();
  for (const c of calls) m.set(c.provider, [...(m.get(c.provider) ?? []), c]);
  return [...m].map(([provider, rows]) => ({ provider, ...summarizeCalls(rows) })).sort((a, b) => b.usd - a.usd || b.calls - a.calls);
}

/** Lisa's own scans keep their cost on the scan, not in the call ledger, so adding the two counts nothing twice. */
export interface AnalyticsScan { key: string; status: string; at: string | null; credits: number; providerUsd: number | null; modelUsd: number | null; verified: number | null }

export const usd = (n: number): string => n === 0 ? "$0" : n < 0.01 ? `$${n.toFixed(4)}` : n < 1000 ? `$${n.toFixed(2)}` : `$${Math.round(n).toLocaleString("en-US")}`;
export const share = (n: number, of: number): string => of > 0 ? `${Math.round((n / of) * 100)}%` : "";
export const duration = (hours: number): string => hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : hours < 48 ? `${Math.round(hours * 10) / 10} h` : `${Math.round(hours / 24)} days`;
