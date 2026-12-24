// SCALABLE COMPANY DISCOVERY: one walk over a broad company search, page by page (2026-12-24).
//
// harvestapi/linkedin-company-search returns at most 100 companies per run (PIPELINE_ACTORS caps
// maxItems at 100), and re-running the same input returns the same companies. Our compiled input
// has no page parameter, and none is assumed (the actor's paging is not verified). So a discovery
// larger than one run is walked by SLICES of the same search, each a narrowing of it:
//
//   slice "all"            the request's own input, unchanged — the first page, exactly as before
//   slice "i:<id>|s:<band>"  one LinkedIn industry id × one size band of that SAME input
//
// A slice is a strict narrowing (same locations, one of the request's own industry ids, one of
// its own size bands): the walk can never search wider than the approved request.
//
// Bounded: one slice per approved plan (≤100 companies, the plan's own worst case); at most
// `MAX_WALK_SLICES` slices per walk. A slice that returned fewer rows than its maximum is
// EXHAUSTED; one that returned its maximum is SATURATED (more companies may exist there: the
// walk says so and moves on — a finer split, by location, is not attempted).
//
// Persistent: the state is stored with the run's Workbench plan (`task_plans.plan.lead_pipeline.walk`,
// an existing JSON column — no migration) and loaded by `walk_id`. The NEXT slice is bound into the
// next plan's hash, so an approval names one exact slice; a walk that moved on between plan and run
// is refused as "plan changed", never bought twice.
//
// Cancellation: a cancelled walk plans and runs nothing more. A purchase already made is kept.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { HarvestCompanySearchInput } from "../hiringActorInputs.ts";

export const WALK_VERSION = "atlas-walk-1" as const;
/** The most slices one walk may search (12 industry × band slices fit; a bound, not a target). */
export const MAX_WALK_SLICES = 40;
/** The most ruled-out company pages a walk remembers (≈30 bytes each in the plan JSON). */
export const MAX_WALK_RULED_OUT = 5000;

export interface WalkSlice { key: string; industryIds: string[]; companySize: string[] }
export interface SearchedSlice { key: string; rows: number; max: number; saturated: boolean; plan_id: string | null; at: string }
export interface WalkState {
  version: typeof WALK_VERSION;
  walk_id: string;
  /** The search this walk is over (locations, industry ids, size bands; never maxItems). A different search is a different walk. */
  base: string;
  searched: SearchedSlice[];
  /** Companies this walk has seen (new + already in the workspace): a count, not a list. */
  seen: number;
  /**
   * Company pages an earlier slice of THIS walk already ruled out (rejected, so never saved and
   * invisible to the workspace's own records). A later slice that finds them again buys nothing
   * for them. LinkedIn slugs only; capped at MAX_WALK_RULED_OUT (oldest dropped).
   */
  ruled_out?: string[];
  cancelled: { at: string; by: string | null } | null;
}

const sorted = (xs: readonly string[] | undefined) => [...new Set(xs ?? [])].sort();
/** The search a walk is over, as a stable string (maxItems excluded). */
export function walkBase(input: HarvestCompanySearchInput): string {
  return JSON.stringify({ q: input.searchQuery ?? null, l: sorted(input.locations), i: sorted(input.industryIds), s: sorted(input.companySize) });
}

/** Every slice of a search, in walk order: the whole search first, then industry × size band. */
export function slicesFor(input: HarvestCompanySearchInput): WalkSlice[] {
  const ids = sorted(input.industryIds), bands = sorted(input.companySize);
  const all: WalkSlice = { key: "all", industryIds: ids, companySize: bands };
  // Nothing to narrow by: the whole search is the only page.
  if (ids.length + bands.length <= 1 || (ids.length <= 1 && bands.length <= 1)) return [all];
  const out: WalkSlice[] = [all];
  for (const i of ids.length ? ids : [null]) for (const s of bands.length ? bands : [null]) {
    out.push({ key: `i:${i ?? "*"}|s:${s ?? "*"}`, industryIds: i ? [i] : ids, companySize: s ? [s] : bands });
  }
  return out.slice(0, MAX_WALK_SLICES);
}

/** The search input for one slice: the request's own input, narrowed — never widened. */
export function sliceInput(input: HarvestCompanySearchInput, s: WalkSlice): HarvestCompanySearchInput {
  if (s.key === "all") return input;
  const ids = new Set(input.industryIds ?? []), bands = new Set(input.companySize ?? []);
  if (!s.industryIds.every((i) => ids.has(i)) || !s.companySize.every((b) => bands.has(b))) throw new Error(`slice ${s.key} is not a narrowing of the search`);
  return { ...input, ...(s.industryIds.length ? { industryIds: [...s.industryIds] } : {}), ...(s.companySize.length ? { companySize: [...s.companySize] } : {}) };
}

export type NextSlice =
  | { status: "next"; slice: WalkSlice; position: number; total: number }
  | { status: "complete"; reason: string }
  | { status: "cancelled"; reason: string }
  | { status: "different_search"; reason: string };

/** What the walk searches next. A new walk (no state) starts with the whole search. */
export function nextSlice(state: WalkState | null, input: HarvestCompanySearchInput): NextSlice {
  const all = slicesFor(input);
  if (!state) return { status: "next", slice: all[0], position: 1, total: all.length };
  if (state.cancelled) return { status: "cancelled", reason: `this discovery was cancelled on ${state.cancelled.at.slice(0, 10)}: nothing more is planned or bought` };
  if (state.base !== walkBase(input)) {
    return { status: "different_search", reason: "this walk is over a different search (the request's locations, industries or size changed): start a new walk_id for the new search" };
  }
  const done = new Set(state.searched.map((s) => s.key));
  const whole = state.searched.find((s) => s.key === "all");
  // The whole search came back below its maximum: there is nothing more to find in it.
  if (whole && !whole.saturated) return { status: "complete", reason: `the search is exhausted: it returned ${whole.rows} of at most ${whole.max} companies` };
  const i = all.findIndex((s) => !done.has(s.key));
  if (i < 0) {
    const sat = state.searched.filter((s) => s.key !== "all" && s.saturated).map((s) => s.key);
    return { status: "complete", reason: `every slice of the search was searched${sat.length ? `; ${sat.length} returned the maximum, so more companies may exist there (narrow the request by location to reach them)` : ""}` };
  }
  return { status: "next", slice: all[i], position: i + 1, total: all.length };
}

/** The walk after one slice was searched. */
export function advanceWalk(state: WalkState | null, o: { walkId: string; input: HarvestCompanySearchInput; slice: WalkSlice; rows: number; max: number; newCompanies: number; planId: string | null; now: Date; ruledOut?: readonly string[] }): WalkState {
  const base = state ?? { version: WALK_VERSION, walk_id: o.walkId, base: walkBase(o.input), searched: [], seen: 0, cancelled: null };
  const ruled = [...new Set([...(base.ruled_out ?? []), ...(o.ruledOut ?? [])])].slice(-MAX_WALK_RULED_OUT);
  return {
    ...base,
    ...(ruled.length ? { ruled_out: ruled } : {}),
    searched: [...base.searched.filter((s) => s.key !== o.slice.key), { key: o.slice.key, rows: o.rows, max: o.max, saturated: o.rows >= o.max, plan_id: o.planId, at: o.now.toISOString() }],
    seen: base.seen + o.rows,
  };
}

export function cancelWalk(state: WalkState | null, o: { walkId: string; by: string | null; now: Date }): WalkState {
  const base = state ?? { version: WALK_VERSION, walk_id: o.walkId, base: "", searched: [], seen: 0, cancelled: null };
  return base.cancelled ? base : { ...base, cancelled: { at: o.now.toISOString(), by: o.by } };
}

/** A stored walk, read defensively (null when absent or not a walk). */
export function readWalk(v: unknown): WalkState | null {
  const o = v && typeof v === "object" ? v as Record<string, unknown> : null;
  if (!o || o.version !== WALK_VERSION || typeof o.walk_id !== "string" || typeof o.base !== "string" || !Array.isArray(o.searched)) return null;
  return o as unknown as WalkState;
}

export interface WalkStore {
  load(workspaceId: string, walkId: string): Promise<WalkState | null>;
  /** Cancel: recorded on the walk's latest plan (or a plan row of its own when none exists). */
  cancel(workspaceId: string, walkId: string, state: WalkState): Promise<void>;
}
export function memoryWalkStore(): WalkStore & { rows: Map<string, WalkState>; save(ws: string, s: WalkState): void } {
  const rows = new Map<string, WalkState>();
  return {
    rows,
    load: (w, id) => Promise.resolve(rows.has(`${w}:${id}`) ? structuredClone(rows.get(`${w}:${id}`)!) : null),
    cancel: (w, id, s) => { rows.set(`${w}:${id}`, structuredClone(s)); return Promise.resolve(); },
    save: (w, s) => { rows.set(`${w}:${s.walk_id}`, structuredClone(s)); },
  };
}

// ── HOSTED STORE: the walk lives on its plans' `task_plans.plan.lead_pipeline` JSON (no migration) ──
// `admin` is the service-role client, used only after the handler's membership and role checks.
// Every read and write is scoped to the workspace. Not yet exercised against a live database.
type Admin = SupabaseClient;
const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

export function supabaseWalkStore(admin: Admin): WalkStore & { save(workspaceId: string, state: WalkState, planId: string | null): Promise<void> } {
  const latest = async (workspaceId: string, walkId: string) => {
    const { data, error } = await admin.from("task_plans").select("id, plan").eq("workspace_id", workspaceId)
      .eq("plan->lead_pipeline->>walk_id", walkId).order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (error) throw new Error(`walk read failed: ${error.message}`);
    return data as { id: string; plan: unknown } | null;
  };
  const write = async (workspaceId: string, planId: string, plan: unknown, state: WalkState) => {
    const p = asObj(plan);
    const next = { ...p, lead_pipeline: { ...asObj(p.lead_pipeline), walk_id: state.walk_id, walk: state } };
    const { error } = await admin.from("task_plans").update({ plan: next }).eq("id", planId).eq("workspace_id", workspaceId);
    if (error) throw new Error(`walk write failed: ${error.message}`);
  };
  return {
    async load(workspaceId, walkId) {
      const row = await latest(workspaceId, walkId);
      return row ? readWalk(asObj(asObj(row.plan).lead_pipeline).walk) : null;
    },
    async cancel(workspaceId, walkId, state) {
      const row = await latest(workspaceId, walkId);
      if (!row) throw new Error("no plan holds this walk");
      await write(workspaceId, row.id, row.plan, state);
    },
    async save(workspaceId, state, planId) {
      if (!planId) throw new Error("the run has no Workbench plan to store its progress on");
      const { data, error } = await admin.from("task_plans").select("id, plan").eq("id", planId).eq("workspace_id", workspaceId).maybeSingle();
      if (error || !data) throw new Error(`walk plan read failed: ${error?.message ?? "not found"}`);
      await write(workspaceId, planId, (data as { plan: unknown }).plan, state);
    },
  };
}

/** LEAD_PIPELINE_DISCOVERY_WALKS: continuation and cancellation of company-search walks. Off by default. */
export const DISCOVERY_WALKS_FLAG = "LEAD_PIPELINE_DISCOVERY_WALKS";
export const discoveryWalksEnabled = (read: (k: string) => string | undefined) => ["1", "true", "yes", "on"].includes((read(DISCOVERY_WALKS_FLAG) ?? "").trim().toLowerCase());
