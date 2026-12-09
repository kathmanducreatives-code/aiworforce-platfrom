// LISA · COST MODEL (2026-12-01). PURE: a verified price table, a run estimate and a per-run meter
// with hard caps. No network, no clock of its own (the caller passes `now`).
//
//   * Provider CREDITS (what Firecrawl bills) and USD are kept separate. A credit becomes USD only
//     through a priced entry; Free-plan credits are reported as credits, never as $0.
//   * Every price carries `verified_on` and `expires_on`. When a USD cap is set and the price is
//     unknown or expired, the meter REFUSES the call (fail-closed). Without a USD cap, the call is
//     still counted in credits/results, and the USD figure is reported as unknown — never invented.
//   * Caps are reserved BEFORE a call (worst case for that call) and settled on what the provider
//     reported. A refused reservation stops collection; there is no paid fallback provider.
//   * Model usage (V2.2): only the bounded source-reading stage calls a model (grounded fact
//     extraction). Its USD is metered separately (`model_usd`) and capped per run before every call.
//
// HARD LIMITS vs ESTIMATED LIMITS (V2.2, stated so nobody mistakes one for the other):
//   HARD  — counted, never exceeded: provider requests per run (max_requests), original-source pages
//           per run (max_pages), output tokens per extraction call, page characters sent to the model.
//   ESTIMATED — enforced on a worst-case estimate BEFORE each call and settled on what was reported:
//           provider USD (max_usd; Firecrawl bills credits, USD depends on the plan) and model USD
//           (max_model_usd; priced from reported token usage). A call whose worst case does not fit
//           what is left is refused, and nothing further is sent in that run.

export type PriceKey = "firecrawl_search" | "firecrawl_scrape" | "apify_linkedin_jobs";
export type PriceUnit = "credit" | "result";

export interface PriceEntry {
  key: PriceKey;
  provider: "firecrawl" | "apify";
  unit: PriceUnit;
  /** USD per unit. Null = not stated by the provider for this plan. */
  usd_per_unit: number | null;
  /** How the figure was derived, in words a reviewer can check. */
  basis: string;
  source_url: string;
  verified_on: string;   // YYYY-MM-DD
  expires_on: string;    // YYYY-MM-DD — after this the entry is treated as unknown
}

/**
 * Verified 2026-12-01 against the providers' own pages (see docs/lisa/REAL_INTELLIGENCE_2026-12-01.md).
 * Firecrawl's USD per credit depends on the plan. The default is the WORST documented rate
 * (Hobby auto-recharge: $5 per 1,000 credits = $0.005). A cheaper plan rate can be set with
 * LISA_FIRECRAWL_USD_PER_CREDIT; the env value is used only while this entry is in date.
 */
export const PRICE_TABLE: Readonly<Record<PriceKey, PriceEntry>> = Object.freeze({
  firecrawl_search: {
    key: "firecrawl_search", provider: "firecrawl", unit: "credit", usd_per_unit: 0.005,
    basis: "Search: 2 credits per 10 results per source (rounded up), +1 credit/page only when scraping. " +
      "USD/credit: worst documented rate, Hobby auto-recharge $5 per 1,000 credits. Free plan: 1,000 credits/month at $0.",
    source_url: "https://www.firecrawl.dev/pricing", verified_on: "2026-12-01", expires_on: "2027-03-01",
  },
  firecrawl_scrape: {
    key: "firecrawl_scrape", provider: "firecrawl", unit: "credit", usd_per_unit: 0.005,
    basis: "Scrape: 1 credit per page that returned a document (+1 credit per PDF page). Same USD/credit rule as search " +
      "(worst documented rate unless LISA_FIRECRAWL_USD_PER_CREDIT is set).",
    source_url: "https://docs.firecrawl.dev/billing", verified_on: "2026-12-01", expires_on: "2027-03-01",
  },
  apify_linkedin_jobs: {
    key: "apify_linkedin_jobs", provider: "apify", unit: "result", usd_per_unit: 0.001,
    basis: "curious_coder/linkedin-jobs-scraper: pay per event, 'from $1.00 / 1,000 results'. " +
      "The run is also capped at the provider with maxItems and maxTotalChargeUsd.",
    source_url: "https://apify.com/curious_coder/linkedin-jobs-scraper", verified_on: "2026-12-01", expires_on: "2027-03-01",
  },
});

export type PriceLookup = { ok: true; usd_per_unit: number; entry: PriceEntry } | { ok: false; reason: "price_unknown" | "price_expired"; entry: PriceEntry | null };

export function priceFor(key: PriceKey, now: Date, env: Record<string, string | undefined> = {}, table = PRICE_TABLE): PriceLookup {
  const entry = table[key] ?? null;
  if (!entry) return { ok: false, reason: "price_unknown", entry: null };
  if (now.toISOString().slice(0, 10) > entry.expires_on) return { ok: false, reason: "price_expired", entry };
  let usd = entry.usd_per_unit;
  if (key === "firecrawl_search" || key === "firecrawl_scrape") {
    const o = Number(env.LISA_FIRECRAWL_USD_PER_CREDIT);
    if (env.LISA_FIRECRAWL_USD_PER_CREDIT !== undefined && Number.isFinite(o) && o >= 0) usd = o;
  }
  if (usd === null || !Number.isFinite(usd)) return { ok: false, reason: "price_unknown", entry };
  return { ok: true, usd_per_unit: usd, entry };
}

/** Firecrawl search credits for one request: 2 per 10 results, per requested source, rounded up. */
export function firecrawlSearchCredits(limit: number, sources = 1): number {
  const l = Math.max(1, Math.floor(limit));
  return Math.max(1, sources) * Math.ceil(l / 10) * 2;
}

/** Firecrawl /scrape: 1 credit per page (PDF parsing is not requested; see providers.firecrawlPageSource). */
export const SCRAPE_CREDITS_PER_PAGE = 1;

export interface RunCaps {
  /** Hard cap on provider requests in one run (searches + job runs). */
  max_requests: number;
  /** Hard cap on provider USD in one run. Null = no USD cap (credits still counted). */
  max_usd: number | null;
  /** V2.2 · HARD cap on original-source pages read in one run (0 = source reading off). */
  max_pages?: number;
  /** V2.2 · ESTIMATED cap on model USD in one run (grounded extraction). */
  max_model_usd?: number;
  /**
   * V2.2 · ESTIMATED cap on provider USD + model USD together (LISA_RUN_MAX_TOTAL_USD). Null/absent =
   * no combined cap (each part still has its own). Every reservation (search, page or model call)
   * must fit what is left of it at its worst case.
   */
  max_total_usd?: number | null;
}

export interface RunEstimate {
  provider_requests: number;
  firecrawl_credits: number;
  job_results: number;
  provider_usd: number | null;
  /** Worst-case model USD: the run's model budget when source reading is on, else 0. */
  model_usd: number;
  total_usd: number | null;
  within_caps: boolean;
  /** V2.2 · the four units, worst case. */
  search_credits?: number;
  scrape_credits?: number;
  pages?: number;
  refusal: string | null;
  prices: Array<{ key: PriceKey; usd_per_unit: number | null; status: "ok" | "price_unknown" | "price_expired"; verified_on: string | null }>;
}

/** Worst-case estimate for a planned run, before anything is sent. */
export function estimateRun(i: {
  queries: number; limit: number; sources: number; job_max_results: number; now: Date;
  caps: RunCaps; env?: Record<string, string | undefined>;
  /** V2.2 · original-source pages that may be read (worst case = the page cap). */
  pages?: number;
}): RunEstimate {
  const fc = priceFor("firecrawl_search", i.now, i.env);
  const ap = priceFor("apify_linkedin_jobs", i.now, i.env);
  const searchCredits = i.queries * firecrawlSearchCredits(i.limit, i.sources);
  const pages = Math.max(0, Math.floor(i.pages ?? 0));
  const scrapeCredits = pages * SCRAPE_CREDITS_PER_PAGE;
  const credits = searchCredits + scrapeCredits;
  const jobs = i.job_max_results > 0 ? i.job_max_results : 0;
  const requests = i.queries + pages + (jobs > 0 ? 1 : 0);
  const fcUsd = credits === 0 ? 0 : fc.ok ? credits * fc.usd_per_unit : null;
  const apUsd = jobs === 0 ? 0 : ap.ok ? jobs * ap.usd_per_unit : null;
  const provider_usd = fcUsd === null || apUsd === null ? null : round5(fcUsd + apUsd);
  let refusal: string | null = null;
  if (requests > i.caps.max_requests) refusal = `requests ${requests} exceed the per-run cap ${i.caps.max_requests}`;
  else if (i.caps.max_usd !== null && provider_usd === null) refusal = "a USD cap is set and a price is unknown or expired (fail-closed)";
  else if (i.caps.max_usd !== null && provider_usd! > i.caps.max_usd) refusal = `estimated $${provider_usd} exceeds the per-run cap $${i.caps.max_usd}`;
  else if (i.caps.max_total_usd != null && provider_usd === null) refusal = "a combined USD cap is set and a price is unknown or expired (fail-closed)";
  else if (i.caps.max_total_usd != null && provider_usd! + (pages > 0 ? (i.caps.max_model_usd ?? 0) : 0) > i.caps.max_total_usd + 1e-9) {
    refusal = `estimated provider $${provider_usd} + model $${pages > 0 ? i.caps.max_model_usd ?? 0 : 0} exceeds the combined per-run cap $${i.caps.max_total_usd}`;
  }
  const row = (k: PriceKey, p: PriceLookup) => ({
    key: k, usd_per_unit: p.ok ? p.usd_per_unit : null, status: p.ok ? "ok" as const : p.reason, verified_on: p.entry?.verified_on ?? null,
  });
  const model_usd = pages > 0 ? round5(i.caps.max_model_usd ?? 0) : 0;
  return {
    provider_requests: requests, firecrawl_credits: credits, job_results: jobs,
    provider_usd, model_usd, total_usd: provider_usd === null ? null : round5(provider_usd + model_usd), within_caps: refusal === null, refusal,
    prices: [row("firecrawl_search", fc), row("firecrawl_scrape", priceFor("firecrawl_scrape", i.now, i.env)), row("apify_linkedin_jobs", ap)],
    search_credits: searchCredits, scrape_credits: scrapeCredits, pages,
  };
}

export interface CostSummary {
  provider_requests: number;
  /** All Firecrawl credits (search + scrape). */
  firecrawl_credits: number;
  job_results: number;
  provider_usd: number | null;
  /** Model USD for grounded extraction; 0 when no model was called (worst case for an unpriced reply). */
  model_usd: number | null;
  total_usd: number | null;
  refused: string[];
  caps: RunCaps;
  // ── V2.2: the four units, kept apart ──
  search_credits?: number;
  scrape_credits?: number;
  pages_read?: number;
  model_calls?: number;
  model_input_tokens?: number;
  model_output_tokens?: number;
  /** True when some model reply could not be priced and was counted at its reserved worst case. */
  model_usd_worst_case?: boolean;
}

/**
 * The per-run meter. `reserve` is called BEFORE each provider call with that call's worst case;
 * `settle` with what the provider reported. Reservations count against the caps until settled, so
 * concurrent calls within one run can never overshoot.
 */
export class RunCostMeter {
  private requests = 0;
  private credits = 0;
  private results = 0;
  private usd = 0;
  private usdUnknown = false;
  private reservedUsd = 0;
  private searchCredits = 0;
  private scrapeCredits = 0;
  private pages = 0;
  private openPages = 0;
  private modelUsd = 0;
  private modelUsdUnknown = false;
  private reservedModelUsd = 0;
  private modelCalls = 0;
  private inTok = 0;
  private outTok = 0;
  private openModel = new Map<string, number>();
  private open = new Map<string, { key: PriceKey; usd: number }>();
  private seq = 0;
  readonly refused: string[] = [];
  private stopped = false;

  constructor(readonly caps: RunCaps, private now: Date, private env: Record<string, string | undefined> = {}) {}

  /** Emergency stop / cancellation: every later reservation is refused. */
  stop(reason = "cancelled") { if (!this.stopped) { this.stopped = true; this.refused.push(reason); } }
  get isStopped() { return this.stopped; }

  reserve(key: PriceKey, worstUnits: number): { ok: true; id: string } | { ok: false; reason: string } {
    const refuse = (reason: string) => { this.refused.push(reason); return { ok: false as const, reason }; };
    if (this.stopped) return refuse("cancelled");
    if (this.requests + this.open.size + 1 > this.caps.max_requests) return refuse("run_request_cap");
    if (key === "firecrawl_scrape" && this.pages + this.openPages + 1 > (this.caps.max_pages ?? 0)) return refuse("run_page_cap");
    const p = priceFor(key, this.now, this.env);
    if (!p.ok && (this.caps.max_usd !== null || this.caps.max_total_usd != null)) return refuse(p.reason);
    const worstUsd = p.ok ? worstUnits * p.usd_per_unit : 0;
    if (this.caps.max_usd !== null && this.usd + this.reservedUsd + worstUsd > this.caps.max_usd + 1e-9) return refuse("run_usd_cap");
    if (!this.fitsTotal(worstUsd)) return refuse("run_total_usd_cap");
    const id = `r${++this.seq}`;
    this.open.set(id, { key, usd: worstUsd });
    this.reservedUsd += worstUsd;
    if (key === "firecrawl_scrape") this.openPages++;
    return { ok: true, id };
  }

  /**
   * Would a model call costing `worst` still fit (model cap and combined cap), given what is spent and
   * reserved now? Reserves nothing. Used BEFORE paying for a page, so a page is never bought for a
   * reading the model budget could not afford.
   */
  modelWouldFit(worst: number | null): boolean {
    if (this.stopped || worst === null || !Number.isFinite(worst)) return false;
    const cap = this.caps.max_model_usd ?? 0;
    if (cap <= 0 || this.modelUsd + this.reservedModelUsd + worst > cap + 1e-9) return false;
    return this.fitsTotal(worst);
  }

  /** Provider + model USD spent and reserved, plus `worst`, within the combined cap (no cap: true). */
  private fitsTotal(worst: number): boolean {
    const cap = this.caps.max_total_usd;
    if (cap == null) return true;
    return this.usd + this.reservedUsd + this.modelUsd + this.reservedModelUsd + worst <= cap + 1e-9;
  }

  /** Pages read so far (hard-capped by max_pages). */
  get pagesRead() { return this.pages; }

  /**
   * V2.2 · Reserve one model call's WORST-CASE USD (full input + the output-token ceiling) against
   * max_model_usd. Refused when it does not fit, when the run is stopped, or when no model budget is set.
   */
  reserveModel(worstUsd: number | null): { ok: true; id: string } | { ok: false; reason: string } {
    const refuse = (reason: string) => { this.refused.push(reason); return { ok: false as const, reason }; };
    if (this.stopped) return refuse("cancelled");
    const cap = this.caps.max_model_usd ?? 0;
    if (cap <= 0) return refuse("model_budget_not_set");
    if (worstUsd === null || !Number.isFinite(worstUsd)) return refuse("model_price_unknown");
    if (this.modelUsd + this.reservedModelUsd + worstUsd > cap + 1e-9) return refuse("run_model_usd_cap");
    if (!this.fitsTotal(worstUsd)) return refuse("run_total_usd_cap");
    const id = `m${++this.seq}`;
    this.openModel.set(id, worstUsd);
    this.reservedModelUsd += worstUsd;
    return { ok: true, id };
  }

  /** Settle a model call on reported usage. `usd` null = the reply could not be priced (counted as unknown). */
  settleModel(id: string, r: { sent: boolean; usd: number | null; input_tokens?: number | null; output_tokens?: number | null }) {
    const w = this.openModel.get(id);
    if (w === undefined) return;
    this.openModel.delete(id);
    this.reservedModelUsd -= w;
    if (!r.sent) return;
    this.modelCalls++;
    this.inTok += Math.max(0, Number(r.input_tokens) || 0);
    this.outTok += Math.max(0, Number(r.output_tokens) || 0);
    // An unpriced reply is charged at its reserved worst case so the cap still holds.
    if (r.usd === null) { this.modelUsdUnknown = true; this.modelUsd += w; } else this.modelUsd += Math.max(0, r.usd);
  }

  /** `units` = credits (Firecrawl) or billed results (Apify) the provider reported. */
  settle(id: string, units: number, sent: boolean) {
    const r = this.open.get(id);
    if (!r) return;
    this.open.delete(id);
    this.reservedUsd -= r.usd;
    if (!sent) { if (r.key === "firecrawl_scrape") this.openPages = Math.max(0, this.openPages - 1); return; }
    this.requests++;
    const u = Math.max(0, Number(units) || 0);
    if (r.key === "firecrawl_scrape") this.openPages = Math.max(0, this.openPages - 1);
    if (r.key === "firecrawl_search") { this.credits += u; this.searchCredits += u; }
    else if (r.key === "firecrawl_scrape") { this.credits += u; this.scrapeCredits += u; this.pages++; }
    else this.results += u;
    const p = priceFor(r.key, this.now, this.env);
    if (p.ok) this.usd += u * p.usd_per_unit; else if (u > 0) this.usdUnknown = true;
  }

  summary(): CostSummary {
    const provider_usd = this.usdUnknown ? null : round5(this.usd);
    // An unpriced model reply is counted at its reserved worst case, so model_usd is always a number
    // (an upper bound when model_usd_worst_case is true) and the run's spend is never under-reported.
    const model_usd = round5(this.modelUsd);
    return {
      provider_requests: this.requests, firecrawl_credits: this.credits, job_results: this.results,
      provider_usd, model_usd, total_usd: provider_usd === null || model_usd === null ? null : round5(provider_usd + model_usd),
      refused: [...this.refused], caps: this.caps,
      search_credits: this.searchCredits, scrape_credits: this.scrapeCredits, pages_read: this.pages,
      model_calls: this.modelCalls, model_input_tokens: this.inTok, model_output_tokens: this.outTok,
      model_usd_worst_case: this.modelUsdUnknown,
    };
  }
}

/** USD per verified signal; null when nothing was verified or the USD figure is unknown. */
export function costPerVerified(usd: number | null, verified: number): number | null {
  if (usd === null || verified <= 0) return null;
  return round5(usd / verified);
}

function round5(n: number) { return Math.round(n * 1e5) / 1e5; }
