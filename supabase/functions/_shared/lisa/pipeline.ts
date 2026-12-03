// LISA V2 — THE PIPELINE for one watched subject.
//
//   Collection → Extraction → Validation → Evidence → Deduplication
//   → Verification → Relevance → Persistence
//
// Collection goes through an injected SearchSource; persistence through an
// injected SignalStore. Everything between is pure, so a recorded fixture
// replays the exact pass offline. Every drop is counted with its reason.
//
// FAILURE HONESTY.
//   * A provider error is counted (`provider_errors`) and never replaced with
//     a fabricated result.
//   * A persistence failure is counted (`persist_failed`) and makes the pass
//     `partial` / `failed`. It is never reported as success: this is the defect
//     the legacy monitoring path has (writes refused by a disabled flag are
//     counted as failed while the pass is stamped ok).
//   * A budget refusal stops collection before any query is sent.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { planQueries, type CollectContext } from "./collectors.ts";
import { extract } from "./extract.ts";
import { evaluateRelevance } from "./relevance.ts";
import {
  dedupeKeyFor, eventInstance, isStale, legacyDedupeKey, SIGNAL_TYPE, subjectKeyFor, verify,
} from "./verify.ts";
import type { DropReason, JobPostingSource, LisaCategory, LisaSignal, Observation, SearchSource, WatchSubject } from "./types.ts";
import { markSyndication, normalizeUrl } from "./sourceQuality.ts";
import { extractJobPosting } from "./extract.ts";
import { planJobSearch } from "./collectors.ts";
import { firecrawlSearchCredits, type CostSummary, type RunCostMeter } from "./costModel.ts";

/** What persistence reports for one event. */
export interface StoreOutcome {
  status: "new" | "updated" | "duplicate" | "failed";
  event_id: string | null;
  /** The verification the database recomputed over ALL stored evidence. */
  verification_level?: string | null;
  lifecycle_status?: string | null;
  error?: string | null;
}

export interface SignalStore {
  record(signal: LisaSignal): Promise<StoreOutcome>;
}

/** Budget seam: authorize one provider call before it is sent, settle after. */
export interface CallBudget {
  authorize(query: string): Promise<{ ok: true; token: string } | { ok: false; reason: string }>;
  settle(token: string, credits: number, ok: boolean): Promise<void>;
}

export interface PassCounts {
  queries_planned: number;
  queries_sent: number;
  provider_errors: number;
  budget_refused: number;
  hits: number;
  observations: number;
  dropped: Partial<Record<DropReason, number>>;
  events: number;
  new: number;
  updated: number;
  duplicate: number;
  persist_failed: number;
  credits: number;
  // ── cost model (real-world engine): what the run did, and what it produced ──
  /** Structured job results returned (billed per result by the jobs provider). */
  job_results?: number;
  /** Evidence rows merged into an existing event in this pass (same event, another source). */
  merged_sources?: number;
  /** Stored events whose verification is real-world evidence (corroborated / self-reported / provider-structured). */
  verified?: number;
  /** Queries whose provider call returned a usable response. */
  queries_completed?: number;
  /** Provider cost for this pass (credits and USD kept separate). Present when a meter was given. */
  cost?: CostSummary;
  /** The exact queries sent, in order, with the raw hit count each returned (or its error). */
  queries?: Array<{ q: string; category: LisaCategory; hits: number | null; error?: string }>;
  /** Bounded diagnostic sample of raw provider hits and what happened to each (title/url/date only). */
  funnel?: Array<{ qi: number; title: string; url: string; date: string | null; company: string | null; outcome: string }>;
}

/** Most raw hits kept in counts.funnel per pass (keeps lisa_scan_runs.counts small). */
export const FUNNEL_SAMPLE_MAX = 60;

export interface PassResult {
  status: "ok" | "partial" | "failed" | "budget_exhausted" | "empty";
  counts: PassCounts;
  signals: LisaSignal[];
  errors: string[];
}

export interface PassInput {
  workspace_id: string;
  subject: WatchSubject;
  brain: SharedBrainContext | null;
  source: SearchSource;
  store: SignalStore;
  budget: CallBudget;
  now: Date;
  method: LisaSignal["collection_method"];
  /** Per-query timeout (ms). */
  timeout_ms?: number;
  limit?: number;
  /** Structured job-postings provider (optional; hiring by postings needs it). */
  jobSource?: JobPostingSource | null;
  /** Jobs: max results for the whole run (billed per result). */
  job_max_results?: number;
  /** Per-run cost meter with hard caps (reserve before each call, settle after). */
  meter?: RunCostMeter | null;
  /** Search sources requested per query (Firecrawl bills per source). */
  sources_per_query?: number;
  /** Cooperative cancellation / emergency stop, checked before every provider call. */
  shouldStop?: () => boolean;
  /** Stop collecting (no further provider call) once this many candidate observations exist. */
  max_candidates?: number;
}

export function emptyCounts(): PassCounts {
  return { queries_planned: 0, queries_sent: 0, provider_errors: 0, budget_refused: 0, hits: 0, observations: 0,
    dropped: {}, events: 0, new: 0, updated: 0, duplicate: 0, persist_failed: 0, credits: 0, job_results: 0, merged_sources: 0, verified: 0, queries_completed: 0 };
}

export function collectContext(brain: SharedBrainContext | null, now: Date, subject?: WatchSubject): CollectContext {
  const tc = brain && brain.status !== "missing" ? brain.canonical.target_customer : null;
  const scope = subject?.kind === "market" ? subject.scope : undefined;
  const canon = brain && brain.status !== "missing" ? brain.canonical as unknown as { jobs_to_watch?: string[]; triggers?: { hiring?: string[] } } : null;
  return {
    industries: scope?.industries.length ? scope.industries : (tc?.industries ?? []),
    geographies: scope?.geographies.length ? scope.geographies : (tc?.geography ?? []),
    year: now.getUTCFullYear(),
    // Jobs whose hiring is a signal — NOT buyer personas (a CEO buyer is not an AE vacancy).
    jobTitles: [...new Set([...(canon?.jobs_to_watch ?? []), ...(canon?.triggers?.hiring ?? [])].map((t) => String(t).trim()).filter(Boolean))],
  };
}

/** Group observations into events by dedupe identity and build normalized signals. PURE. */
export function buildSignals(
  workspace_id: string, subject: WatchSubject, observations: Observation[], brain: SharedBrainContext | null,
  now: Date, method: LisaSignal["collection_method"], provider: string,
): { signals: LisaSignal[]; dropped: Array<{ reason: DropReason; url: string }> } {
  const discovered = now.toISOString();
  const groups = new Map<string, { obs: Observation[]; instance: string; signalType: string; subjectKey: string; legacy: string | null }>();
  for (const o of observations) {
    const signalType = SIGNAL_TYPE[o.category].type(o);
    const subjectKey = subjectKeyFor(o);
    const instance = eventInstance(o, discovered);
    const subjectType = subject.kind === "competitor" ? "competitor" : "company";
    const key = dedupeKeyFor(subjectType, subjectKey, signalType, instance);
    const g = groups.get(key) ?? { obs: [], instance, signalType, subjectKey, legacy: legacyDedupeKey(o, subjectType, signalType, discovered) };
    // One evidence row per NORMALIZED source URL per event (tracking parameters, AMP, www, fragments).
    const norm = normalizeUrl(o.source_url) ?? o.source_url;
    if (!g.obs.some((x) => (normalizeUrl(x.source_url) ?? x.source_url) === norm)) g.obs.push({ ...o, source_url: norm });
    groups.set(key, g);
  }
  const signals: LisaSignal[] = [];
  const dropped: Array<{ reason: DropReason; url: string }> = [];
  for (const [key, g] of groups) {
    const first = g.obs[0];
    // The event date is the EARLIEST any source states — a later re-report never refreshes it.
    const dates = g.obs.map((o) => o.event_date).filter((d): d is string => !!d).sort();
    const event_date = dates[0] ?? null;
    if (isStale(first.category, event_date, now)) { dropped.push({ reason: "stale", url: first.source_url }); continue; }
    // Syndication: a wire release is the company's own word; reprints of one text are ONE origin.
    g.obs = markSyndication(g.obs) as Observation[];
    const verification = verify(g.obs);
    const companySite = g.obs.find((o) => o.source_type === "company_site" || o.source_type === "press_release");
    const primary = companySite ?? g.obs.find((o) => o.source_type === "news") ?? g.obs.find((o) => o.source_type === "provider_structured") ?? first;
    const s: LisaSignal = {
      workspace_id, category: first.category, signal_type: g.signalType, signal_category: SIGNAL_TYPE[first.category].category,
      subject_type: subject.kind === "competitor" ? "competitor" : "company", subject_key: g.subjectKey,
      company_name: first.company_name, company_domain: first.company_domain,
      title: primary.title.slice(0, 200), description: primary.description.slice(0, 600),
      event_date, discovered_at: discovered, source_url: primary.source_url, source_type: primary.source_type,
      evidence: g.obs.map((o) => ({ url: o.source_url, domain: o.source_domain, excerpt: o.excerpt, observed_at: discovered,
        negation: o.negation, source_type: o.source_type, attributes: o.attributes })),
      verification, relevance: null, dedupe_key: key, legacy_dedupe_key: g.legacy && g.legacy !== key ? g.legacy : null, event_instance: g.instance,
      lifecycle_status: verification.retracted ? "retracted" : verification.level === "contradicted" ? "contradicted" : "active",
      collection_method: method, provider, processing_status: "new", watch_origin: subject.origin,
    };
    s.relevance = evaluateRelevance(s, brain, subject, now);
    if (s.relevance.band === "excluded") { dropped.push({ reason: "excluded", url: s.source_url }); continue; }
    signals.push(s);
  }
  return { signals, dropped };
}

function bump(c: PassCounts, r: DropReason, n = 1) { c.dropped[r] = (c.dropped[r] ?? 0) + n; }

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new Error("timeout")); }, ms); });
  try { return await Promise.race([fn(ac.signal), timeout]); }
  finally { clearTimeout(timer); }
}

/** Run one subject end to end. Never throws; every failure is in the result. */
export async function runPass(input: PassInput): Promise<PassResult> {
  const counts = emptyCounts();
  const errors: string[] = [];
  const plan = planQueries(input.subject, collectContext(input.brain, input.now, input.subject));
  counts.queries_planned = plan.length;
  const observations: Observation[] = [];

  const limit = input.limit ?? 5;
  const stopNow = () => { if (input.shouldStop?.()) { input.meter?.stop("emergency_stop"); return true; } return !!input.meter?.isStopped; };
  for (const step of plan) {
    if (stopNow()) { errors.push("stopped: emergency stop or cancellation before the next call"); break; }
    if (input.max_candidates && observations.length >= input.max_candidates) { errors.push(`stopped: candidate cap ${input.max_candidates} reached`); break; }
    const res = input.meter ? input.meter.reserve("firecrawl_search", firecrawlSearchCredits(limit, input.sources_per_query ?? 1)) : null;
    if (res && !res.ok) { counts.budget_refused++; errors.push(`cost cap: ${res.reason}`); break; }
    const auth = await input.budget.authorize(step.query);
    if (!auth.ok) { if (res?.ok) input.meter!.settle(res.id, 0, false); counts.budget_refused++; errors.push(`budget: ${auth.reason}`); break; }
    counts.queries_sent++;
    let result;
    try {
      result = await withTimeout(input.timeout_ms ?? 20_000, (signal) => input.source.search(step.query, { limit, signal, window_days: step.window_days }));
    } catch (e) {
      result = { hits: [], error: e instanceof Error && e.message === "timeout" ? "timeout" : "provider_threw", credits: 0 };
    }
    const hits = Array.isArray(result?.hits) ? result.hits : null;
    const error = result?.error ?? (hits ? null : "invalid_response");
    counts.credits += Number(result?.credits) || 0;
    await input.budget.settle(auth.token, Number(result?.credits) || 0, !error);
    if (res?.ok) input.meter!.settle(res.id, Number(result?.credits) || 0, true);
    (counts.queries ??= []).push({ q: step.query.slice(0, 200), category: step.category, hits: hits ? hits.length : null, ...(error ? { error } : {}) });
    if (error) { counts.provider_errors++; errors.push(`${step.category}: ${error}`); if (error === "http_429" || error === "rate_limited") { errors.push("stopped: provider rate limit (no retry in this run)"); break; } continue; }
    counts.queries_completed = (counts.queries_completed ?? 0) + 1;
    counts.hits += hits!.length;
    for (const hit of hits!) {
      const ex = extract(hit, input.subject, step.category);
      observations.push(...ex.observations);
      for (const d of ex.dropped) bump(counts, d.reason);
      const f = (counts.funnel ??= []);
      if (f.length < FUNNEL_SAMPLE_MAX) {
        const o = ex.observations[0];
        f.push({ qi: counts.queries!.length - 1, title: String(hit.title ?? "").slice(0, 120), url: String(hit.url ?? "").slice(0, 300),
          date: hit.published_at ?? null, company: o?.company_name || null,
          outcome: ex.observations.length ? "observation" : (ex.dropped[0]?.reason ?? "no_output") });
      }
    }
  }
  // ── JOB POSTINGS (structured provider), when the plan asks for hiring and a source exists ──
  const jobPlan = input.jobSource ? planJobSearch(input.subject, collectContext(input.brain, input.now, input.subject), input.job_max_results ?? 25) : null;
  if (jobPlan && input.jobSource) {
    counts.queries_planned++;
    const res = stopNow() ? { ok: false as const, reason: "cancelled" } : input.meter ? input.meter.reserve("apify_linkedin_jobs", jobPlan.max_results) : null;
    const auth = res && !res.ok ? { ok: false as const, reason: `cost cap: ${res.reason}` } : await input.budget.authorize(`jobs:${jobPlan.keywords.join("|")}`);
    if (!auth.ok) { if (res?.ok) input.meter!.settle(res.id, 0, false); counts.budget_refused++; errors.push(`budget: ${auth.reason}`); }
    else {
      counts.queries_sent++;
      let jr;
      try {
        jr = await withTimeout(input.timeout_ms ?? 120_000, (signal) => input.jobSource!.search({ ...jobPlan, signal }));
      } catch (e) {
        jr = { postings: [], error: e instanceof Error && e.message === "timeout" ? "timeout" : "provider_threw", results_billed: 0 };
      }
      const billed = Number(jr?.results_billed) || 0;
      counts.job_results = (counts.job_results ?? 0) + billed;
      await input.budget.settle(auth.token, billed, !jr?.error);
      if (res?.ok) input.meter!.settle(res.id, billed, true);
      if (jr?.error) { counts.provider_errors++; errors.push(`jobs: ${jr.error}`); }
      else {
        counts.queries_completed = (counts.queries_completed ?? 0) + 1;
        const seen = new Set<string>();
        const ctx = collectContext(input.brain, input.now, input.subject);
        for (const p of jr.postings ?? []) {
          counts.hits++;
          const ex = extractJobPosting(p, { watchTitles: ctx.jobTitles ?? [], now: input.now, windowDays: jobPlan.posted_within_days }, seen);
          if (ex.observation) observations.push(ex.observation); else if (ex.dropped) bump(counts, ex.dropped);
        }
      }
    }
  }
  counts.observations = observations.length;

  const built = buildSignals(input.workspace_id, input.subject, observations, input.brain, input.now, input.method, input.source.provider);
  for (const d of built.dropped) bump(counts, d.reason);
  counts.events = built.signals.length;

  const stored: LisaSignal[] = [];
  for (const s of built.signals) {
    let out: StoreOutcome;
    try { out = await input.store.record(s); }
    catch { out = { status: "failed", event_id: null, error: "store_threw" }; }
    if (out.status === "failed") { counts.persist_failed++; errors.push(`persist: ${out.error ?? "failed"}`); continue; }
    counts[out.status]++;
    s.processing_status = out.status;
    counts.merged_sources = (counts.merged_sources ?? 0) + Math.max(0, s.evidence.length - 1);
    const level = out.verification_level ?? s.verification.level;
    if (level === "corroborated" || level === "self_reported" || level === "provider_structured") counts.verified = (counts.verified ?? 0) + 1;
    stored.push(s);
  }

  if (input.meter) counts.cost = input.meter.summary();
  const status: PassResult["status"] =
    counts.budget_refused && counts.queries_sent === 0 ? "budget_exhausted"
    : counts.persist_failed && stored.length === 0 && counts.events > 0 ? "failed"
    : counts.provider_errors && counts.provider_errors === counts.queries_sent && counts.queries_sent > 0 ? "failed"
    : counts.persist_failed || counts.provider_errors || counts.budget_refused ? "partial"
    : counts.events === 0 ? "empty"
    : "ok";
  return { status, counts, signals: stored, errors };
}
