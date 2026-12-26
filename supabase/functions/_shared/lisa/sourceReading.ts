// LISA V2.2 · BOUNDED ORIGINAL-SOURCE READING — after cheap filtering and deduplication, read at
// most a few original pages and extract grounded facts from them.
//
// WHERE IT SITS: search → cheap extraction → URL normalisation + grouping → THIS → identity
// re-keying → assessment → persistence. Nothing is scraped or sent to a model per search hit: a
// page is read only for a grouped candidate EVENT, one page per event, at most `max_pages` per run.
//
// WHICH EVENTS (deterministic order, documented so a reviewer can predict it):
//   1. candidates whose facility is in scope and whose company is a plausible name, where the
//      company's own announcement is available
//   2. in-scope candidates whose headline name is UNRESOLVED (a government announcer, a stray
//      word): the body may name the genuine prospect — the headline alone never rejects them
//   3. other in-scope candidates (independent news only)
//   4. candidates the SNIPPET suggests are out of scope or old (a snippet is not enough to discard
//      them, but they are read last)
//   Within a tier: more sources first, then a missing date, then the URL (stable).
//   Already-read URLs reuse their stored facts (no fetch, no model call).
//
// WHICH PAGE: the company's own site or wire release, else the first independent article; never a
// syndicated copy.
//
// COST: every page is reserved on the run meter (hard page cap, provider USD estimate) AND on the
// platform ledger (`signal_source_read`) before it is fetched; every model call reserves its
// worst-case USD (full prompt + output ceiling) before it is sent. A refusal at any of these stops
// ALL further reading in the run. A failed page or model call is NOT retried.
//
// WITHOUT A MODEL (2026-12-26). `model: null` reads the same pages by RULES (pageFacts.ts): the company and
// its website only, one page credit and no model call. `rules_first` calls the model only for a page the
// rules could not name. In both, pages go first to headlines that are unusable without them: an unconfirmed
// company, then a hit whose headline looked like the event but did not state it, then a missing website.
// PURE except for the injected page source and model.

import type { CallBudget } from "./pipeline.ts";
import { SCRAPE_CREDITS_PER_PAGE, type RunCostMeter } from "./costModel.ts";
import type { PageSource } from "./providers.ts";
import { readPageByRules } from "./pageFacts.ts";
import type { Observation } from "./types.ts";
import {
  buildExtractionUser, EXTRACTION_MAX_OUTPUT_TOKENS, EXTRACTION_SCHEMA, EXTRACTION_SYSTEM, type EventFactsV1, MAX_PAGE_CHARS, pageText, parseEventFacts,
} from "./eventFacts.ts";

/** The extraction prompt's fields around the page text (URL, headline, guess, note), at their largest. */
const PROMPT_OVERHEAD_CHARS = 1_500;
/** The most page text the rules look at (local work, no cost). */
const MAX_RULES_CHARS = 60_000;
import { domainOf } from "./extract.ts";
import { normalizeUrl } from "./sourceQuality.ts";

/** The model seam: grounded extraction through the shared model client (Luna, no retry). */
export interface FactModel {
  readonly model: string;
  /** Worst-case USD for a prompt of this size with the output ceiling; null when the model is unpriced. */
  worstCaseUsd(promptChars: number, maxOutputTokens: number): number | null;
  extract(i: { system: string; user: string; schema: typeof EXTRACTION_SCHEMA; maxTokens: number }): Promise<
    { ok: true; value: unknown; usd: number | null; input_tokens: number | null; output_tokens: number | null }
    | { ok: false; code: string; sent: boolean; usd: number | null; input_tokens: number | null; output_tokens: number | null }>;
}

export interface SourceReader {
  pages: PageSource;
  /** Null = rules only: no model is ever called. */
  model: FactModel | null;
  /** With a model: use it only for a page whose company the rules could not name. */
  rules_first?: boolean;
  /** Platform-credit budget for `signal_source_read` (the ledger); refusal stops reading. */
  budget: CallBudget;
  /** Facts already held for a normalised URL (read in an earlier run): reused, never re-bought. */
  cached?: Map<string, EventFactsV1>;
  timeout_ms?: number;
}

export interface ReadingCandidate {
  key: string;
  obs: Observation[];
  in_scope: boolean;
  unresolved: boolean;
  /** The snippet suggests the event is older than the window (not proof). */
  maybe_old: boolean;
  /** A hit the headline rules rejected although it looked like the event: read once more with its page. */
  near?: boolean;
}

export interface ReadingReport {
  planned: number;
  pages_read: number;
  cache_hits: number;
  page_failures: Record<string, number>;
  model_calls: number;
  model_failures: Record<string, number>;
  facts_kept: number;
  facts_rejected: number;
  /** Candidates not read because the page cap left no room (read in a later run, or never). */
  deferred: number;
  stopped: string | null;
  /** Pages whose company the rules named (no model call). Absent when rules were not used. */
  named_by_rules?: number;
  /** Rejected hits the page showed to be an event after all. */
  recovered?: number;
}

export const emptyReadingReport = (): ReadingReport => ({ planned: 0, pages_read: 0, cache_hits: 0, page_failures: {}, model_calls: 0,
  model_failures: {}, facts_kept: 0, facts_rejected: 0, deferred: 0, stopped: null });

const official = (o: Observation) => o.source_type === "company_site" || o.source_type === "press_release";

/** The deterministic reading order (see the header). */
export function shortlist(cands: ReadingCandidate[], max: number, unusableFirst = false): ReadingCandidate[] {
  const tier = (c: ReadingCandidate) => unusableFirst
    ? (!c.in_scope || c.maybe_old ? 4 : c.near ? 2 : c.unresolved ? 1 : 3)
    : !c.in_scope || c.maybe_old ? 4 : c.unresolved ? 2 : c.obs.some(official) ? 1 : 3;
  return [...cands].sort((a, b) => tier(a) - tier(b)
    || b.obs.length - a.obs.length
    || (a.obs.some((o) => o.event_date) ? 1 : 0) - (b.obs.some((o) => o.event_date) ? 1 : 0)
    || pageFor(a).source_url.localeCompare(pageFor(b).source_url)).slice(0, Math.max(0, max));
}

/** The one page read for an event: official first, then independent news; never a syndicated copy. */
export function pageFor(c: ReadingCandidate): Observation {
  return c.obs.find(official) ?? c.obs.find((o) => o.source_type === "news") ?? c.obs.find((o) => o.source_type !== "syndicated") ?? c.obs[0];
}

async function withTimeout<T>(ms: number, fn: (signal: AbortSignal) => Promise<T>, onTimeout: T): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<T>((res) => { timer = setTimeout(() => { ac.abort(); res(onTimeout); }, ms); });
  try { return await Promise.race([fn(ac.signal), t]); } finally { clearTimeout(timer); }
}

/** Read the shortlisted events' sources. Returns facts per candidate key. Never throws. */
export async function readSources(i: {
  candidates: ReadingCandidate[];
  reader: SourceReader;
  meter: RunCostMeter | null;
  maxPages: number;
  now: Date;
  shouldStop?: () => boolean;
}): Promise<{ facts: Map<string, EventFactsV1>; leads: Map<string, string>; report: ReadingReport }> {
  const report = emptyReadingReport();
  const facts = new Map<string, EventFactsV1>();
  const leads = new Map<string, string>();
  const model = i.reader.model, useRules = !model || !!i.reader.rules_first;
  // Without a model nothing is gained by re-reading an event whose company and website are both known.
  const wanted = useRules ? i.candidates.filter((c) => c.near || c.unresolved || !c.obs.some((o) => o.company_domain || o.source_type === "company_site")) : i.candidates;
  const picked = shortlist(wanted, i.maxPages, useRules);
  if (useRules) { report.named_by_rules = 0; report.recovered = 0; }
  report.planned = picked.length;
  report.deferred = Math.max(0, wanted.length - picked.length);
  const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };
  for (const c of picked) {
    const page = pageFor(c);
    const url = normalizeUrl(page.source_url) ?? page.source_url;
    const held = i.reader.cached?.get(url);
    if (held && !c.near) { facts.set(c.key, held); report.cache_hits++; continue; }
    if (i.shouldStop?.() || i.meter?.isStopped) { report.stopped = "emergency_stop"; break; }
    // ── page: run meter (hard page cap + USD estimate), then the platform ledger ──
    const res = i.meter ? i.meter.reserve("firecrawl_scrape", 1) : null;
    if (res && !res.ok) { report.stopped = res.reason; break; }
    // A page is bought only if the model call that reads it (a full page, at its worst case) still fits.
    const fullWorst = !model ? 0 : model.worstCaseUsd(EXTRACTION_SYSTEM.length + MAX_PAGE_CHARS + JSON.stringify(EXTRACTION_SCHEMA).length + PROMPT_OVERHEAD_CHARS,
      EXTRACTION_MAX_OUTPUT_TOKENS);
    if (model && !useRules && res?.ok && !i.meter!.modelWouldFit(fullWorst)) { i.meter!.settle(res.id, 0, false); report.stopped = "model_budget_before_page"; break; }
    const auth = await i.reader.budget.authorize(`read:${url}`);
    if (!auth.ok) { if (res?.ok) i.meter!.settle(res.id, 0, false); report.stopped = `platform: ${auth.reason}`; break; }
    // Fetch the URL as the provider returned it (normalisation can drop a "www." a site needs); cache by the normalised form.
    const fetchUrl = page.fetch_url && /^https?:\/\//i.test(page.fetch_url) ? page.fetch_url : url;
    const got = await withTimeout(i.reader.timeout_ms ?? 30_000, (signal) => i.reader.pages.fetch(fetchUrl, { signal }),
      { status: "timeout" as const, markdown: "", final_url: null, credits: 0, detail: "timeout" });
    const credits = Number(got.credits) || 0;
    // A timed-out scrape may still be billed by the provider: the meter counts its worst case (1 credit);
    // the platform ledger charges the workspace only for what the provider reported.
    if (res?.ok) i.meter!.settle(res.id, got.status === "timeout" ? Math.max(credits, SCRAPE_CREDITS_PER_PAGE) : credits, got.status !== "refused");
    await i.reader.budget.settle(auth.token, credits, got.status === "ok");
    if (got.status !== "ok") { bump(report.page_failures, got.status); continue; }
    report.pages_read++;
    const { text, truncated } = pageText(got.markdown);
    if (text.length < 200) { bump(report.page_failures, "too_little_text"); continue; }
    if (useRules) {
      const host = domainOf(got.final_url ?? url);
      const read = readPageByRules({ markdown: got.markdown.slice(0, MAX_RULES_CHARS), url, host, headline: page.title, description: page.description, category: page.category,
        headline_name: page.company_name || null, resolved: !c.unresolved && !c.near, source_class: official(page) ? "official_announcement" : page.source_type === "news" ? "independent_reporting" : "other",
        read_at: i.now.toISOString() });
      const named = read.facts.facts.some((f) => f.field === "company_name");
      if (named) report.named_by_rules!++;
      if (named || (!c.unresolved && !c.near) || !model) {
        facts.set(c.key, read.facts); leads.set(c.key, read.lead); report.facts_kept += read.facts.facts.length;
        continue;
      }
      if (c.near) continue; // the model is for an event whose company is unclear, not for a rejected hit
    }
    if (!model) continue;
    // ── model: worst case reserved before the call ──
    const user = buildExtractionUser({ url, text, candidate: page.identity?.status === "unresolved" ? null : page.company_name, headline: page.title });
    const worst = model.worstCaseUsd(EXTRACTION_SYSTEM.length + user.length + JSON.stringify(EXTRACTION_SCHEMA).length, EXTRACTION_MAX_OUTPUT_TOKENS);
    const mres = i.meter ? i.meter.reserveModel(worst) : { ok: true as const, id: "" };
    if (!mres.ok) { report.stopped = mres.reason; break; }
    const out = await model.extract({ system: EXTRACTION_SYSTEM, user, schema: EXTRACTION_SCHEMA, maxTokens: EXTRACTION_MAX_OUTPUT_TOKENS });
    const sent = out.ok || out.sent;
    if (i.meter && mres.id) i.meter.settleModel(mres.id, { sent, usd: out.usd, input_tokens: out.input_tokens, output_tokens: out.output_tokens });
    if (sent) report.model_calls++;
    if (!out.ok) { bump(report.model_failures, out.code); continue; }
    const host = domainOf(got.final_url ?? url);
    const parsed = parseEventFacts(out.value, { text, url, host, truncated, read_at: i.now.toISOString(), model: model.model,
      source_class: official(page) ? "official_announcement" : page.source_type === "news" ? "independent_reporting" : "other" });
    report.facts_kept += parsed.facts.length;
    report.facts_rejected += Object.values(parsed.rejected).reduce((a, b) => a + b, 0);
    facts.set(c.key, parsed);
  }
  return { facts, leads, report };
}
