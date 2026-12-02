// SHARED WORKFORCE INTELLIGENCE (cross-agent synchronization, 2026-12-01).
//
// The one read every agent turn uses for recorded market intelligence, so LISA, ORION, ATLAS and
// LYRA see the SAME canonical events, in a NEW conversation, without relying on earlier messages:
//   signal_events     the canonical recorded events (signalHandoff.signalBrief: fixture status,
//                     provenance, verification, every scoring contribution, gaps, actions)
//   lisa_scan_runs    what scans actually ran (when, which plan, fixture or provider, stored, credits)
//   monitoring_plans  what is planned / approved / active
// Durable business context stays in the Company Brain (loaded separately); market events are NOT
// copied into Brain memory. Workspace-scoped on every query; the caller has already verified
// membership. Read-only, no provider call, no model call.
import { signalBrief, renderSignalBriefs, FIXTURE_RULES, type SignalBrief, type CanonicalSignalRow, withEvidenceRows, type EvidenceRowLike } from "./signalHandoff.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the minimal Supabase query-builder shape this module reads through
export type IntelDb = { from(t: string): any };

export interface ScanBrief {
  run_key: string; subject: string; trigger: string; status: string; started_at: string | null; finished_at: string | null;
  stored: number | null; credits: number; provider_calls: number; plan_id: string | null; fixture: boolean;
  /** Of the events processed: created now, and merged into an existing event (no duplicate created). */
  new_events?: number | null; merged?: number | null;
}
export interface PlanBrief { id: string; title: string; status: string; frequency: string | null; kind: string | null }
export interface WorkforceIntelligence {
  signals: SignalBrief[];
  scans: ScanBrief[] | null;   // null = the scan ledger is not installed on this project
  plans: PlanBrief[] | null;   // null = monitoring plans are not installed
  has_fixtures: boolean;
}

const SIGNAL_COLUMNS = "id, workspace_id, signal_type, signal_category, origin, subject_type, subject_key, account_id, occurred_at, occurred_at_basis, observed_at, verification_status, confidence, provider, source_url, lifecycle_status, dedupe_key, normalized_value";

export async function loadWorkforceIntelligence(db: IntelDb, workspaceId: string, opts: {
  limit?: number; size?: { min: number | null; max: number | null } | null;
} = {}): Promise<WorkforceIntelligence> {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 30);
  const safe = (q: PromiseLike<{ data: unknown; error: unknown }>) =>
    Promise.resolve(q).catch(() => ({ data: null, error: true as unknown }));
  const signalQ = db.from("signal_events").select(SIGNAL_COLUMNS)
    .eq("workspace_id", workspaceId).eq("lifecycle_status", "active")
    .order("observed_at", { ascending: false }).limit(limit);
  const runQ = db.from("lisa_scan_runs").select("run_key, subject_key, trigger, status, counts, credits, provider_calls, started_at, finished_at")
    .eq("workspace_id", workspaceId)
    .order("started_at", { ascending: false }).limit(5);
  const planQ = db.from("monitoring_plans").select("id, title, status, frequency, kind")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).limit(10);
  const [sig, runs, plans] = await Promise.all([safe(signalQ), safe(runQ), safe(planQ)]);
  const rows = ((sig.error ? [] : (sig.data ?? [])) as CanonicalSignalRow[]).filter((r) => r.workspace_id === workspaceId);
  // Every evidence row of these events (LISA stores evidence only in signal_event_evidence), scoped to
  // this workspace. A failed read keeps the primary source only — never an error for the answer.
  const ids = rows.map((r) => r.id).filter(Boolean);
  const ev = ids.length
    ? await safe(db.from("signal_event_evidence").select("signal_event_id, source_url, normalized_value")
      .eq("workspace_id", workspaceId).in("signal_event_id", ids).limit(500))
    : { data: [], error: null };
  const withEvidence = withEvidenceRows(rows, ev.error ? [] : (ev.data ?? []) as EvidenceRowLike[]);
  // Workspace isolation, enforced again on the output.
  const signals = withEvidence.map((r) => signalBrief(r, { size: opts.size ?? null }));
  const scans = runs.error ? null : ((runs.data ?? []) as Array<Record<string, unknown>>).map((r): ScanBrief => {
    const counts = (r.counts ?? {}) as Record<string, unknown>;
    const key = String(r.run_key ?? "");
    const planId = key.match(/^plan:([0-9a-f-]{36}):/i)?.[1] ?? null;
    return { run_key: key, subject: String(r.subject_key ?? ""), trigger: String(r.trigger ?? ""), status: String(r.status ?? ""),
      started_at: (r.started_at as string) ?? null, finished_at: (r.finished_at as string) ?? null,
      stored: typeof counts.stored === "number" ? counts.stored : typeof counts.events === "number" ? counts.events : null,
      new_events: typeof counts.new === "number" ? counts.new : null,
      merged: typeof counts.duplicate === "number" || typeof counts.updated === "number" ? Number(counts.duplicate ?? 0) + Number(counts.updated ?? 0) : null,
      credits: Number(r.credits ?? 0), provider_calls: Number(r.provider_calls ?? 0), plan_id: planId,
      fixture: isFixtureRun(r, signals) };
  });
  const planList = plans.error ? null : ((plans.data ?? []) as Array<Record<string, unknown>>)
    .map((p) => ({ id: String(p.id), title: String(p.title ?? ""), status: String(p.status ?? ""), frequency: (p.frequency as string) ?? null, kind: (p.kind as string) ?? null }));
  return { signals, scans, plans: planList, has_fixtures: signals.some((b) => b.is_fixture) };
}

/**
 * Was this run fixture mode? Evidence first: the events it stored (observed inside its window) are
 * fixture rows. Fallback: queries were answered but nothing was charged — a real provider always
 * charges, fixture mode never does (lisa-monitor's fixture budget reserves no credit).
 */
function isFixtureRun(r: Record<string, unknown>, signals: readonly SignalBrief[]): boolean {
  const start = Date.parse(String(r.started_at ?? "")), end = Date.parse(String(r.finished_at ?? r.started_at ?? ""));
  if (Number.isFinite(start) && Number.isFinite(end)) {
    const inRun = signals.filter((b) => { const t = Date.parse(b.detected_at ?? ""); return Number.isFinite(t) && t >= start - 1000 && t <= end + 1000; });
    if (inRun.length) return inRun.every((b) => b.is_fixture);
  }
  return Number(r.credits ?? 0) === 0 && Number(r.provider_calls ?? 0) > 0 && signals.some((b) => b.is_fixture);
}

export function renderScans(scans: readonly ScanBrief[] | null, plans: readonly PlanBrief[] | null): string {
  const lines: string[] = [];
  if (scans === null) lines.push("Scan history: not available on this project.");
  else if (!scans.length) lines.push("Scan history: no LISA scan has run in this workspace.");
  else {
    lines.push("Scan history (LISA, newest first):");
    for (const s of scans) {
      const plan = s.plan_id && plans ? plans.find((p) => p.id === s.plan_id) : null;
      lines.push(`- ${s.finished_at ?? s.started_at ?? "?"} · ${s.trigger === "on_demand" ? "one-time run" : "scheduled run"}${plan ? ` of plan "${plan.title}"` : s.plan_id ? " of an approved plan" : ""} · status ${s.status} · ${s.stored ?? "?"} event(s) processed${s.new_events != null || s.merged != null ? ` (${s.new_events ?? 0} new, ${s.merged ?? 0} merged into existing events — no duplicate created)` : ""} · ${s.fixture ? `${s.provider_calls} quer${s.provider_calls === 1 ? "y" : "ies"} answered by the fixture source (no real provider)` : `${s.provider_calls} provider call(s)`} · ${s.credits} credit(s)${s.fixture ? " · FIXTURE MODE (synthetic test data)" : ""}`);
    }
  }
  if (plans === null) lines.push("Monitoring plans: not available on this project.");
  else lines.push(plans.length
    ? `Monitoring plans: ${plans.map((p) => `"${p.title}" (${p.status}${p.frequency === "once" ? ", one-time" : p.frequency ? `, ${p.frequency}` : ""})`).join("; ")}. Recurring monitoring runs only for ACTIVE plans.`
    : "Monitoring plans: none.");
  return lines.join("\n");
}

/** The shared block for any agent's system prompt. */
export function renderWorkforceIntelligence(i: WorkforceIntelligence): string {
  return [
    "<shared_intelligence source=\"canonical signal store + LISA scan ledger\">",
    "These are RECORDED results, read from the workspace's stores for this answer (not fetched from the web).",
    "Reading recorded results is always possible, even when starting new agent work is not enabled.",
    renderScans(i.scans, i.plans),
    "",
    renderSignalBriefs(i.signals),
    ...(i.has_fixtures ? ["", FIXTURE_RULES] : []),
    "</shared_intelligence>",
  ].join("\n");
}
