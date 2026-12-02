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
//   * Model usage: the LISA engine is deterministic (no model call), so model_usd is 0 and reported.

export type PriceKey = "firecrawl_search" | "apify_linkedin_jobs";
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
  if (key === "firecrawl_search") {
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

export interface RunCaps {
  /** Hard cap on provider requests in one run (searches + job runs). */
  max_requests: number;
  /** Hard cap on provider USD in one run. Null = no USD cap (credits still counted). */
  max_usd: number | null;
}

export interface RunEstimate {
  provider_requests: number;
  firecrawl_credits: number;
  job_results: number;
  provider_usd: number | null;
  model_usd: 0;
  total_usd: number | null;
  within_caps: boolean;
  refusal: string | null;
  prices: Array<{ key: PriceKey; usd_per_unit: number | null; status: "ok" | "price_unknown" | "price_expired"; verified_on: string | null }>;
}

/** Worst-case estimate for a planned run, before anything is sent. */
export function estimateRun(i: {
  queries: number; limit: number; sources: number; job_max_results: number; now: Date;
  caps: RunCaps; env?: Record<string, string | undefined>;
}): RunEstimate {
  const fc = priceFor("firecrawl_search", i.now, i.env);
  const ap = priceFor("apify_linkedin_jobs", i.now, i.env);
  const credits = i.queries * firecrawlSearchCredits(i.limit, i.sources);
  const jobs = i.job_max_results > 0 ? i.job_max_results : 0;
  const requests = i.queries + (jobs > 0 ? 1 : 0);
  const fcUsd = i.queries === 0 ? 0 : fc.ok ? credits * fc.usd_per_unit : null;
  const apUsd = jobs === 0 ? 0 : ap.ok ? jobs * ap.usd_per_unit : null;
  const provider_usd = fcUsd === null || apUsd === null ? null : round5(fcUsd + apUsd);
  let refusal: string | null = null;
  if (requests > i.caps.max_requests) refusal = `requests ${requests} exceed the per-run cap ${i.caps.max_requests}`;
  else if (i.caps.max_usd !== null && provider_usd === null) refusal = "a USD cap is set and a price is unknown or expired (fail-closed)";
  else if (i.caps.max_usd !== null && provider_usd! > i.caps.max_usd) refusal = `estimated $${provider_usd} exceeds the per-run cap $${i.caps.max_usd}`;
  const row = (k: PriceKey, p: PriceLookup) => ({
    key: k, usd_per_unit: p.ok ? p.usd_per_unit : null, status: p.ok ? "ok" as const : p.reason, verified_on: p.entry?.verified_on ?? null,
  });
  return {
    provider_requests: requests, firecrawl_credits: credits, job_results: jobs,
    provider_usd, model_usd: 0, total_usd: provider_usd, within_caps: refusal === null, refusal,
    prices: [row("firecrawl_search", fc), row("apify_linkedin_jobs", ap)],
  };
}

export interface CostSummary {
  provider_requests: number;
  firecrawl_credits: number;
  job_results: number;
  provider_usd: number | null;
  model_usd: 0;
  total_usd: number | null;
  refused: string[];
  caps: RunCaps;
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
    const p = priceFor(key, this.now, this.env);
    if (!p.ok && this.caps.max_usd !== null) return refuse(p.reason);
    const worstUsd = p.ok ? worstUnits * p.usd_per_unit : 0;
    if (this.caps.max_usd !== null && this.usd + this.reservedUsd + worstUsd > this.caps.max_usd + 1e-9) return refuse("run_usd_cap");
    const id = `r${++this.seq}`;
    this.open.set(id, { key, usd: worstUsd });
    this.reservedUsd += worstUsd;
    return { ok: true, id };
  }

  /** `units` = credits (Firecrawl) or billed results (Apify) the provider reported. */
  settle(id: string, units: number, sent: boolean) {
    const r = this.open.get(id);
    if (!r) return;
    this.open.delete(id);
    this.reservedUsd -= r.usd;
    if (!sent) return;
    this.requests++;
    const u = Math.max(0, Number(units) || 0);
    if (r.key === "firecrawl_search") this.credits += u; else this.results += u;
    const p = priceFor(r.key, this.now, this.env);
    if (p.ok) this.usd += u * p.usd_per_unit; else if (u > 0) this.usdUnknown = true;
  }

  summary(): CostSummary {
    const provider_usd = this.usdUnknown ? null : round5(this.usd);
    return {
      provider_requests: this.requests, firecrawl_credits: this.credits, job_results: this.results,
      provider_usd, model_usd: 0, total_usd: provider_usd, refused: [...this.refused], caps: this.caps,
    };
  }
}

/** USD per verified signal; null when nothing was verified or the USD figure is unknown. */
export function costPerVerified(usd: number | null, verified: number): number | null {
  if (usd === null || verified <= 0) return null;
  return round5(usd / verified);
}

function round5(n: number) { return Math.round(n * 1e5) / 1e5; }
