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
import { canonicalRows } from "./lisa/canonical.ts";
import { atlasVerification } from "./executiveBriefContext.ts";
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
/**
 * One ATLAS discovery's companies as RECORDED in this workspace (lead_candidates, lead_type
 * 'lead_pipeline', grouped by the discovery's plan id). Counts and canonical ids only — no names,
 * no provider payload — so any agent can refer to an existing batch without re-searching.
 */
export interface LeadBatch {
  plan_id: string;
  companies: number;
  newest_at: string | null;
  /** ATLAS verdicts, read the way ORION's brief reads them (executiveBriefContext.atlasVerification). */
  verified: number; pending: number; rejected: number;
  /** Canonical account ids of this batch (bounded). */
  account_ids: string[];
}
export interface WorkforceIntelligence {
  signals: SignalBrief[];
  scans: ScanBrief[] | null;   // null = the scan ledger is not installed on this project
  plans: PlanBrief[] | null;   // null = monitoring plans are not installed
  has_fixtures: boolean;
  /** Only when asked for (`opts.leads`): undefined = not loaded, null = the read failed. */
  lead_batches?: LeadBatch[] | null;
}

/** ATLAS discovery leads: the verdict/qualification paths ORION's brief reads, never the whole raw. */
export const ATLAS_LEAD_COLUMNS = "id, account_id, plan_id, status, lead_type, created_at, raw_plan_id:raw->agentory_pipeline->>plan_id, atlas_verdict:raw->agentory_pipeline->company_verification->>verdict, atlas_verified_at:raw->agentory_pipeline->company_verification->>verified_at, atlas_qualification:raw->agentory_pipeline->statuses->>qualification";
const LEAD_ROWS = 200, MAX_BATCHES = 10, BATCH_ACCOUNT_IDS = 25;

/** Group ATLAS discovery rows into batches, newest discovery first. PURE. */
export function leadBatches(rows: ReadonlyArray<Record<string, unknown>>, workspaceId: string): LeadBatch[] {
  const by = new Map<string, LeadBatch>();
  for (let r of rows) {
    if (r.workspace_id !== undefined && r.workspace_id !== workspaceId) continue;
    if (r.lead_type !== "lead_pipeline") continue;
    // The aliased JSON paths (ATLAS_LEAD_COLUMNS); a reader that returns whole rows carries `raw`.
    const ap = ((r.raw as Record<string, unknown> | null | undefined)?.agentory_pipeline ?? {}) as { plan_id?: unknown; company_verification?: { verdict?: unknown }; statuses?: { qualification?: unknown } };
    if (r.atlas_verdict === undefined && ap.company_verification?.verdict) r = { ...r, atlas_verdict: ap.company_verification.verdict };
    if (r.atlas_qualification === undefined && ap.statuses?.qualification) r = { ...r, atlas_qualification: ap.statuses.qualification };
    const plan = (typeof r.plan_id === "string" && r.plan_id) || (typeof r.raw_plan_id === "string" && r.raw_plan_id) || (typeof ap.plan_id === "string" && ap.plan_id) || null;
    if (!plan) continue;
    const b = by.get(plan) ?? { plan_id: plan, companies: 0, newest_at: null, verified: 0, pending: 0, rejected: 0, account_ids: [] };
    b.companies++;
    const at = typeof r.created_at === "string" ? r.created_at : null;
    if (at && (!b.newest_at || at > b.newest_at)) b.newest_at = at;
    const v = atlasVerification(r);
    if (r.atlas_verdict === "rejected" || /reject|disqualif|excluded/i.test(String(r.status ?? ""))) b.rejected++;
    else if (v?.verification === "verified") b.verified++;
    else b.pending++;
    if (typeof r.account_id === "string" && b.account_ids.length < BATCH_ACCOUNT_IDS && !b.account_ids.includes(r.account_id)) b.account_ids.push(r.account_id);
    by.set(plan, b);
  }
  return [...by.values()].sort((a, b) => String(b.newest_at ?? "").localeCompare(String(a.newest_at ?? ""))).slice(0, MAX_BATCHES);
}

/** The recorded-companies block (only when lead batches were loaded). */
export function renderLeadBatches(batches: readonly LeadBatch[] | null | undefined): string | null {
  if (batches === undefined) return null;
  if (batches === null) return "Recorded companies (ATLAS): could not be read just now. Do not say there are none.";
  if (!batches.length) return "Recorded companies (ATLAS): no ATLAS discovery has saved companies in this workspace.";
  return [
    "Recorded companies (ATLAS discoveries saved in this workspace, newest first; each is one batch with its own criteria):",
    ...batches.map((b, i) => `- ${i === 0 ? "latest discovery" : "earlier discovery"} ${b.plan_id.slice(0, 8)} · ${b.newest_at?.slice(0, 10) ?? "?"} · ${b.companies} compan${b.companies === 1 ? "y" : "ies"} (${b.verified} verified, ${b.pending} not verified yet, ${b.rejected} rejected)`),
    "These companies EXIST in the workspace and are resolved by Agentory server-side. Never say they are unavailable and never ask the user to list or paste them.",
  ].join("\n");
}

const SIGNAL_COLUMNS = "id, workspace_id, signal_type, signal_category, origin, subject_type, subject_key, account_id, occurred_at, occurred_at_basis, observed_at, verification_status, confidence, provider, source_url, lifecycle_status, dedupe_key, normalized_value";

export async function loadWorkforceIntelligence(db: IntelDb, workspaceId: string, opts: {
  limit?: number; size?: { min: number | null; max: number | null } | null;
  /** Also read ATLAS's recorded discovery batches (only for turns that act on existing companies). */
  leads?: boolean;
} = {}): Promise<WorkforceIntelligence> {
  const limit = Math.min(Math.max(opts.limit ?? 10, 1), 30);
  const safe = (q: PromiseLike<{ data: unknown; error: unknown }>) =>
    Promise.resolve(q).catch(() => ({ data: null, error: true as unknown }));
  const signalQ = db.from("signal_events").select(SIGNAL_COLUMNS)
    .eq("workspace_id", workspaceId).eq("lifecycle_status", "active")
    // Read past the limit so duplicates of one event are folded before the limit applies (V2.2).
    .order("observed_at", { ascending: false }).limit(Math.min(limit * 3, 90));
  const runQ = db.from("lisa_scan_runs").select("run_key, subject_key, trigger, status, counts, credits, provider_calls, started_at, finished_at")
    .eq("workspace_id", workspaceId)
    .order("started_at", { ascending: false }).limit(5);
  const planQ = db.from("monitoring_plans").select("id, title, status, frequency, kind")
    .eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).limit(10);
  const leadQ = opts.leads
    ? db.from("lead_candidates").select(ATLAS_LEAD_COLUMNS).eq("workspace_id", workspaceId).eq("lead_type", "lead_pipeline")
      .order("created_at", { ascending: false }).limit(LEAD_ROWS)
    : null;
  const [sig, runs, plans, leadRows] = await Promise.all([safe(signalQ), safe(runQ), safe(planQ), leadQ ? safe(leadQ) : Promise.resolve(null)]);
  const rows = ((sig.error ? [] : (sig.data ?? [])) as CanonicalSignalRow[]).filter((r) => r.workspace_id === workspaceId);
  // Every evidence row of these events (LISA stores evidence only in signal_event_evidence), scoped to
  // this workspace. A failed read keeps the primary source only — never an error for the answer.
  const ids = rows.map((r) => r.id).filter(Boolean);
  const ev = ids.length
    ? await safe(db.from("signal_event_evidence").select("signal_event_id, source_url, normalized_value")
      .eq("workspace_id", workspaceId).in("signal_event_id", ids).limit(500))
    : { data: [], error: null };
  // One real-world event = one signal (canonical.ts): duplicates' sources join the representative.
  const withEvidence = canonicalRows(withEvidenceRows(rows, ev.error ? [] : (ev.data ?? []) as EvidenceRowLike[])).slice(0, limit);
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
  const lead_batches = leadRows === null ? undefined
    : leadRows.error ? null : leadBatches((leadRows.data ?? []) as Array<Record<string, unknown>>, workspaceId);
  return { signals, scans, plans: planList, has_fixtures: signals.some((b) => b.is_fixture), ...(lead_batches !== undefined ? { lead_batches } : {}) };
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
    ...(renderLeadBatches(i.lead_batches) ? ["", renderLeadBatches(i.lead_batches)!] : []),
    "",
    renderSignalBriefs(i.signals),
    ...(i.has_fixtures ? ["", FIXTURE_RULES] : []),
    "</shared_intelligence>",
  ].join("\n");
}
