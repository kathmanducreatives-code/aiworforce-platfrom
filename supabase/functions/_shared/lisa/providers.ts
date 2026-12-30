// LISA V2 — PROVIDER ADAPTERS and the metered budget.
//
// Credentials: LISA-scoped only (LISA_FIRECRAWL_API_KEY, LISA_APIFY_API_TOKEN), per-workspace
// authorization (LISA_PROVIDER_WORKSPACES) — see lisaProviderAuthorized below.
// Search: Firecrawl /v2/search (news + web lists, date window via `tbs`, country).
// Job postings: Apify curious_coder/linkedin-jobs-scraper (structured; capped at
// the provider). Selection is EXPLICIT (providerReadiness): a missing key makes
// that capability unavailable; there is no paid fallback provider.
//
// Every call is reserved BEFORE it is sent (authorizeProviderCall, capability
// `signal_search`, ledger kind `monitoring_call` for scheduled scans) and
// settled on what actually happened. Scheduled scans additionally respect the
// workspace's monitoring_budgets period ceiling. A refusal stops the pass; it
// is never replaced by a fabricated result.

import {
  authorizeProviderCall, settleProviderCall, type CreditDb, type CreditEnforcementMode,
} from "../creditAuthorization.ts";
import type { CallBudget } from "./pipeline.ts";
import type { JobPosting, JobPostingSource, JobSearchResult, SearchHit, SearchResult, SearchSource } from "./types.ts";
import { buildLinkedInJobsSearchUrls, JOBS_ACTOR_MAX_COUNT, JOBS_ACTOR_MIN_COUNT } from "../curiousCoderJobsInput.ts";
import { normalizeApifyJobRow } from "../apifyJobsNormalizer.ts";
import { documentCredits } from "../firecrawlCostModel.ts";
import { allowedScrapeUrl } from "../firecrawlRequestGuard.ts";
import { originalSourceUrl } from "./sourceQuality.ts";

/** Firecrawl `tbs` for a date window (days). Verified values: qdr:d / qdr:w / qdr:m / qdr:y. */
export function tbsForWindow(days: number | undefined): string | null {
  if (!days || !Number.isFinite(days) || days <= 0) return null;
  if (days <= 1) return "qdr:d";
  if (days <= 7) return "qdr:w";
  if (days <= 31) return "qdr:m";
  return "qdr:y";
}

/**
 * Firecrawl news results carry a RELATIVE date ("3 months ago", "2 days ago"). Hours and days are
 * converted to a date; weeks, months and years are approximate (the text's own date wins over them).
 */
export function parseRelativeDate(raw: unknown, now: Date): { date: string | null; precision: "exact" | "approximate" | null } {
  if (typeof raw !== "string" || !raw.trim()) return { date: null, precision: null };
  const t = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return { date: t.slice(0, 10), precision: "exact" };
  const m = t.match(/^(\d+|an?|one)\s+(minute|hour|day|week|month|year)s?\s+ago$/i);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : 1;
    const unit = m[2].toLowerCase();
    const days = unit === "minute" || unit === "hour" ? 0 : unit === "day" ? n : unit === "week" ? 7 * n : unit === "month" ? 30 * n : 365 * n;
    const d = new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
    return { date: d, precision: unit === "minute" || unit === "hour" || unit === "day" ? "exact" : "approximate" };
  }
  const parsed = Date.parse(t);
  if (Number.isFinite(parsed)) return { date: new Date(parsed).toISOString().slice(0, 10), precision: "exact" };
  return { date: null, precision: null };
}

export interface FirecrawlOptions {
  /** Result lists to request. Each one is billed separately (2 credits / 10 results). Default news + web. */
  sources?: Array<"news" | "web">;
  /** ISO country for result localisation (Firecrawl default US). */
  country?: string;
  now?: () => Date;
}

/** Firecrawl /v2/search. `fetchImpl` is injectable so tests never reach the network. */
export function firecrawlSource(apiKey: string | undefined, fetchImpl: typeof fetch = fetch, opts: FirecrawlOptions = {}): SearchSource {
  const sources = opts.sources?.length ? opts.sources : ["news", "web"];
  return {
    provider: "firecrawl",
    async search(query, { limit, signal, window_days, country }): Promise<SearchResult> {
      if (!apiKey) return { hits: [], error: "not_configured", credits: 0 };
      const body: Record<string, unknown> = { query: query.slice(0, 500), limit, sources: sources.map((type) => ({ type })) };
      const tbs = tbsForWindow(window_days);
      if (tbs) body.tbs = tbs;
      const c = country ?? opts.country;
      if (c) body.country = c;
      try {
        const res = await fetchImpl("https://api.firecrawl.dev/v2/search", {
          method: "POST", signal,
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.status === 429) return { hits: [], error: "http_429", credits: 0 };
        if (res.status === 401 || res.status === 403) return { hits: [], error: "unauthorized", credits: 0 };
        if (res.status === 402) return { hits: [], error: "payment_required", credits: 0 };
        if (!res.ok) return { hits: [], error: `http_${res.status}`, credits: 0 };
        const data = await res.json().catch(() => null);
        const web = (Array.isArray(data?.data?.web) && data.data.web) || (Array.isArray(data?.web) && data.web) || null;
        const news = (Array.isArray(data?.data?.news) && data.data.news) || null;
        if (!web && !news) return { hits: [], error: "invalid_response", credits: Number(data?.creditsUsed) || 0 };
        const now = opts.now?.() ?? new Date();
        const str = (v: unknown) => (typeof v === "string" ? v : null);
        // D1: unwrap redirects that carry the publisher URL; an opaque one stays and extract() drops it.
        const sourceUrl = (v: unknown) => { const u = str(v); return u ? (originalSourceUrl(u) ?? u) : null; };
        const hits: SearchHit[] = [
          ...(news ?? []).map((h: Record<string, unknown>) => {
            const d = parseRelativeDate(h.date, now);
            return { url: sourceUrl(h.url), title: str(h.title), description: str(h.snippet) ?? str(h.description), markdown: str(h.markdown),
              published_at: d.date, published_precision: d.precision, kind: "news" as const };
          }),
          ...(web ?? []).map((h: Record<string, unknown>) => {
            const d = parseRelativeDate(h.publishedDate ?? h.date, now);
            return { url: sourceUrl(h.url), title: str(h.title), description: str(h.description), markdown: str(h.markdown),
              published_at: d.date, published_precision: d.precision, kind: "web" as const };
          }),
        ];
        const used = Number(data?.creditsUsed);
        return { hits, error: null, credits: Number.isFinite(used) && used >= 0 ? used : sources.length * Math.ceil(limit / 10) * 2 };
      } catch (_e) {
        if (signal?.aborted) return { hits: [], error: "timeout", credits: 0 };
        return { hits: [], error: "transport_error", credits: 0 };
      }
    },
  };
}

// ── V2.2 · ORIGINAL-SOURCE PAGES ────────────────────────────────────────────────────────────
/** One fetched page. `credits` is what Firecrawl bills for it (1 per page that produced a document). */
export interface PageFetchResult {
  status: "ok" | "empty" | "blocked" | "not_found" | "timeout" | "error" | "refused";
  markdown: string;
  final_url: string | null;
  credits: number;
  detail: string | null;
}
/** The page seam: Firecrawl /v2/scrape in production, recorded pages in tests. */
export interface PageSource {
  readonly provider: string;
  fetch(url: string, opts: { signal?: AbortSignal }): Promise<PageFetchResult>;
}
/** Pages larger than this are cut before they reach the model (the model sees MAX_PAGE_CHARS of them). */
export const PAGE_MAX_BYTES = 400_000;

/**
 * Firecrawl /v2/scrape with LISA's OWN key (never the shared FIRECRAWL_API_KEY). Main content only,
 * markdown only, no PDF parsing, no actions, no screenshots — one credit per page. The URL passes the
 * same SSRF guard the browser-facing scrape uses. ONE attempt: a failed page is reported, never retried.
 */
export function firecrawlPageSource(apiKey: string | undefined, fetchImpl: typeof fetch = fetch): PageSource {
  return {
    provider: "firecrawl",
    async fetch(url, { signal }): Promise<PageFetchResult> {
      const none = (status: PageFetchResult["status"], detail: string | null, credits = 0): PageFetchResult => ({ status, markdown: "", final_url: null, credits, detail });
      if (!apiKey) return none("refused", "not_configured");
      const safe = allowedScrapeUrl(url);
      if (!safe) return none("refused", "url_not_allowed");
      // A PDF is not read: Firecrawl's `parsers: []` returns it as base64 (1 credit), never as text.
      if (/\.pdf$/i.test(safe.pathname)) return none("refused", "pdf_not_read");
      try {
        const res = await fetchImpl("https://api.firecrawl.dev/v2/scrape", {
          method: "POST", signal,
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({ url: safe.toString(), formats: ["markdown"], onlyMainContent: true, parsers: [], blockAds: true, timeout: 20_000 }),
        });
        if (res.status === 404) return none("not_found", "http_404");
        if (res.status === 401 || res.status === 403) return none("blocked", `http_${res.status}`);
        // Firecrawl bills a document only; an outright failure / timeout returns none. LISA's meter
        // still settles a timed-out page at 1 credit (conservative: it cannot see Firecrawl's ledger).
        if (res.status === 408) return none("timeout", "http_408");
        if (!res.ok) return none("error", `http_${res.status}`);
        const data = await res.json().catch(() => null);
        const md = typeof data?.data?.markdown === "string" ? data.data.markdown.slice(0, PAGE_MAX_BYTES) : "";
        const finalUrl = typeof data?.data?.metadata?.sourceURL === "string" ? data.data.metadata.sourceURL
          : typeof data?.data?.metadata?.url === "string" ? data.data.metadata.url : null;
        const cost = documentCredits(data?.data?.metadata, 1).credits;
        const code = Number(data?.data?.metadata?.statusCode);
        if (code === 404) return { ...none("not_found", "page_404", cost) };
        // A document that turned out to be a PDF (content type, or base64 instead of text) cost its credit
        // but is never sent to the model.
        const ctype = String(data?.data?.metadata?.contentType ?? "").toLowerCase();
        if (ctype.includes("pdf") || /^(?:JVBERi|data:application\/pdf)/.test(md.trim())) return { ...none("empty", "pdf_not_parsed", cost), final_url: finalUrl };
        if (!md.trim()) return { ...none("empty", "no_content", cost), final_url: finalUrl };
        return { status: "ok", markdown: md, final_url: finalUrl, credits: cost, detail: null };
      } catch (_e) {
        return signal?.aborted ? none("timeout", "timeout") : none("error", "transport_error");
      }
    },
  };
}

/** Recorded pages for tests and offline replays (url → markdown, or a status). */
export function fixturePageSource(pages: Record<string, string | PageFetchResult["status"]>, provider = "fixture"): PageSource & { fetched: string[] } {
  const src = {
    provider, fetched: [] as string[],
    fetch(url: string) {
      src.fetched.push(url);
      const v = pages[url];
      if (v === undefined) return Promise.resolve({ status: "not_found" as const, markdown: "", final_url: null, credits: 0, detail: "fixture_missing" });
      if (typeof v === "string" && !["ok", "empty", "blocked", "not_found", "timeout", "error", "refused"].includes(v)) {
        return Promise.resolve({ status: "ok" as const, markdown: v, final_url: url, credits: 1, detail: null });
      }
      return Promise.resolve({ status: v as PageFetchResult["status"], markdown: "", final_url: null, credits: v === "empty" ? 1 : 0, detail: "fixture" });
    },
  };
  return src;
}

/** The jobs actor LISA may call (the same one ATLAS's registry names; overridable by env). */
export const LISA_JOBS_ACTOR_DEFAULT = "curious_coder/linkedin-jobs-scraper";
/** LinkedIn search `f_TPR` (posted within, seconds). */
const tprFor = (days: number) => `r${Math.max(1, Math.round(days)) * 86_400}`;

/**
 * Structured job postings through Apify (run-sync-get-dataset-items). Reuses ATLAS's URL builder and
 * row normalizer read-only. The run is capped AT THE PROVIDER: `maxItems` and `maxTotalChargeUsd`,
 * and the actor input carries both `count` (ATLAS's field) and `limitPerSource` (the field the actor's
 * page documents) so either reading of the input stays bounded. One run, no retry.
 */
export function apifyJobsSource(token: string | undefined, fetchImpl: typeof fetch = fetch, opts: {
  actorId?: string; usdPerResult?: number; timeoutS?: number; baseUrl?: string;
} = {}): JobPostingSource {
  const actor = opts.actorId || LISA_JOBS_ACTOR_DEFAULT;
  const base = opts.baseUrl ?? "https://api.apify.com";
  return {
    provider: "apify_jobs",
    async search(i): Promise<JobSearchResult> {
      if (!token) return { postings: [], error: "not_configured", results_billed: 0 };
      const keywords = i.keywords.filter((k) => k && k.trim()).slice(0, 3);
      if (!keywords.length) return { postings: [], error: "no_keywords", results_billed: 0 };
      const max = Math.max(JOBS_ACTOR_MIN_COUNT, Math.min(JOBS_ACTOR_MAX_COUNT, Math.floor(i.max_results)));
      const urls = buildLinkedInJobsSearchUrls(keywords, i.location).map((u) => {
        const x = new URL(u); x.searchParams.set("f_TPR", tprFor(i.posted_within_days)); return x.toString();
      });
      const input = { urls, count: max, limitPerSource: Math.max(1, Math.ceil(max / urls.length)), scrapeCompany: false };
      const capUsd = Math.ceil(max * (opts.usdPerResult ?? 0.001) * 1e5 + 1e3) / 1e5; // results + a $0.01 start allowance
      const q = new URLSearchParams({ maxItems: String(max), maxTotalChargeUsd: capUsd.toFixed(5), timeout: String(opts.timeoutS ?? 120) });
      try {
        const res = await fetchImpl(`${base}/v2/acts/${actor.replace("/", "~")}/run-sync-get-dataset-items?${q}`, {
          method: "POST", signal: i.signal,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(input),
        });
        if (res.status === 429) return { postings: [], error: "http_429", results_billed: 0 };
        if (res.status === 401 || res.status === 403) return { postings: [], error: "unauthorized", results_billed: 0 };
        if (res.status === 402) return { postings: [], error: "payment_required", results_billed: 0 };
        if (!res.ok) return { postings: [], error: `http_${res.status}`, results_billed: 0 };
        const rows = await res.json().catch(() => null);
        if (!Array.isArray(rows)) return { postings: [], error: "invalid_response", results_billed: 0 };
        const list = rows.slice(0, max);
        const postings: JobPosting[] = list.map((r) => {
          const n = normalizeApifyJobRow(r);
          const raw = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
          const state = String(raw.jobState ?? raw.state ?? raw.applicationStatus ?? "").toLowerCase();
          return {
            company: n.company, company_domain: n.domain, company_linkedin: n.linkedinUrl, title: n.jobTitle, url: n.jobUrl,
            posted_at: n.postedAt, location: n.location, employment_type: n.employmentType, description: n.jobDescription,
            provider_job_id: n.providerJobId,
            closed: raw.closed === true || raw.isClosed === true || /closed|expired|no longer accepting/.test(state),
          };
        });
        return { postings, error: null, results_billed: rows.length };
      } catch (_e) {
        if (i.signal?.aborted) return { postings: [], error: "timeout", results_billed: 0 };
        return { postings: [], error: "transport_error", results_billed: 0 };
      }
    },
  };
}

export type ProviderState = "available" | "missing_credentials" | "disabled" | "fixture" | "not_authorized";
export interface ProviderReadiness {
  search: { provider: "firecrawl" | "fixture" | null; state: ProviderState; detail: string };
  jobs: { provider: "apify_jobs" | null; state: ProviderState; detail: string };
  /** Shared project keys that exist but LISA deliberately ignores (names only). */
  shared_keys_ignored: string[];
}

// SEPARATE PROVIDER AUTHORIZATION (unified integration, 2026-12-02). The project-wide keys
// FIRECRAWL_API_KEY and APIFY_API_TOKEN are read by lead-pipeline, pilot-chat, run-radar-scan,
// run-agent and the Brain draft generator; ATLAS's installer REFUSES APIFY_API_TOKEN to keep its
// provider isolation. LISA therefore never reads them. It reads only its own scoped secrets, and a
// live LISA provider is authorized only for workspaces listed in LISA_PROVIDER_WORKSPACES — never a
// fixture workspace. Setting a LISA key authorizes nothing for ATLAS, Radar or chat, and vice versa.
export const LISA_SEARCH_KEY = "LISA_FIRECRAWL_API_KEY";
export const LISA_JOBS_KEY = "LISA_APIFY_API_TOKEN";
export const SHARED_PROVIDER_KEYS = ["FIRECRAWL_API_KEY", "APIFY_API_TOKEN"] as const;

const csvList = (v: string | undefined) => String(v ?? "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean);

/** May a LIVE provider run for this workspace? Listed in LISA_PROVIDER_WORKSPACES and not a fixture workspace. */
export function lisaProviderAuthorized(env: Record<string, string | undefined>, workspaceId: string): { ok: boolean; reason: string } {
  const ws = workspaceId.toLowerCase();
  if (csvList(env.LISA_FIXTURE_WORKSPACES).includes(ws)) return { ok: false, reason: "a fixture workspace never uses a live provider" };
  if (!csvList(env.LISA_PROVIDER_WORKSPACES).includes(ws)) return { ok: false, reason: "this workspace is not listed in LISA_PROVIDER_WORKSPACES" };
  return { ok: true, reason: "authorized" };
}

/**
 * Explicit provider selection. Nothing falls back to another paid provider: a missing key means
 * that capability is UNAVAILABLE and says so. Only secret NAMES are reported, never values.
 */
export function providerReadiness(env: Record<string, string | undefined>, fixture: boolean, workspaceId?: string): ProviderReadiness {
  const shared_keys_ignored = SHARED_PROVIDER_KEYS.filter((k) => !!env[k]);
  if (fixture) {
    return {
      search: { provider: "fixture", state: "fixture", detail: "Fixture mode: synthetic test data, no provider is called." },
      jobs: { provider: null, state: "fixture", detail: "Fixture mode: no job provider is called." },
      shared_keys_ignored,
    };
  }
  const auth = workspaceId ? lisaProviderAuthorized(env, workspaceId) : { ok: true, reason: "" };
  const searchOn = (env.LISA_SEARCH_PROVIDER ?? "firecrawl").toLowerCase();
  const search: ProviderReadiness["search"] = searchOn !== "firecrawl"
    ? { provider: null, state: "disabled", detail: `LISA_SEARCH_PROVIDER=${searchOn} is not a supported provider; search is off.` }
    : !env[LISA_SEARCH_KEY]
      ? { provider: "firecrawl", state: "missing_credentials", detail: `${LISA_SEARCH_KEY} is not set; news and web collection is unavailable (the shared FIRECRAWL_API_KEY is never used by LISA).` }
      : !auth.ok ? { provider: "firecrawl", state: "not_authorized", detail: `Firecrawl is configured, but ${auth.reason}.` }
      : { provider: "firecrawl", state: "available", detail: "Firecrawl /v2/search (news + web)." };
  const jobsOn = (env.LISA_JOBS_PROVIDER ?? "off").toLowerCase();
  const jobs: ProviderReadiness["jobs"] = jobsOn !== "apify"
    ? { provider: null, state: "disabled", detail: "LISA_JOBS_PROVIDER is not 'apify'; job-posting collection is off." }
    : !env[LISA_JOBS_KEY]
      ? { provider: "apify_jobs", state: "missing_credentials", detail: `${LISA_JOBS_KEY} is not set; job-posting collection is unavailable (the shared APIFY_API_TOKEN is never used by LISA).` }
      : !auth.ok ? { provider: "apify_jobs", state: "not_authorized", detail: `Apify jobs is configured, but ${auth.reason}.` }
      : { provider: "apify_jobs", state: "available", detail: `Apify ${env.APIFY_ACTOR_JOBS || LISA_JOBS_ACTOR_DEFAULT}.` };
  return { search, jobs, shared_keys_ignored };
}

/** Recorded responses, keyed by query (exact) or by a function. For tests and `dev:lisa`. */
export function fixtureSource(respond: (query: string) => SearchResult | "hang" | "throw", provider = "fixture"): SearchSource {
  return {
    provider,
    search(query, { signal }) {
      const r = respond(query);
      if (r === "throw") return Promise.reject(new Error("fixture provider threw"));
      if (r === "hang") {
        return new Promise((resolve) => signal?.addEventListener("abort", () => resolve({ hits: [], error: "timeout", credits: 0 })));
      }
      return Promise.resolve(structuredClone(r));
    },
  };
}

/** An in-memory budget for tests: allows `n` calls, then refuses. */
export function countingBudget(n: number): CallBudget & { authorized: number; settled: Array<{ credits: number; ok: boolean }> } {
  const b = {
    authorized: 0,
    settled: [] as Array<{ credits: number; ok: boolean }>,
    authorize(_q: string) {
      if (b.authorized >= n) return Promise.resolve({ ok: false as const, reason: "budget_exhausted" });
      b.authorized++;
      return Promise.resolve({ ok: true as const, token: `t${b.authorized}` });
    },
    settle(_t: string, credits: number, ok: boolean) { b.settled.push({ credits, ok }); return Promise.resolve(); },
  };
  return b;
}

/**
 * The production budget: the credit ledger, plus — for scheduled scans — the
 * monitoring period ceiling. `remainingPeriodCredits` is read ONCE per tick by
 * the caller (monitoring_spend_in_period vs monitoring_budgets.period_ceiling)
 * and decremented locally so one tick can never overshoot it.
 */
export function ledgerBudget(i: {
  db: CreditDb; workspace_id: string; run_key: string; mode: CreditEnforcementMode;
  scheduled: boolean; remainingPeriodCredits: number | null; price: number;
  /** V2.2: `signal_source_read` for original-source page reads; searches stay `signal_search`. */
  capability?: "signal_search" | "signal_source_read";
}): CallBudget {
  let remaining = i.remainingPeriodCredits;
  let seq = 0;
  return {
    async authorize(query) {
      if (remaining !== null && remaining < i.price) return { ok: false, reason: "monitoring_period_ceiling" };
      const cap = i.capability ?? "signal_search";
      const key = `lisa:${i.run_key}:${cap === "signal_search" ? "" : "read:"}${seq++}:${query.slice(0, 80)}`;
      const auth = await authorizeProviderCall({
        db: i.db, workspace_id: i.workspace_id, logical_call_key: key, task_id: null, capability: cap,
        mode: i.mode, amount: i.price, persistence_authority: i.scheduled ? "monitoring_engine" : null,
      });
      if (!auth.allowed) return { ok: false, reason: auth.reason };
      if (remaining !== null) remaining -= i.price;
      return { ok: true, token: auth.transaction_id ?? "" };
    },
    async settle(token, credits, ok) {
      await settleProviderCall({ db: i.db, transaction_id: token || null, started: credits > 0, amount: i.price });
    },
  };
}
