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
import { goalResearchEnabled, goalSearchFocus } from "./goalResearch.ts";
import { extract } from "./extract.ts";
import { evaluateRelevance } from "./relevance.ts";
import { isStale, SIGNAL_TYPE, verify } from "./verify.ts";
import type { DropReason, JobPostingSource, LisaCategory, LisaSignal, Observation, SearchSource, WatchSubject } from "./types.ts";
import { markSyndication, normalizeUrl } from "./sourceQuality.ts";
import { extractJobPosting } from "./extract.ts";
import { planJobSearch } from "./collectors.ts";
import { firecrawlSearchCredits, type CostSummary, type RunCostMeter } from "./costModel.ts";
import { factsOf, firstFact, type EventFactsV1 } from "./eventFacts.ts";
import { groupObservations, identityResolved, refineGroups } from "./eventRefinement.ts";
import { assess } from "./assessment.ts";
import { timingFor, windowAt, type DatePrecision, type DiscoveryWindow } from "./window.ts";
import { readSources, type ReadingCandidate, type ReadingReport, type SourceReader } from "./sourceReading.ts";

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
  /** V2.2: what bounded source reading did (absent when reading is off). */
  reading?: ReadingReport;
  /** V2.2: events kept apart because their read sources describe different projects. */
  refused_merges?: string[];
  /** V2.2: stored events by timing against the requested window (absent without a window). */
  timing?: Record<string, number>;
  /** V2.2: stored events by prospect status. */
  prospects?: Record<string, number>;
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
  /** V2.2: bounded original-source reading. Absent = snippet-only (the V2.1 behaviour, no reads, no model). */
  reader?: SourceReader | null;
  /** Most original-source pages read in this pass (hard; the meter's max_pages also applies). */
  max_pages?: number;
}

export function emptyCounts(): PassCounts {
  return { queries_planned: 0, queries_sent: 0, provider_errors: 0, budget_refused: 0, hits: 0, observations: 0,
    dropped: {}, events: 0, new: 0, updated: 0, duplicate: 0, persist_failed: 0, credits: 0, job_results: 0, merged_sources: 0, verified: 0, queries_completed: 0 };
}

export function collectContext(brain: SharedBrainContext | null, now: Date, subject?: WatchSubject, opts: { goalResearch?: boolean } = {}): CollectContext {
  const tc = brain && brain.status !== "missing" ? brain.canonical.target_customer : null;
  const scope = subject?.kind === "market" ? subject.scope : undefined;
  const canon = brain && brain.status !== "missing" ? brain.canonical as unknown as { jobs_to_watch?: string[]; triggers?: { hiring?: string[] } } : null;
  const industries = scope?.industries.length ? scope.industries : (tc?.industries ?? []);
  const geographies = scope?.geographies.length ? scope.geographies : (tc?.geography ?? []);
  // W5 (off unless AGENTORY_LISA_GOAL_RESEARCH=true): goals choose the words, never the count.
  const focus = (opts.goalResearch ?? goalResearchEnabled()) ? goalSearchFocus(brain, subject, { industries, geographies }, now) : null;
  return {
    ...(focus ? { focus: { place: focus.place, industry: focus.industry, goal_id: focus.goal_id, why: focus.why } } : {}),
    industries,
    geographies,
    year: now.getUTCFullYear(),
    // Jobs whose hiring is a signal — NOT buyer personas (a CEO buyer is not an AE vacancy).
    // The user's requested roles first; otherwise the Brain's watched titles.
    jobTitles: subject?.roles?.length ? [...new Set(subject.roles.map((t) => t.trim()).filter(Boolean))]
      : [...new Set([...(canon?.jobs_to_watch ?? []), ...(canon?.triggers?.hiring ?? [])].map((t) => String(t).trim()).filter(Boolean))],
    ...(subject?.roles?.length ? { roles: subject.roles } : {}),
    window_days: scope?.window_days ?? null,
    facility_types: scope?.facility_types ?? null,
    // D1: the same size targetFor() judges against — the plan's, else the Brain's.
    company_size: scope?.company_size ?? (tc?.company_size && (tc.company_size.min != null || tc.company_size.max != null)
      ? { min: tc.company_size.min ?? null, max: tc.company_size.max ?? null } : null),
  };
}

/** What a requested scan is judged against (V2.2): window, size, geography and facility scope. */
export interface PassTarget {
  window: DiscoveryWindow | null;
  size: { min: number | null; max: number | null } | null;
  geographies: string[];
  facility_types: string[] | null;
  /** Kinds of site the user excluded (absent on older plans). */
  excluded_facility_types?: string[] | null;
}

export function targetFor(subject: WatchSubject, brain: SharedBrainContext | null, now: Date): PassTarget {
  const scope = subject.kind === "market" ? subject.scope : undefined;
  const tc = brain && brain.status !== "missing" ? brain.canonical.target_customer : null;
  const size = scope?.company_size ?? (tc?.company_size && (tc.company_size.min != null || tc.company_size.max != null)
    ? { min: tc.company_size.min ?? null, max: tc.company_size.max ?? null } : null);
  return {
    window: windowAt(scope?.window_days ?? null, now),
    size,
    geographies: collectContext(brain, now, subject).geographies,
    facility_types: scope?.facility_types?.length ? scope.facility_types : null,
    excluded_facility_types: scope?.excluded_facility_types?.length ? scope.excluded_facility_types : null,
  };
}

export interface BuildOptions {
  /** Facts read from original sources, by the pre-reading group key (see eventRefinement.ts). */
  facts?: Map<string, EventFactsV1>;
  target?: PassTarget;
  /** Out: merges refused because read sources describe different projects. */
  refused_merges?: string[];
}

/** Group observations into events by dedupe identity and build normalized signals. PURE. */
export function buildSignals(
  workspace_id: string, subject: WatchSubject, observations: Observation[], brain: SharedBrainContext | null,
  now: Date, method: LisaSignal["collection_method"], provider: string, opts: BuildOptions = {},
): { signals: LisaSignal[]; dropped: Array<{ reason: DropReason; url: string }> } {
  const discovered = now.toISOString();
  const target = opts.target ?? targetFor(subject, brain, now);
  const refined = refineGroups(subject, groupObservations(subject, observations, discovered), opts.facts ?? new Map(), discovered);
  opts.refused_merges?.push(...refined.refused_merges);
  const signals: LisaSignal[] = [];
  const dropped: Array<{ reason: DropReason; url: string }> = [];
  for (const g of refined.groups) {
    const key = g.key;
    const first = g.obs[0];
    // V2.2: a name that is not an organisation never becomes a company (read or not).
    if (!identityResolved(g)) { dropped.push({ reason: "identity_unresolved", url: first.source_url }); continue; }
    const facts = g.facts;
    // The event date: the read source's stated date when there is one, else the EARLIEST any snippet states.
    const stated = facts ? (firstFact(facts, "announcement_date") ?? firstFact(facts, "publication_date")) : null;
    const dated = g.obs.filter((o) => !!o.event_date).sort((a, b) => String(a.event_date).localeCompare(String(b.event_date)));
    const event_date = stated ? String(stated.value).slice(0, 10) : (dated[0]?.event_date ?? null);
    const precision: DatePrecision | null = stated ? ((stated.precision ?? "day") as DatePrecision) : (dated[0]?.date_precision ?? (event_date ? "day" : null));
    // A relative provider date ("3 months ago") is not proof of age: it never makes an event stale. With a
    // requested window, an older event is kept and classified `before_window` (shown separately), not dropped.
    if (!target.window && precision !== "approximate" && isStale(first.category, event_date, now)) { dropped.push({ reason: "stale", url: first.source_url }); continue; }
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
      event_date, date_precision: precision, discovered_at: discovered, source_url: primary.source_url, source_type: primary.source_type,
      evidence: g.obs.map((o) => ({ url: o.source_url, domain: o.source_domain, excerpt: o.excerpt, observed_at: discovered,
        negation: o.negation, source_type: o.source_type, attributes: o.attributes })),
      verification, relevance: null, dedupe_key: key, legacy_dedupe_key: g.legacy && g.legacy !== key ? g.legacy : null, event_instance: g.instance,
      lifecycle_status: verification.retracted ? "retracted" : verification.level === "contradicted" ? "contradicted" : "active",
      collection_method: method, provider, processing_status: "new", watch_origin: subject.origin,
    };
    s.relevance = evaluateRelevance(s, brain, subject, now);
    if (s.relevance.band === "excluded") { dropped.push({ reason: "excluded", url: s.source_url }); continue; }
    // ── V2.2: facts, timing against the requested window, and the separated assessment ──
    const milestones = factsOf(facts, "planned_milestone").map((m) => ({ what: m.what ?? "planned milestone", date: String(m.value), precision: (m.precision ?? "year") as DatePrecision }));
    const timing = timingFor({ window: target.window, date: event_date, precision, source: stated ? "source" : dated[0] && dated[0].date_precision === "approximate" ? "provider" : event_date ? "snippet" : null, milestones });
    s.facts = facts;
    s.window = target.window;
    const covered = (g.origin_keys ?? []).filter((k) => k !== key && !k.includes("|unresolved-"));
    if (covered.length) s.supersedes_keys = covered;
    s.assessment = assess({ company: s.company_name, verification, facts, facility: typeof first.attributes.facility === "string" ? first.attributes.facility : null,
      facility_use: typeof first.attributes.facility_use === "string" ? first.attributes.facility_use : null,
      timing, target: { size: target.size, geographies: target.geographies, facility_types: target.facility_types,
        excluded_facility_types: target.excluded_facility_types ?? null } });
    // An old (or unconfirmed) announcement is not evidence that work is underway NOW: say what is known.
    if (timing.status === "before_window" || timing.status === "date_unconfirmed" || timing.status === "date_unknown") {
      const planned = timing.planned_milestones.length ? ` The source plans: ${timing.planned_milestones.map((m) => `${m.what} (${m.date.slice(0, m.precision === "year" ? 4 : m.precision === "month" ? 7 : 10)})`).join("; ")}.` : "";
      s.relevance = { ...s.relevance, why_now: `${timing.explanation}${planned} This is not evidence that the work is underway now.` };
    }
    signals.push(s);
  }
  return { signals, dropped };
}

/**
 * Is an expansion's site within the requested facility scope? The CLASS (`facility`) decides, except
 * that a site whose production use is explicitly supported (`facility_use` mixed_confirmed) is
 * eligible for a manufacturing scope even when it also warehouses, and an unresolved mixed-use site is
 * kept for reading (its source may confirm or rule out production) — the assessment marks it.
 */
export function facilityInScope(o: Pick<Observation, "category" | "attributes">, target: Pick<PassTarget, "facility_types" | "excluded_facility_types">): boolean {
  if (o.category !== "expansion") return true;
  const facility = typeof o.attributes.facility === "string" ? o.attributes.facility : null;
  if (!facility || facility === "site") return true;
  const use = typeof o.attributes.facility_use === "string" ? o.attributes.facility_use : null;
  const wantsPlants = !target.facility_types || target.facility_types.includes("plant");
  if (wantsPlants && (use === "mixed_confirmed" || use === "manufacturing")) return true;
  if (facility === "distribution_center" && wantsPlants && use === "unresolved" && target.facility_types?.includes("plant")) return true;
  return !((target.facility_types && !target.facility_types.includes(facility)) || !!target.excluded_facility_types?.includes(facility));
}

/** Reading candidates for the bounded source-reading stage (same grouping as buildSignals). PURE. */
export function readingCandidates(subject: WatchSubject, observations: Observation[], target: PassTarget, now: Date): ReadingCandidate[] {
  return groupObservations(subject, observations, now.toISOString()).map((g) => {
    const o = g.obs[0];
    const in_scope = facilityInScope(o, target);
    const dated = g.obs.find((x) => x.event_date && x.date_precision !== "approximate");
    const maybe_old = !!(target.window && dated && timingFor({ window: target.window, date: dated.event_date, precision: dated.date_precision ?? "day", source: "snippet" }).status === "before_window");
    return { key: g.key, obs: g.obs, in_scope, unresolved: !identityResolved(g), maybe_old };
  });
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
          outcome: ex.observations.length ? (o?.identity?.status === "unresolved" ? "unresolved_candidate" : "observation") : (ex.dropped[0]?.reason ?? "no_output") });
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

  // ── V2.2: bounded original-source reading (only when a reader is wired; it is off by default) ──
  const target = targetFor(input.subject, input.brain, input.now);
  let facts: Map<string, EventFactsV1> | undefined;
  if (input.reader && observations.length) {
    const maxPages = Math.max(0, Math.min(input.max_pages ?? 6, input.meter?.caps.max_pages ?? Infinity));
    const read = await readSources({ candidates: readingCandidates(input.subject, observations, target, input.now), reader: input.reader,
      meter: input.meter ?? null, maxPages, now: input.now, shouldStop: input.shouldStop });
    facts = read.facts;
    counts.reading = read.report;
    if (read.report.stopped) errors.push(`reading stopped: ${read.report.stopped}`);
  }
  const refused: string[] = [];
  const built = buildSignals(input.workspace_id, input.subject, observations, input.brain, input.now, input.method, input.source.provider,
    { facts, target, refused_merges: refused });
  if (refused.length) counts.refused_merges = refused.slice(0, 20);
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
    if (s.assessment) {
      if (target.window) (counts.timing ??= {})[s.assessment.timing.status] = ((counts.timing ??= {})[s.assessment.timing.status] ?? 0) + 1;
      (counts.prospects ??= {})[s.assessment.prospect_status] = ((counts.prospects ??= {})[s.assessment.prospect_status] ?? 0) + 1;
    }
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
