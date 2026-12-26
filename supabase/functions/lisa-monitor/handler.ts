// lisa-monitor — the LISA V2 endpoint. DISABLED BY DEFAULT.
//
// Every request answers 409 `lisa_v2_disabled` unless LISA_V2_ENABLED=true (and, when
// LISA_V2_WORKSPACES is set, the workspace is listed in it),
// before any credential, row or provider is touched. It must stay off in every
// hosted environment until the security phase revokes the browser write grants
// on the signal tables (docs/plans/lisa-v2/README.md → Deployment readiness).
//
//   weekly      member (read)          the top-5 weekly digest, recomputed against the current Brain
//   signals     member (read)          LISA signals with the downstream contract (verification, lifecycle, relevance)
//   scan_now    editor/admin/owner     on-demand scan of ≤ 3 watches; credits reserved per call;
//                                      a request_id makes a retry idempotent (same run keys → already_done)
//   run_plan    editor/admin/owner     ONE-TIME run of an APPROVED/active monitoring plan (Signals recovery);
//                                      drafts never run; request_id makes a retry idempotent
//   transition  editor/admin/owner     dismiss / dispute / retract / restore, through lisa_signal_transition
//                                      (session + membership locked, role re-checked in the transaction)
//   tick        service key only       one scheduled sweep for one workspace; ALSO needs
//                                      LISA_V2_SCHEDULE_ENABLED=true. No cron is created anywhere.
//   status      member (read)          provider readiness (secret NAMES only), fixture mode, per-run caps,
//                                      verified prices, schedule flag and emergency stop — nothing runs
//
// EMERGENCY STOP: LISA_EMERGENCY_STOP=true refuses scan_now / run_plan / tick before anything is
// claimed or charged, and a run already in progress stops before its next provider call.
// COST CAPS (provider mode): every run has a hard request cap (LISA_RUN_MAX_REQUESTS, default 15) and
// a USD cap (LISA_RUN_MAX_USD, default 1.00), checked on a worst-case estimate BEFORE the run and
// reserved before every call. An unknown or expired price refuses the run (fail-closed).
// JOB POSTINGS: only when LISA_JOBS_PROVIDER=apify and LISA_APIFY_API_TOKEN is set; never a fallback.
// CREDENTIALS: LISA reads only LISA_FIRECRAWL_API_KEY / LISA_APIFY_API_TOKEN, and a live provider runs
// only for workspaces in LISA_PROVIDER_WORKSPACES (never a fixture workspace). The shared
// FIRECRAWL_API_KEY / APIFY_API_TOKEN (ATLAS, Radar, chat) are never read here.
//
// Sources (fixtureMode.ts): Firecrawl when LISA_FIRECRAWL_API_KEY is set and the workspace is authorized; synthetic fixtures ONLY when
// LISA_FIXTURE_MODE=true AND the workspace is in LISA_FIXTURE_WORKSPACES; otherwise scan_now and
// run_plan answer 409 provider_not_configured — nothing runs, nothing is charged.
//
// Roles come from the same rule as the Company Brain (brainRole.ts). A viewer
// can read; only an editor or above can spend credits or change a lifecycle.

import { canBrain, normalizeWorkspaceRole, type BrainPermission } from "../_shared/brainRole.ts";
import { sessionIdFromBearer } from "../_shared/brainWriter.ts";
import { competitorProposalsFromMonitoring, submitProposals } from "../_shared/lisaBrainProposals.ts";
import { resolveCreditEnforcement, type CreditDb } from "../_shared/creditAuthorization.ts";
import { priceFor } from "../_shared/creditPricing.ts";
import {
  effectiveWatchlist, onDemandRunKey, runWatch, tickWorkspace, watchKey, type MonitoringSubjectRow, type WatchRunResult,
} from "../_shared/lisa/orchestrator.ts";
import { rpcSignalStore } from "../_shared/lisa/persistence.ts";
import { countingBudget, firecrawlSource, ledgerBudget } from "../_shared/lisa/providers.ts";
import { toAgentSignal, weeklyDigest } from "../_shared/lisa/weekly.ts";
import { loadBrain, storedLisaRows } from "../_shared/lisa/reads.ts";
import type { SearchSource } from "../_shared/lisa/types.ts";
import { selectLisaSource, sourceReadingEnabled, sourceReadingMode, watchFromPlan, type PlanRow } from "../_shared/lisa/fixtureMode.ts";
import { cachedSourceFacts } from "../_shared/lisa/reads.ts";
import { firecrawlPageSource, type PageSource } from "../_shared/lisa/providers.ts";
import type { FactModel, SourceReader } from "../_shared/lisa/sourceReading.ts";
import { sharedFactModel } from "../_shared/lisa/factModel.ts";
import { gptLogger } from "../_shared/gptProvider.ts";
import type { EventFactsV1 } from "../_shared/lisa/eventFacts.ts";
import { apifyJobsSource, LISA_JOBS_KEY, LISA_SEARCH_KEY, providerReadiness } from "../_shared/lisa/providers.ts";
import { estimateRun, PRICE_TABLE, priceFor as usdPriceFor, RunCostMeter, type RunCaps } from "../_shared/lisa/costModel.ts";
import { planJobSearch, industryRotationEnabled, planQueries } from "../_shared/lisa/collectors.ts";
import { collectContext, type PassInput } from "../_shared/lisa/pipeline.ts";
import type { JobPostingSource, WatchSubject } from "../_shared/lisa/types.ts";
import type { SharedBrainContext } from "../_shared/companyBrainContextLoader.ts";
import { planTargetProblem } from "../_shared/monitorTargetGuard.ts";
import { planInstructionProblem } from "../_shared/monitoringInstructions.ts";
// Fixture mode answers from synthetic data: no credit is reserved or charged, and the run is capped.
const FIXTURE_QUERY_CAP = 30;

export const MAX_ON_DEMAND_WATCHES = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AdminClient = { from(table: string): any; rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export interface LisaDeps {
  env(key: string): string | undefined;
  admin: AdminClient;
  /** Resolves a bearer token to a user id (auth.getUser), or null. */
  userIdFor(token: string): Promise<string | null>;
  /** The collection provider; Firecrawl in production, recorded fixtures in tests. */
  source?: SearchSource;
  /** Structured job-postings provider (test seam; production builds it from the env). */
  jobSource?: JobPostingSource;
  /** V2.2 test seams: the page reader and the fact model (production: Firecrawl scrape + the shared model). */
  pageSource?: PageSource;
  factModel?: FactModel;
  now?: () => Date;
}

/** Search sources requested per Firecrawl query (news + web), each billed separately. */
export const SOURCES_PER_QUERY = 2;
export const SEARCH_LIMIT = 5;
export const JOB_MAX_RESULTS = 25;

export function runCaps(env: (k: string) => string | undefined): RunCaps {
  const n = Number(env("LISA_RUN_MAX_REQUESTS"));
  const usdRaw = env("LISA_RUN_MAX_USD");
  const usd = usdRaw === undefined || usdRaw === "" ? 1 : Number(usdRaw);
  // V2.2 source reading: pages are a HARD cap (default 6, at most 20); model USD an ESTIMATED cap
  // (default $0.03, at most $0.50). Both are 0 while LISA_SOURCE_READING_ENABLED is not "true".
  const reading = sourceReadingEnabled(env);
  const pRaw = env("LISA_RUN_MAX_PAGES"), p = Number(pRaw);
  const mRaw = env("LISA_RUN_MAX_MODEL_USD"), m = Number(mRaw);
  // Combined provider + model ceiling (estimated, reserved at worst case). Unset = none; malformed = 0.
  const tRaw = env("LISA_RUN_MAX_TOTAL_USD"), t = Number(tRaw);
  return {
    max_requests: Number.isInteger(n) && n > 0 && n <= 50 ? n : 15,
    // A malformed USD cap is treated as the strictest safe value (0): nothing paid runs.
    max_usd: Number.isFinite(usd) && usd >= 0 ? usd : 0,
    max_pages: !reading ? 0 : pRaw === undefined || pRaw === "" ? DEFAULT_MAX_PAGES : Number.isInteger(p) && p >= 0 && p <= 20 ? p : 0,
    max_model_usd: !reading || sourceReadingMode(env) === "rules" ? 0 : mRaw === undefined || mRaw === "" ? DEFAULT_MAX_MODEL_USD : Number.isFinite(m) && m >= 0 && m <= 0.5 ? m : 0,
    max_total_usd: tRaw === undefined || tRaw === "" ? null : Number.isFinite(t) && t >= 0 && t <= 5 ? t : 0,
  };
}
export const DEFAULT_MAX_PAGES = 6;
export const DEFAULT_MAX_MODEL_USD = 0.03;
/** Candidate cap per run (LISA_RUN_MAX_CANDIDATES, default 30, 1–200). */
export function maxCandidates(env: (k: string) => string | undefined): number {
  const n = Number(env("LISA_RUN_MAX_CANDIDATES"));
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 30;
}
export const emergencyStopped = (env: (k: string) => string | undefined) => env("LISA_EMERGENCY_STOP") === "true";

/** The real-world extras for a run: jobs source (explicit), cost meter, stop check, sizing. */
/** The env names LISA's provider selection may read (never the shared provider keys' values). */
function lisaEnv(env: (k: string) => string | undefined): Record<string, string | undefined> {
  return {
    [LISA_SEARCH_KEY]: env(LISA_SEARCH_KEY), [LISA_JOBS_KEY]: env(LISA_JOBS_KEY), LISA_SEARCH_PROVIDER: env("LISA_SEARCH_PROVIDER"),
    LISA_JOBS_PROVIDER: env("LISA_JOBS_PROVIDER"), APIFY_ACTOR_JOBS: env("APIFY_ACTOR_JOBS"),
    LISA_PROVIDER_WORKSPACES: env("LISA_PROVIDER_WORKSPACES"), LISA_FIXTURE_WORKSPACES: env("LISA_FIXTURE_WORKSPACES"),
    // Presence only (reported as "ignored"); LISA never sends these.
    FIRECRAWL_API_KEY: env("FIRECRAWL_API_KEY") ? "set" : undefined, APIFY_API_TOKEN: env("APIFY_API_TOKEN") ? "set" : undefined,
  };
}

function providerExtras(deps: LisaDeps, workspaceId: string, watch: WatchSubject, brain: SharedBrainContext | null, now: Date, mode: "provider" | "fixture",
  reading?: { run_key: string; cached: Map<string, EventFactsV1> | null; price: number } | null):
  { extras: Pick<PassInput, "jobSource" | "job_max_results" | "meter" | "shouldStop" | "limit" | "sources_per_query" | "max_candidates" | "reader" | "max_pages">; estimate: ReturnType<typeof estimateRun> | null } {
  const env = (k: string) => deps.env(k);
  const shouldStop = () => emergencyStopped(env);
  if (mode === "fixture") return { extras: { shouldStop }, estimate: null };
  const ready = providerReadiness(lisaEnv(env), false, workspaceId);
  const wantsJobs = watch.categories.includes("hiring");
  const jobSource = !wantsJobs ? null : deps.jobSource ?? (ready.jobs.state === "available"
    ? apifyJobsSource(env(LISA_JOBS_KEY), fetch, { actorId: env("APIFY_ACTOR_JOBS") || undefined }) : null);
  const ctx = collectContext(brain, now, watch);
  const jobPlanned = jobSource ? planJobSearch(watch, ctx, JOB_MAX_RESULTS) : null;
  const priceEnv = { LISA_FIRECRAWL_USD_PER_CREDIT: env("LISA_FIRECRAWL_USD_PER_CREDIT") };
  const queries = planQueries(watch, ctx).length;
  const jobRequests = jobPlanned ? 1 : 0;
  // Pages share the request cap with searches: reading never pushes a run over it (pages shrink instead).
  const base = runCaps(env);
  const reader = reading && (base.max_pages ?? 0) > 0 && (deps.pageSource || env(LISA_SEARCH_KEY)) ? sourceReaderFor(deps, workspaceId, reading, now) : null;
  // The plan's own source-read cap (the user's "6 source reads") narrows the deployment cap; never widens it.
  const planPages = watch.limits?.max_source_reads ?? Infinity;
  const caps: RunCaps = { ...base, max_pages: reader ? Math.max(0, Math.min(base.max_pages ?? 0, planPages, base.max_requests - queries - jobRequests)) : 0,
    max_model_usd: reader ? base.max_model_usd : 0 };
  const estimate = estimateRun({ queries, limit: SEARCH_LIMIT, sources: SOURCES_PER_QUERY,
    job_max_results: jobPlanned?.max_results ?? 0, now, caps, env: priceEnv, pages: caps.max_pages ?? 0 });
  return {
    extras: { jobSource, job_max_results: JOB_MAX_RESULTS, meter: new RunCostMeter(caps, now, priceEnv), shouldStop,
      limit: SEARCH_LIMIT, sources_per_query: SOURCES_PER_QUERY, max_candidates: maxCandidates(env),
      reader: reader && (caps.max_pages ?? 0) > 0 ? reader : null, max_pages: caps.max_pages ?? 0 },
    estimate,
  };
}

/** V2.2: the bounded source reader — Firecrawl scrape (LISA's own key), the shared model, the ledger. */
function sourceReaderFor(deps: LisaDeps, workspaceId: string, r: { run_key: string; cached: Map<string, EventFactsV1> | null; price: number }, now: Date): SourceReader {
  const env = (k: string) => deps.env(k);
  return {
    pages: deps.pageSource ?? firecrawlPageSource(env(LISA_SEARCH_KEY), fetch),
    model: sourceReadingMode(env) === "rules" ? null : deps.factModel ?? sharedFactModel({ now: () => now, deps: { log: gptLogger("lisa-monitor") } }),
    rules_first: sourceReadingMode(env) === "rules_first",
    budget: ledgerBudget({ db: deps.admin as unknown as CreditDb, workspace_id: workspaceId, run_key: r.run_key,
      mode: resolveCreditEnforcement(env), scheduled: false, remainingPeriodCredits: null, price: r.price, capability: "signal_source_read" }),
    cached: r.cached ?? undefined,
  };
}

export type LisaRequest =
  | { action: "weekly" | "signals" | "status"; workspace_id: string }
  | { action: "scan_now"; workspace_id: string; request_id: string; subject_key?: string }
  | { action: "transition"; workspace_id: string; signal_event_id: string; transition: "dismiss" | "dispute" | "retract" | "restore"; reason?: string }
  | { action: "tick"; workspace_id: string }
  | { action: "run_plan"; workspace_id: string; plan_id: string; request_id: string };

export function parseLisaRequest(b: unknown): { ok: true; req: LisaRequest } | { ok: false; error: string } {
  const o = (b ?? {}) as Record<string, unknown>;
  const ws = typeof o.workspace_id === "string" && UUID.test(o.workspace_id) ? o.workspace_id : null;
  if (!ws) return { ok: false, error: "workspace_id must be a uuid" };
  switch (o.action) {
    case "weekly": case "signals": case "tick": case "status":
      return { ok: true, req: { action: o.action, workspace_id: ws } };
    case "scan_now": {
      const rid = typeof o.request_id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(o.request_id) ? o.request_id : null;
      if (!rid) return { ok: false, error: "request_id (8–80 chars, [A-Za-z0-9_-]) is required so a retry cannot double-spend" };
      const sk = typeof o.subject_key === "string" ? o.subject_key.slice(0, 200) : undefined;
      return { ok: true, req: { action: "scan_now", workspace_id: ws, request_id: rid, ...(sk ? { subject_key: sk } : {}) } };
    }
    case "run_plan": {
      const id = typeof o.plan_id === "string" && UUID.test(o.plan_id) ? o.plan_id : null;
      const rid = typeof o.request_id === "string" && /^[A-Za-z0-9_-]{8,80}$/.test(o.request_id) ? o.request_id : null;
      if (!id) return { ok: false, error: "plan_id must be a uuid" };
      if (!rid) return { ok: false, error: "request_id (8–80 chars, [A-Za-z0-9_-]) is required so a retry cannot double-spend" };
      return { ok: true, req: { action: "run_plan", workspace_id: ws, plan_id: id, request_id: rid } };
    }
    case "transition": {
      const id = typeof o.signal_event_id === "string" && UUID.test(o.signal_event_id) ? o.signal_event_id : null;
      const t = o.transition;
      if (!id) return { ok: false, error: "signal_event_id must be a uuid" };
      if (t !== "dismiss" && t !== "dispute" && t !== "retract" && t !== "restore") return { ok: false, error: "invalid transition" };
      const reason = typeof o.reason === "string" ? o.reason.slice(0, 500) : undefined;
      return { ok: true, req: { action: "transition", workspace_id: ws, signal_event_id: id, transition: t, ...(reason ? { reason } : {}) } };
    }
  }
  return { ok: false, error: "unknown action" };
}

export function permissionFor(action: LisaRequest["action"]): BrainPermission {
  return action === "weekly" || action === "signals" || action === "status" ? "read" : "edit";
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function monitoringRows(admin: AdminClient, ws: string): Promise<MonitoringSubjectRow[]> {
  const { data } = await admin.from("monitoring_subjects")
    .select("subject_kind, identifier, label, signals, enabled, cadence_minutes")
    .eq("workspace_id", ws).eq("enabled", true).limit(50);
  return (data ?? []) as MonitoringSubjectRow[];
}

async function remainingMonitoringCredits(admin: AdminClient, ws: string): Promise<number> {
  const { data: b } = await admin.from("monitoring_budgets").select("period_ceiling, period_days").eq("workspace_id", ws).maybeSingle();
  // No budget row → the table default (200 credits / 7 days), the same as the legacy scheduler.
  const ceiling = Number((b as { period_ceiling?: number } | null)?.period_ceiling ?? 200);
  const days = Number((b as { period_days?: number } | null)?.period_days ?? 7);
  const { data: spent, error } = await admin.rpc("monitoring_spend_in_period", { p_workspace: ws, p_period_days: days });
  if (error) return 0; // cannot answer "may we spend?" → refuse
  return Math.max(0, ceiling - Number(spent ?? 0));
}

function summarize(r: WatchRunResult) {
  return { watch: r.watch, run_key: r.run_key, claim: r.claim, finish: r.finish, status: r.pass?.status ?? null,
    counts: r.pass?.counts ?? null, errors: r.pass?.errors ?? [] };
}

export async function handleLisa(req: Request, deps: LisaDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  // THE GATE. Nothing below runs while LISA V2 is off.
  if (deps.env("LISA_V2_ENABLED") !== "true") return json({ error: "lisa_v2_disabled" }, 409);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const token = authHeader.slice(7).trim();

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "invalid_json_body" }, 400); }
  const parsed = parseLisaRequest(body);
  if (!parsed.ok) return json({ error: "invalid_request", reason: parsed.error }, 400);
  const r = parsed.req;
  // WORKSPACE SCOPE. When LISA_V2_WORKSPACES is set, LISA exists only for the listed workspaces;
  // every other workspace answers exactly as if LISA were off (Brain TEST installs set it).
  const scoped = String(deps.env("LISA_V2_WORKSPACES") ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (scoped.length && !scoped.includes(r.workspace_id.toLowerCase())) return json({ error: "lisa_v2_disabled" }, 409);
  const now = deps.now?.() ?? new Date();
  const admin = deps.admin;
  // Which source this request may use — decided BEFORE anything runs (fixtureMode.ts).
  const choice = selectLisaSource((k) => deps.env(k), r.workspace_id, deps.source);
  // tick's single source: an injected test source, or LISA's own key when this workspace is authorized.
  const source = deps.source ?? (choice.ok && choice.mode === "provider" ? firecrawlSource(deps.env(LISA_SEARCH_KEY)) : null);
  // EMERGENCY STOP: nothing that could call a provider starts (reads and status still answer).
  if ((r.action === "scan_now" || r.action === "run_plan" || r.action === "tick") && emergencyStopped((k) => deps.env(k))) {
    return json({ ok: false, error: "lisa_emergency_stop", detail: "LISA_EMERGENCY_STOP is set: no scan starts and nothing is charged." }, 409);
  }
  const price = priceFor("signal_search");

  // ── tick: an operator / future scheduler with the service key. Not a user path. ──
  if (r.action === "tick") {
    const service = deps.env("SUPABASE_SERVICE_ROLE_KEY");
    if (!service || token !== service) return json({ error: "forbidden", reason: "service_key_required" }, 403);
    if (deps.env("LISA_V2_SCHEDULE_ENABLED") !== "true") return json({ error: "lisa_v2_schedule_disabled" }, 409);
    if (!source) return json({ ok: false, error: "provider_not_configured", detail: choice.ok ? "fixture mode has no scheduled runs" : choice.detail }, 409);
    const brain = await loadBrain(admin, r.workspace_id, now);
    let remaining = await remainingMonitoringCredits(admin, r.workspace_id);
    const out = await tickWorkspace({
      db: admin, workspace_id: r.workspace_id, brain, rows: await monitoringRows(admin, r.workspace_id), source,
      store: rpcSignalStore(admin), now,
      budgetFor: (runKey) => {
        const b = ledgerBudget({ db: admin as unknown as CreditDb, workspace_id: r.workspace_id, run_key: runKey,
          mode: resolveCreditEnforcement((k) => deps.env(k)), scheduled: true, remainingPeriodCredits: remaining, price });
        return { authorize: async (q) => { const a = await b.authorize(q); if (a.ok) remaining -= price; return a; }, settle: b.settle };
      },
    });
    return json({ ok: true, results: out.results.map(summarize), skipped: out.skipped });
  }

  // ── user paths: membership and role first ──
  const userId = await deps.userIdFor(token);
  if (!userId) return json({ error: "Unauthorized" }, 401);
  const { data: member } = await admin.from("workspace_members").select("role")
    .eq("workspace_id", r.workspace_id).eq("user_id", userId).maybeSingle();
  if (!member) return json({ error: "forbidden", reason: "not_member" }, 403);
  const role = normalizeWorkspaceRole((member as { role?: unknown }).role);
  const required = permissionFor(r.action);
  if (!canBrain(role, required)) return json({ error: "lisa_role_forbidden", role, required }, 403);

  // V2.2: reading context for a provider run — facts already held are reused before any paid read.
  let cachedFacts: Map<string, EventFactsV1> | null = null;
  const readingFor = async (run_key: string) => {
    if (!choice.ok || choice.mode !== "provider" || !sourceReadingEnabled((k) => deps.env(k))) return null;
    cachedFacts ??= await cachedSourceFacts(admin, r.workspace_id);
    return { run_key, cached: cachedFacts, price: priceFor("signal_source_read") };
  };

  try {
    if (r.action === "status") {
      const env = (k: string) => deps.env(k);
      const fixture = choice.ok && choice.mode === "fixture";
      const ready = providerReadiness(lisaEnv(env), fixture, r.workspace_id);
      const priceEnv = { LISA_FIRECRAWL_USD_PER_CREDIT: env("LISA_FIRECRAWL_USD_PER_CREDIT") };
      return json({ ok: true, mode: choice.ok ? choice.mode : "unavailable", providers: ready,
        caps: runCaps(env), emergency_stop: emergencyStopped(env), schedule_enabled: env("LISA_V2_SCHEDULE_ENABLED") === "true",
        // V2.2: source reading is separately switched and capped (pages hard, model USD estimated).
        source_reading: { enabled: sourceReadingEnabled(env), mode: sourceReadingMode(env), max_pages: runCaps(env).max_pages ?? 0,
          max_model_usd: runCaps(env).max_model_usd ?? 0, platform_credits_per_read: priceFor("signal_source_read") },
        model_usd_per_run: runCaps(env).max_model_usd ?? 0,
        prices: Object.values(PRICE_TABLE).map((e) => {
          const p = usdPriceFor(e.key, now, priceEnv);
          return { key: e.key, unit: e.unit, usd_per_unit: p.ok ? p.usd_per_unit : null, status: p.ok ? "ok" : p.reason,
            verified_on: e.verified_on, expires_on: e.expires_on, source_url: e.source_url };
        }) });
    }
    if (r.action === "weekly" || r.action === "signals") {
      const brain = await loadBrain(admin, r.workspace_id, now);
      const { rows, evidence } = await storedLisaRows(admin, r.workspace_id, now);
      if (r.action === "weekly") return json({ ok: true, digest: weeklyDigest(r.workspace_id, rows, brain, now, (id) => evidence.get(id) ?? []) });
      return json({ ok: true, brain_fingerprint: brain?.fingerprint ?? null,
        signals: rows.map((x) => toAgentSignal(x, brain, now, evidence.get(x.id) ?? [])).filter(Boolean) });
    }

    if (r.action === "transition") {
      const sessionId = sessionIdFromBearer(authHeader);
      if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
      const { data, error } = await admin.rpc("lisa_signal_transition", {
        p_workspace_id: r.workspace_id, p_actor_id: userId, p_session_id: sessionId,
        p_signal_event_id: r.signal_event_id, p_action: r.transition, p_reason: r.reason ?? null,
      });
      if (error) return json({ error: "internal_error" }, 500);
      const row = (Array.isArray(data) ? data[0] : data) as { outcome?: string; lifecycle_status?: string } | null;
      const outcome = String(row?.outcome ?? "unknown");
      const status = outcome === "ok" ? 200 : outcome === "not_found" ? 404 : outcome === "invalid_transition" ? 409
        : outcome === "session_invalid" ? 401 : 403;
      return json({ ok: outcome === "ok", outcome, lifecycle_status: row?.lifecycle_status ?? null }, status);
    }

    // A scan that cannot collect anything is refused, never reported as an empty success.
    if (!choice.ok) return json({ ok: false, error: choice.reason, detail: choice.detail }, 409);
    if (r.action === "run_plan") {
      // ONE-TIME execution of an APPROVED (or active) monitoring plan. Drafts never run.
      const { data: planRow } = await admin.from("monitoring_plans")
        .select("id, workspace_id, kind, status, title, target, signal_categories, constraints")
        .eq("id", r.plan_id).eq("workspace_id", r.workspace_id).maybeSingle();
      if (!planRow) return json({ ok: false, error: "plan_not_found" }, 404);
      const plan = planRow as PlanRow;
      if (plan.status !== "approved" && plan.status !== "active") return json({ ok: false, error: "plan_not_approved", status: plan.status }, 409);
      // A plan whose target contradicts its own exclusions (or is not a company) never runs.
      const problem = planTargetProblem(planRow as { kind: string; target: Record<string, unknown>; constraints?: Record<string, unknown> | null });
      if (problem) return json({ ok: false, error: "plan_target_invalid", reason: problem.code, detail: problem.detail }, 409);
      // The user's explicit instructions, checked BEFORE any provider call: an older draft (no
      // instruction stamp) or a scope that contradicts itself never runs.
      const instr = planInstructionProblem(planRow as { signal_categories?: string[]; target?: Record<string, unknown> });
      if (instr) return json({ ok: false, error: "plan_instructions_invalid", reason: instr.code, detail: instr.detail }, 409);
      const w = watchFromPlan(plan);
      if (!w.ok) return json({ ok: false, error: "plan_not_collectable", detail: w.reason }, 409);
      const brain = await loadBrain(admin, r.workspace_id, now);
      const run_key = `plan:${plan.id}:${r.request_id}`;
      const px = providerExtras(deps, r.workspace_id, w.watch, brain, now, choice.mode, await readingFor(run_key));
      // Worst-case estimate BEFORE anything is claimed: over a cap, or a price unknown → refused.
      if (px.estimate && !px.estimate.within_caps) return json({ ok: false, error: "cost_cap", detail: px.estimate.refusal, estimate: px.estimate }, 409);
      const res = await runWatch({
        extras: px.extras,
        db: admin, workspace_id: r.workspace_id, watch: w.watch, brain, source: choice.source(w.watch, brain, now),
        store: rpcSignalStore(admin), now, trigger: "on_demand", run_key,
        budget: choice.mode === "fixture" ? countingBudget(FIXTURE_QUERY_CAP) : ledgerBudget({ db: admin as unknown as CreditDb, workspace_id: r.workspace_id, run_key,
          mode: resolveCreditEnforcement((k) => deps.env(k)), scheduled: false, remainingPeriodCredits: null, price }),
      });
      return json({ ok: true, mode: choice.mode, plan_id: plan.id, result: summarize(res), not_collected: w.not_collected });
    }
    if (r.action !== "scan_now") return json({ error: "invalid_request" }, 400);
    const brain = await loadBrain(admin, r.workspace_id, now);
    const rows = await monitoringRows(admin, r.workspace_id);
    const { watches, skipped } = effectiveWatchlist(brain, rows);
    const chosen = (r.subject_key ? watches.filter((w) => watchKey(w) === r.subject_key) : watches).slice(0, MAX_ON_DEMAND_WATCHES);
    if (industryRotationEnabled((k) => deps.env(k))) for (const w of chosen) if (w.kind === "market") w.rotate_industries = true;
    if (!chosen.length) return json({ ok: false, error: "nothing_to_watch", skipped }, 409);
    const results: WatchRunResult[] = [];
    for (const w of chosen) {
      const run_key = onDemandRunKey(w, r.request_id);
      const px = providerExtras(deps, r.workspace_id, w, brain, now, choice.mode, await readingFor(run_key));
      if (px.estimate && !px.estimate.within_caps) return json({ ok: false, error: "cost_cap", detail: px.estimate.refusal, estimate: px.estimate }, 409);
      const res = await runWatch({
        extras: px.extras,
        db: admin, workspace_id: r.workspace_id, watch: w, brain, source: choice.source(w, brain, now), store: rpcSignalStore(admin), now, trigger: "on_demand", run_key,
        budget: choice.mode === "fixture" ? countingBudget(FIXTURE_QUERY_CAP) : ledgerBudget({ db: admin as unknown as CreditDb, workspace_id: r.workspace_id, run_key,
          mode: resolveCreditEnforcement((k) => deps.env(k)), scheduled: false, remainingPeriodCredits: null, price }),
      });
      results.push(res);
      if (res.pass?.status === "budget_exhausted") break;
    }
    // LISA → Company Brain: competitors watched but not in the Brain become PENDING proposals (existing mechanism).
    let proposals: Array<{ fact_key: string; outcome: string }> = [];
    if (brain) {
      const props = competitorProposalsFromMonitoring(
        rows.map((x) => ({ kind: x.subject_kind, identifier: x.identifier, label: x.label })), brain.competitors, () => null, now);
      if (props.length) proposals = await submitProposals(admin as unknown as Parameters<typeof submitProposals>[0], r.workspace_id, "lisa", props);
    }
    return json({ ok: true, results: results.map(summarize), skipped, proposals });
  } catch (e) {
    console.error("[lisa-monitor]", e instanceof Error ? e.message : String(e));
    return json({ error: "internal_error" }, 500);
  }
}
