// WHAT CAN BE ASKED, and how. Each source states which facts it can answer, builds its own exact request from what is
// already known (an agent or a model never does), knows its highest price, and turns the answer into plain statements.
//
// This is not a fifth list of providers. The Alexandria entries are read from the reviewed CATALOGUE, the Apify entry wraps
// the product's named-company lookup, and the Firecrawl entries wrap LISA's own client.

import type { FetchLike } from "../discoveryProviders/http.ts";
import { type Agent, byId, type EvidenceClass, type ProductUse, providerOf, USD_PER_CREDIT } from "../discoveryProviders/alexandria/catalogue.ts";
import type { AlexandriaConfig } from "../discoveryProviders/alexandria/config.ts";
import type { PurchaseLedger } from "../discoveryProviders/alexandria/ledger.ts";
import { choose, type Need, planLookups } from "../discoveryProviders/alexandria/plan.ts";
import { maximumCredits } from "../discoveryProviders/alexandria/policy.ts";
import { runLookups } from "../discoveryProviders/alexandria/service.ts";
import { isoCountry } from "../discoveryProviders/vocabulary.ts";
import { documentCredits } from "../firecrawlCostModel.ts";
import { allowedScrapeUrl } from "../firecrawlRequestGuard.ts";
import { normalizeLinkedInCompanyEnriched } from "../hiringActorNormalizers.ts";
import { pipelineApifyInvoker } from "../leadPipeline/apifyInvoker.ts";
import { LOOKUP_RESULTS_PER_NAME, lookupNamedCompanies, lookupWorstCaseUsd } from "../leadPipeline/namedCompanyLookup.ts";
import { detectCountryFromRegionText } from "../locationMatch.ts";
import { planQueries } from "../lisa/collectors.ts";
import { extract } from "../lisa/extract.ts";
import { ownSiteDomain } from "../lisa/identity.ts";
import { firecrawlPageSource, firecrawlSource } from "../lisa/providers.ts";
import type { Observation, SearchHit, WatchSubject } from "../lisa/types.ts";
import { companyNameKey } from "../missionContract/namedCompanies.ts";
import type { CompanyRecord, CompanySubject, Fact, Outcome, ResearchRequest, TopicSource } from "./contract.ts";
import { customerLinks, type CustomerPage, customerQuotes } from "./customers.ts";
import type { EventView } from "./events.ts";
import { LISA_SEARCH, type Question } from "./purchases.ts";
import { type Asked, claim, claimsFromSite, contested, type Identity, type IdentityClaim, judgeSite, linkedinSlug, proven, type SiteVerdict } from "./identity.ts";
import { articleKey, fromArticle, nextArticle } from "./articles.ts";
import { factsFromDocument } from "./siteFacts.ts";
import { hostOf, notAHome, plainlySame } from "./sites.ts";

/** Everything known so far in one run. */
export interface State {
  request: ResearchRequest; now: Date;
  claims: IdentityClaim[]; identity: Identity | null; /** Every record bought for this name, and the one that belongs to the company. */ records: CompanyRecord[]; record: CompanyRecord | null;
  /** Pages already read, by host. */ pages: Record<string, SiteVerdict>;
  /** What the company's own pages say about its customers. */ customers: CustomerPage[];
  /** Search results of this run, for the one that deserves a second look. Never stored. */ hits: SearchHit[]; /** Articles opened in this run. */ articles: string[];
  observations: Observation[]; events: EventView[]; topics: TopicSource[]; interest: unknown[];
}
export interface Found { claims?: IdentityClaim[]; records?: CompanyRecord[]; page?: SiteVerdict & { host: string }; customers?: CustomerPage; hits?: SearchHit[]; article?: string; observations?: Observation[]; topics?: TopicSource[]; interest?: unknown[]; left_out?: Record<string, number> }
export interface Answer { outcome: Outcome; usd: number; found: Found; detail?: string; /** This provider, or the whole run, cannot go on. */ stop?: boolean; purchase?: string | null; reused?: boolean }
export interface Io {
  firecrawl?: { key: string; fetch: FetchLike }; apify?: { token: string; fetch: FetchLike };
  alexandria?: { config: AlexandriaConfig; ledger: PurchaseLedger; fetch: FetchLike; approvedBy: string };
}
export interface Ask { options: Record<string, unknown>; usd: number; /** Only when nothing cheaper is left that could settle who the company is. */ last?: boolean }
export interface Source {
  id: string; /** Who is paid, and whose limits apply. */ provider: "firecrawl" | "apify" | "alexandria"; /** Whose data and terms these are. */ owner: string;
  answers: readonly Fact[]; agents: readonly Agent[]; evidence: EvidenceClass | "web_page";
  licence: ProductUse; keep_days: number; timeout_ms: number;
  /** Checked with real answers on our own account. Anything else stays off, whatever the switches say. */ validated: boolean;
  /** Alexandria has its own ledger (one purchase per question, recovery). The others use the workspace's credits. */ own_ledger: boolean;
  /** The exact request, or null when what is known does not allow one. */ ask(s: State): Ask | null;
  /** The same request from another source, or from LISA's own run, is the same question. Without it: this source and its options. */ question?(a: Ask): Question;
  send(a: Ask, s: State, io: Io, signal: AbortSignal): Promise<Answer>;
}

/** The dearest published rate, so an estimate is never too low. */
export const CREDIT_USD = USD_PER_CREDIT.free_topup;
const usd = (credits: number) => +(credits * CREDIT_USD).toFixed(5), ALL: Agent[] = ["atlas", "lisa", "orion", "lyra"];
const company = (s: State): CompanySubject | null => s.request.subject.kind === "company" ? s.request.subject : null;
/** A site we may ask about: known, and not merely one provider's word. */
const settledSite = (s: State): string | null => s.identity && (s.identity.site.status === "verified" || s.identity.site.status === "supported") ? s.identity.site.value : null;
/** `host`: each address is compared with the record that names it, also while it is open which of them is the right one. */
export const askedAbout = (s: State, host?: string | null): Asked => { const c = company(s)!, own = host ? s.records.filter((r) => r.site && plainlySame(r.site, host)) : [], rec = own.length === 1 ? own[0] : s.record; return { name: c.name, other_names: c.other_names ?? [], stated: { place: c.place, country: c.country ? isoCountry(c.country) : null, linkedin: c.linkedin }, record: { country: rec?.country ?? null, linkedin: rec?.linkedin ?? s.identity?.linkedin.value ?? null } }; };
const day = (d: Date) => d.toISOString().slice(0, 10);

// ── what one HTTP exchange cost ──────────────────────────────────────────────────────────────

interface Seen { sent: boolean; status: number | null; body: string }
function watched(fetch: FetchLike): { fetch: FetchLike; seen: Seen } {
  const seen: Seen = { sent: false, status: null, body: "" };
  return { seen, fetch: async (url, init) => { seen.sent = true; seen.status = null; const r = await fetch(url, init); seen.body = await r.text(); seen.status = r.status; return new Response([204, 304].includes(r.status) ? null : seen.body, { status: r.status, headers: r.headers }); } };
}
/** Firecrawl charges for documents. An answer that never came, or a broken one, may have been charged: that is not "free". */
function firecrawlCharge(seen: Seen): Pick<Answer, "outcome" | "detail" | "stop"> | null {
  const s = seen.status;
  if (!seen.sent) return { outcome: "refused", detail: "not_sent" };
  if (s === null) return { outcome: "charge_unclear", detail: "no_answer" };
  if (s === 401 || s === 402 || s === 403) return { outcome: "failed", detail: `http_${s}`, stop: true };
  if (s === 408 || s >= 500) return /"success"\s*:\s*false/.test(seen.body) ? { outcome: "failed", detail: `http_${s}` } : { outcome: "charge_unclear", detail: `http_${s}` };
  return s >= 400 ? { outcome: "failed", detail: `http_${s}` } : null;
}
const failed = (c: Pick<Answer, "outcome" | "detail" | "stop">, most: number): Answer => ({ ...c, usd: c.outcome === "charge_unclear" ? most : 0, found: {} });

// ── Firecrawl ────────────────────────────────────────────────────────────────────────────────

async function search(io: Io, a: Ask, s: State, signal: AbortSignal, sources: ("news" | "web")[]): Promise<{ hits: SearchHit[]; answer: Answer }> {
  const w = watched(io.firecrawl!.fetch), r = await firecrawlSource(io.firecrawl!.key, w.fetch as typeof fetch, { sources, now: () => s.now }).search(String(a.options.query), { limit: Number(a.options.limit), signal, window_days: a.options.window_days as number | undefined });
  const no = firecrawlCharge(w.seen);
  if (no) return { hits: [], answer: failed(no, a.usd) };
  // A 200 that cannot be read was probably charged.
  if (r.error) return { hits: [], answer: failed({ outcome: "charge_unclear", detail: r.error }, a.usd) };
  return { hits: r.hits, answer: { outcome: r.hits.length ? "answered" : "nothing", usd: usd(r.credits), found: {} } };
}
const QUOTED = (s: string) => `"${s.replace(/["\n]/g, " ").trim()}"`;
const plainWords = (s: string) => s.replace(/[^\p{L}\p{N}$%.,' -]+/gu, " ").split(/\s+/).filter(Boolean).slice(0, 9).join(" ");
/** For READING an answer: what only names an address that is not proven to be theirs is not about them. */
const readerOf = (s: State): WatchSubject => ({ ...subjectOf(s), domain: proven(s.identity?.site) ? s.identity!.site.value : null });
/** For ASKING: an address that is well supported makes a better question. */
const subjectOf = (s: State): WatchSubject => { const c = company(s)!; return { kind: "tracked_company", domain: settledSite(s), name: c.name, origin: "watchlist", categories: [s.request.category], cadence_minutes: 0, limits: { max_searches: 1 } }; };
function observed(hits: readonly SearchHit[], s: State, query: string): Found {
  const observations: Observation[] = [], left_out: Record<string, number> = {};
  for (const h of hits) { const x = extract(h, readerOf(s), s.request.category); observations.push(...x.observations); for (const d of x.dropped) left_out[d.reason] = (left_out[d.reason] ?? 0) + 1; }
  // The search looked for the NAME. When it brings up a page on an address that carries that name, either titled with it or
  // telling the news itself, the search names this address too. One voice, however many of its pages it found. An address
  // that was part of the question is no answer to it.
  const c = company(s)!, titled = hits.filter((h) => ` ${companyNameKey(h.title ?? "")} `.includes(` ${companyNameKey(c.name)} `)).map((h) => ownSiteDomain(c.name, hostOf(h.url))), told = observations.filter((o) => o.source_type === "company_site").map((o) => o.source_domain);
  const claims = [...new Set([...titled, ...told])].map((d) => d && !namedIn(query, d) ? claim({ field: "official_site", value: d, basis: "provider", why: "its_own_page_in_the_search_results", provider: "firecrawl", source_url: `https://${d}/`, seen_on: day(s.now) }) : null).filter((x): x is IdentityClaim => !!x);
  return { observations, left_out, hits: [...hits], claims };
}

/** Was this address in the question already? Then finding it says nothing new. */
export const namedIn = (query: string, host: string): boolean => query.toLowerCase().split(/[\s"()]+/).some((w) => { const q = w.includes(".") ? hostOf(w.replace(/^site:/, "")) : null; return q !== null && (plainlySame(q, host) ?? plainlySame(host, q)) !== null; });

/** News and web results for these words: LISA's own request, so what she bought is not bought here, and the reverse. */
const newsSearch = (a: Ask): Question => ({ source: LISA_SEARCH, text: String(a.options.query), size: Number(a.options.limit) });
const webSearch = (a: Ask): Question => ({ source: "web-search", text: `${a.options.query}${a.options.window_days ? `\nlast ${a.options.window_days} days` : ""}`, size: Number(a.options.limit) });
const onePage = (a: Ask): Question => ({ source: "page-read", text: String(a.options.url), size: 1 });

/** The next address whose page was not read yet: the chosen one first, then the open ones. Never more than three. */
export function nextPage(s: State): string | null {
  if (!s.identity || Object.keys(s.pages).length >= 3) return null;
  const site = s.identity.site;
  // Once it is proven which site is theirs, another address that somebody named is no business of theirs any more.
  return [site.value, ...(site.status === "verified" ? [] : site.open)].find((h): h is string => !!h && !s.pages[h] && !notAHome(h) && !!allowedScrapeUrl(`https://${h}/`)) ?? null;
}

/** Endings of two parts ("acme.co.uk"). "www." belongs in front of a company's own address, not in front of a department's ("shop.acme.com"). */
const TWO_PART = /\.(?:com|co|org|net|gov|ac|edu|ltd|plc|me|or|ne|go)\.[a-z]{2}$/;
/** The same address in its other writing, or null. Every identity rule reads both as one host, so this can never lead to another company. */
export const withWww = (host: string): string | null => host.split(".").length === (TWO_PART.test(host) ? 3 : 2) ? `https://www.${host}/` : null;

type Doc = NonNullable<Parameters<typeof factsFromDocument>[1]>;
/** One page, whole: the owner's name, address and LinkedIn link are usually in the footer. No model formats, so one credit. */
async function scrape(io: Io, url: string, signal: AbortSignal): Promise<{ doc: Doc; usd: number } | { no: Pick<Answer, "outcome" | "detail" | "stop"> }> {
  const w = watched(io.firecrawl!.fetch);
  try { await w.fetch("https://api.firecrawl.dev/v2/scrape", { method: "POST", signal, headers: { Authorization: `Bearer ${io.firecrawl!.key}`, "Content-Type": "application/json" }, body: JSON.stringify({ url, formats: ["markdown", "links"], onlyMainContent: false, parsers: [], blockAds: true, timeout: 20_000 }) }); } catch { /* read from `seen` */ }
  const no = firecrawlCharge(w.seen); if (no) return { no };
  let doc: Doc | null = null; try { doc = JSON.parse(w.seen.body)?.data ?? null; } catch { return { no: { outcome: "charge_unclear", detail: "unreadable_answer" } }; }
  return doc ? { doc, usd: usd(documentCredits(doc.metadata, 1).credits) } : { no: { outcome: "failed", detail: "no_document" } };
}
/** What this page says about customers, for later use only if the site turns out to be theirs. */
const customersOn = (url: string, host: string, doc: Doc, s: State): CustomerPage => ({ url, host, quotes: customerQuotes(typeof doc.markdown === "string" ? doc.markdown : ""), more: customerLinks(Array.isArray(doc.links) ? doc.links : [], host), seen_on: day(s.now) });

const firecrawlPage: Source = {
  id: "firecrawl/company_page", provider: "firecrawl", owner: "the company", answers: ["site_proof", "customer_type"], agents: ALL, evidence: "web_page", licence: "public_source", keep_days: 30, timeout_ms: 45_000, validated: true, own_ledger: false,
  // Two credits are held: a second one only for the same address in its other writing, when the first did not answer.
  ask(s) { const h = company(s) ? nextPage(s) : null; return h ? { options: { url: `https://${h}/` }, usd: usd(withWww(h) ? 2 : 1) } : null; },
  question: (a) => ({ source: "site-read", text: hostOf(String(a.options.url)) ?? String(a.options.url), size: 1 }),
  async send(a, s, io, signal) {
    const url = allowedScrapeUrl(String(a.options.url)), host = url && hostOf(url.href);
    // Only the front page of a public host: no port, no user name, no path, nothing that lives inside a network.
    if (!url || !host || notAHome(host) || url.protocol !== "https:" || url.username || url.password || url.port || url.pathname !== "/" || url.search) return failed({ outcome: "refused", detail: "address_not_allowed" }, 0);
    const second = withWww(host), closed: Found = { page: { host, verdict: "unknown", why: "not_readable", landed: null } };
    let from = url.href, paid = 0, r = await scrape(io, from, signal);
    const gone = (x: typeof r) => "no" in x ? x.no.outcome === "failed" && !x.no.stop : factsFromDocument(from, x.doc).status >= 400;
    // Some sites refuse every connection without "www." and answer with it. Only then, never after a charge that is not clear.
    if (gone(r) && second && allowedScrapeUrl(second)) {
      if (!("no" in r)) paid += r.usd;
      const again = await scrape(io, second, signal);
      // A page that says "not found" under both writings is still the better answer than none.
      if (!("no" in again) || "no" in r || again.no.outcome !== "failed" || again.no.stop) { r = again; from = second; }
    }
    if ("no" in r) return r.no.outcome === "charge_unclear" ? failed(r.no, a.usd) : { ...r.no, usd: paid, found: r.no.outcome === "failed" && !r.no.stop ? closed : {} };
    const facts = factsFromDocument(from, r.doc), about = askedAbout(s, host), verdict = judgeSite(facts, about), theirs = ["this_company", "agrees", "unproven"].includes(verdict.verdict);
    return { outcome: "answered", usd: +(paid + r.usd).toFixed(5), found: { page: { ...verdict, host }, claims: claimsFromSite(facts, about, day(s.now), "firecrawl"), ...(theirs ? { customers: customersOn(from, verdict.landed ?? host, r.doc, s) } : {}) } };
  },
};

/** Two more pages of the same site at most, found by their links: "who we serve", "industries", "about". */
const MORE_PAGES = 2;
const firecrawlCustomers: Source = {
  id: "firecrawl/customer_page", provider: "firecrawl", owner: "the company", answers: ["customer_type"], agents: ["atlas", "orion", "lisa"], evidence: "company_statement", licence: "public_source", keep_days: 30, timeout_ms: 25_000, validated: true, own_ledger: false,
  ask(s) {
    const site = settledSite(s); if (!company(s) || !site) return null;
    const mine = s.customers.filter((p) => plainlySame(p.host, site)), read = new Set(mine.map((p) => p.url)), next = mine.flatMap((p) => p.more).find((u) => !read.has(u));
    return next && mine.length <= MORE_PAGES ? { options: { url: next }, usd: usd(1) } : null;
  },
  question: onePage,
  async send(a, s, io, signal) {
    const url = allowedScrapeUrl(String(a.options.url)), site = settledSite(s), host = url && hostOf(url.href);
    if (!url || !host || !site || !plainlySame(host, site) || url.protocol !== "https:" || url.username || url.password || url.port) return failed({ outcome: "refused", detail: "address_not_allowed" }, 0);
    const r = await scrape(io, url.href, signal), page: CustomerPage = { url: url.href, host, quotes: [], more: [], seen_on: day(s.now) };
    if ("no" in r) return { ...failed(r.no, a.usd), ...(r.no.outcome === "failed" && !r.no.stop ? { found: { customers: page } } : {}) };
    // It ended on another site, or there is no such page: read, and nothing is taken from it.
    const facts = factsFromDocument(url.href, r.doc), landed = hostOf(facts.landed ?? url.href), own = facts.status < 400 && !!landed && !!plainlySame(landed, site), found = own ? { ...customersOn(url.href, host, r.doc, s), more: [] } : page;
    return { outcome: found.quotes.length ? "answered" : "nothing", usd: r.usd, found: { customers: found } };
  },
};

const firecrawlSite: Source = {
  id: "firecrawl/find_website", provider: "firecrawl", owner: "the web", answers: ["website", "site_proof"], agents: ALL, evidence: "identity_hint", licence: "public_source", keep_days: 30, timeout_ms: 30_000, validated: true, own_ledger: false, question: webSearch,
  ask(s) {
    const c = company(s), site = s.identity?.site; if (!c || site?.status === "verified" || (site?.status === "supported" && !contested(site))) return null;
    return { options: { query: [QUOTED(c.name), c.place, "official website"].filter(Boolean).join(" "), limit: 5 }, usd: usd(2), ...(site?.status === "ambiguous" || site?.status === "supported" ? { last: true } : {}) };
  },
  async send(a, s, io, signal) {
    const { hits, answer } = await search(io, a, s, signal, ["web"]), c = company(s)!, words = companyNameKey(c.name).split(" ").filter((x) => x.length >= 4), name = ` ${companyNameKey(c.name)} `;
    // The address must carry a word of the name and the title the name itself. A directory or an article passes neither.
    const hosts = [...new Set(hits.filter((h) => ` ${companyNameKey(h.title ?? "")} `.includes(name)).map((h) => hostOf(h.url)).filter((h): h is string => !!h && !notAHome(h) && words.some((x) => h.replace(/-/g, "").includes(x))))].slice(0, 3);
    return { ...answer, outcome: answer.outcome === "answered" && !hosts.length ? "nothing" : answer.outcome, found: { claims: hosts.map((h) => claim({ field: "official_site", value: h, basis: "provider", why: "found_by_web_search", provider: "firecrawl", source_url: `https://${h}/`, seen_on: day(s.now) })).filter((x): x is IdentityClaim => !!x) } };
  },
};

const firecrawlNews: Source = {
  id: "firecrawl/company_news", provider: "firecrawl", owner: "the publishers", answers: ["developments"], agents: ALL, evidence: "web_page", licence: "public_source", keep_days: 7, timeout_ms: 30_000, validated: true, own_ledger: false, question: newsSearch,
  ask(s) { if (!company(s)) return null; const q = planQueries(subjectOf(s), { industries: [], geographies: [], year: s.now.getUTCFullYear(), jobTitles: s.request.watch_titles, window_days: s.request.window_days })[0]; return q ? { options: { query: q.query, limit: 5, window_days: q.window_days }, usd: usd(4) } : null; },
  async send(a, s, io, signal) { const { hits, answer } = await search(io, a, s, signal, ["news", "web"]), found = observed(hits, s, String(a.options.query)); return { ...answer, outcome: answer.outcome === "answered" && !found.observations!.length ? "nothing" : answer.outcome, found }; },
};

/** LISA's page reader, for an article that left a question open. The same request as hers, so an answer she has paid for is found again. */
const firecrawlArticle: Source = {
  id: "firecrawl/read_article", provider: "firecrawl", owner: "the publishers", answers: ["event_details"], agents: ALL, evidence: "web_page", licence: "public_source", keep_days: 7, timeout_ms: 30_000, validated: true, own_ledger: false, question: onePage,
  ask(s) { const a = company(s) ? nextArticle(s, readerOf(s)) : null; return a ? { options: { url: a.url }, usd: usd(1) } : null; },
  async send(a, s, io, signal) {
    const next = nextArticle(s, readerOf(s)), url = String(a.options.url), article = articleKey(url); if (next?.url !== url) return failed({ outcome: "refused", detail: "address_not_allowed" }, 0);
    const w = watched(io.firecrawl!.fetch), p = await firecrawlPageSource(io.firecrawl!.key, w.fetch as typeof fetch).fetch(url, { signal }), no = firecrawlCharge(w.seen);
    if (no) return { ...failed(no, a.usd), found: { article } };
    if (p.status !== "ok") return { outcome: "nothing", usd: usd(p.credits), detail: p.status, found: { article } };
    const more = fromArticle(next, { markdown: p.markdown, final_url: p.final_url }, s, readerOf(s));
    return { outcome: more.observations.length || more.claims.length ? "answered" : "nothing", usd: usd(p.credits), found: { ...more, article } };
  },
};

/** Is there an article left that is worth opening? */
export const moreToRead = (s: State): boolean => !!company(s) && nextArticle(s, readerOf(s)) !== null;
/** The event worth a second source: recent, and told by nobody independent and not by the company itself. */
export const uncorroborated = (s: State): EventView | null => s.events.find((e) => (e.state === "current" || e.state === "planned" || e.state === "undated") && e.support === "single_source" && e.category === s.request.category) ?? null;
const firecrawlSecond: Source = {
  id: "firecrawl/second_source", provider: "firecrawl", owner: "the publishers", answers: ["corroboration"], agents: ALL, evidence: "web_page", licence: "public_source", keep_days: 7, timeout_ms: 30_000, validated: true, own_ledger: false, question: newsSearch,
  ask(s) { const e = company(s) ? uncorroborated(s) : null; return e ? { options: { query: `${QUOTED(company(s)!.name)} ${plainWords(e.title)}`.slice(0, 300), limit: 5, window_days: s.request.window_days }, usd: usd(4) } : null; },
  async send(a, s, io, signal) { const { hits, answer } = await search(io, a, s, signal, ["news", "web"]), found = observed(hits, s, String(a.options.query)); return { ...answer, outcome: answer.outcome === "answered" && !found.observations!.length ? "nothing" : answer.outcome, found }; },
};

const firecrawlTopic: Source = {
  id: "firecrawl/topic_sources", provider: "firecrawl", owner: "the publishers", answers: ["topic_sources"], agents: ["lyra", "orion", "lisa"], evidence: "web_page", licence: "public_source", keep_days: 7, timeout_ms: 30_000, validated: true, own_ledger: false, question: webSearch,
  ask(s) { const t = s.request.subject; return t.kind === "topic" ? { options: { query: t.terms.join(" "), limit: 10, window_days: s.request.window_days }, usd: usd(2) } : null; },
  async send(a, s, io, signal) {
    const { hits, answer } = await search(io, a, s, signal, ["web"]);
    const topics = hits.flatMap((h): TopicSource[] => { const d = hostOf(h.url); return d && h.url!.startsWith("https://") && !notAHome(d) && h.title && h.description ? [{ title: h.title.slice(0, 200), url: h.url!, domain: d, excerpt: h.description.slice(0, 500), published_on: h.published_precision === "exact" ? h.published_at ?? null : null, ...(h.published_at && h.published_precision !== "exact" ? { published_about: h.published_at } : {}) }] : []; });
    return { ...answer, outcome: answer.outcome === "answered" && !topics.length ? "nothing" : answer.outcome, found: { topics } };
  },
};

// ── Apify: the product's own company record ───────────────────────────────────────────────────

const apifyRecord: Source = {
  id: "apify/company_record", provider: "apify", owner: "linkedin.com, through Apify", answers: ["website", "country", "size", "industry"], agents: ["atlas", "lisa", "orion"], evidence: "provider_claim",
  // The product uses it today. Whether the terms allow customers to see it here is for the owner to confirm (config.ts).
  licence: "unconfirmed", keep_days: 30, timeout_ms: 130_000, validated: true, own_ledger: false,
  ask(s) {
    const c = company(s); if (!c) return null;
    const page = linkedinSlug(c.linkedin) ?? (s.identity?.linkedin.status === "verified" ? s.identity.linkedin.value : null);
    // Only a PROVEN website may turn records away. An unproven one is a question, and a record that answers it differently is
    // evidence that was paid for, not a miss.
    const site = s.identity?.site.status === "verified" ? s.identity.site.value : null;
    return { options: page ? { linkedin: page } : { name: c.name, ...(site ? { site } : {}) }, usd: lookupWorstCaseUsd(page ? 1 : LOOKUP_RESULTS_PER_NAME) };
  },
  async send(a, s, io, signal) {
    const c = company(s)!, w = watched((url, init) => io.apify!.fetch(url, { ...init, signal })), rows: Record<string, unknown>[] = [], run = pipelineApifyInvoker({ token: io.apify!.token, fetch: w.fetch });
    const page = a.options.linkedin ? `https://www.linkedin.com/company/${a.options.linkedin}` : undefined, seen_on = day(s.now), from = (u: string | null) => ({ provider: "apify", source_url: u, seen_on });
    const r = await lookupNamedCompanies([{ name: c.name, ...(page ? { linkedinUrl: page } : a.options.site ? { domain: String(a.options.site) } : {}) }], async (...x) => { const y = await run(...x); rows.push(...y.items as Record<string, unknown>[]); return y; }, { maxUsd: a.usd, now: s.now, idPrefix: s.request.request_id });
    // Apify also answers an error for a run that started and failed. Only a refused start is known to be free.
    if (r.stopped) return failed(!w.seen.sent ? { outcome: "refused", detail: "not_sent" } : [401, 402, 403, 404].includes(w.seen.status ?? 0) ? { outcome: "failed", detail: `http_${w.seen.status}`, stop: true } : { outcome: "charge_unclear", detail: w.seen.status === null ? "no_answer" : `http_${w.seen.status}` }, a.usd);
    const how = r.resolutions[0], all = rows.map(normalizeLinkedInCompanyEnriched), bySlug = (u: string) => all.find((x) => linkedinSlug(x.linkedin_company_url) === linkedinSlug(u)), town = companyNameKey(c.place?.split(",")[0] ?? "");
    const inTown = (u: string) => { const x = bySlug(u); return !!town && !!x && companyNameKey(JSON.stringify([x.geography, x.location_entries])).includes(town); };
    const many = how?.state === "ambiguous" ? how.candidates.map((x) => x.linkedinUrl) : [], local = many.filter(inTown), chosen = how?.state === "resolved" ? how.linkedinUrl : local.length === 1 ? local[0] : null;
    const why = chosen && inTown(chosen) ? "one_record_with_this_name_and_place" : "one_record_with_this_name", claims: (IdentityClaim | null)[] = [], add = (u: string, reason: string) => { const x = bySlug(u); claims.push(claim({ field: "linkedin", value: u, basis: "named_record", why: reason, ...from(u) })); if (x?.canonical_domain) claims.push(claim({ field: "official_site", value: x.canonical_domain, basis: "named_record", why: reason, ...from(u) })); };
    // The proven website belongs to somebody with the same name: kept, and its address shown, but nothing else is taken from it.
    const elsewhere = how?.state === "other_website" ? how.candidates.slice(0, 5) : [];
    for (const x of elsewhere) if (x.domain) claims.push(claim({ field: "official_site", value: x.domain, basis: "named_record", why: "a_record_with_this_name_has_another_website", ...from(x.linkedinUrl) }));
    if (chosen) add(chosen, why); else for (const u of many.slice(0, 5)) add(u, "several_records_with_this_name");
    const record = (u: string): CompanyRecord | null => { const x = bySlug(u); return x ? { name: x.company_name ?? c.name, linkedin: linkedinSlug(u), site: hostOf(x.canonical_domain), country: hq(x), size: size(x.company_size_band), industry: x.provider_industry, source: "apify/company_record", seen_on } : null; };
    // Two companies with this name: both records are kept, so once the right one is known nothing has to be bought again.
    const records = (chosen ? [chosen] : elsewhere.length ? elsewhere.map((x) => x.linkedinUrl) : many.slice(0, 5)).map(record).filter((x): x is CompanyRecord => !!x);
    if (chosen && records[0]?.country) claims.push(claim({ field: "country", value: records[0].country, basis: "named_record", why, ...from(chosen) }));
    return { outcome: claims.length ? "answered" : "nothing", usd: r.spentUsd, detail: how?.state, found: { claims: claims.filter((k): k is IdentityClaim => !!k), records } };
  },
};
function size(b: unknown): CompanyRecord["size"] { const x = b as { min?: unknown; max?: unknown } | null; return x && typeof x.min === "number" ? { min: x.min, max: typeof x.max === "number" ? x.max : null } : null; }
/** The head office only. A branch abroad says nothing about where the company is based. */
function hq(x: ReturnType<typeof normalizeLinkedInCompanyEnriched>): string | null {
  const all = x.location_entries ?? [], e = all.find((l) => l.is_headquarters) ?? (all.length === 1 ? all[0] : null);
  return e ? (e.country ? isoCountry(e.country) : null) ?? detectCountryFromRegionText(e.text) : null;
}

// ── Alexandria: the reviewed tools, each for one fact ────────────────────────────────────────

const viaAlexandria = (id: string, answers: readonly Fact[], need: (s: State) => Need | null, validated: boolean): Source => {
  const k = byId(id)!;
  return {
    id: `alexandria/${id}`, provider: "alexandria", owner: providerOf(id), answers, agents: k.agents, evidence: k.evidence, licence: k.productUse, keep_days: k.reuseDays, timeout_ms: 65_000, validated, own_ledger: true,
    ask(s) { const n = need(s), c = n && choose(n), most = c && c.capability === id ? maximumCredits(k, c.options) : null; return n && c && most !== null ? { options: { need: n }, usd: usd(most) } : null; },
    async send(a, s, io) {
      const x = io.alexandria!, c = company(s), site = settledSite(s), plan = await planLookups(s.request.agent, [a.options.need as Need]), scope = { workspaceId: s.request.workspace_id, missionId: `research-${s.request.request_id}` };
      if (!plan.steps.length) return failed({ outcome: "refused", detail: plan.skipped[0]?.reason ?? "invalid_input" }, 0);
      const approval = { ...scope, planHash: plan.planHash, capabilities: plan.capabilities, maxCredits: Math.floor(s.request.limits.usd / CREDIT_USD + 1e-9), contactAuthorization: false, approvedBy: x.approvedBy, approvedAt: s.now.toISOString() };
      const [r] = await runLookups(plan, approval, scope, { ...(c && site ? { about: { name: c.name, domain: site } } : {}), category: s.request.category, watchTitles: s.request.watch_titles, windowDays: s.request.window_days }, { config: x.config, ledger: x.ledger, fetch: x.fetch, now: () => s.now });
      const base = { usd: usd(r.credits), detail: r.status as string, purchase: r.provenance?.requestId ?? null, reused: r.reused };
      if (r.status === "charge_unknown" || r.status === "not_recorded") return { ...base, outcome: "charge_unclear", usd: usd(r.heldCredits || plan.maxCredits), found: {} };
      if (r.status === "nothing_found") return { ...base, outcome: "nothing", found: {} };
      if (r.status !== "found") return { ...base, outcome: r.status === "provider_failed" ? "failed" : "refused", stop: ["key_rejected", "out_of_credits", "not_configured", "ledger_unavailable", "disabled", "workspace_not_allowed"].includes(r.status), found: {} };
      const e = r.evidence!, seen_on = day(s.now), w = e.website, sites = w?.website ? [w.website] : w?.why === "several_companies" ? w.candidates.slice(0, 3).map((y) => y.website) : [];
      const found: Found = { left_out: e.left_out, observations: e.observations, claims: sites.map((v) => claim({ field: "official_site", value: v, basis: "provider", why: w!.website ? "one_company_with_this_name" : "several_companies_with_this_name", provider: providerOf(id), seen_on })).filter((y): y is IdentityClaim => !!y), interest: e.search ? [e.search] : [] };
      return { ...base, outcome: found.observations!.length || found.claims!.length || found.interest!.length ? "answered" : "nothing", found };
    },
  };
};
const since = (s: State) => day(new Date(s.now.getTime() - s.request.window_days * 86_400_000)), at = (s: State, f: (domain: string) => Need): Need | null => { const d = settledSite(s); return company(s) && d ? f(d) : null; };
const topic = (s: State) => s.request.subject.kind === "topic" ? s.request.subject : null;

/** In no particular order: planner.ts chooses. `validated` follows the smoke tests and the first ten companies (2026-12-31). */
export const SOURCES: readonly Source[] = [
  firecrawlPage, firecrawlCustomers, firecrawlSite, firecrawlNews, firecrawlArticle, firecrawlSecond, firecrawlTopic, apifyRecord,
  // Free. So it is also asked when one record alone names the address: it may know another company of that name.
  viaAlexandria("companyenrich/companies/autocomplete", ["website", "site_proof"], (s) => company(s) && s.identity?.site.status !== "verified" ? { need: "company_website", name: company(s)!.name } : null, true),
  viaAlexandria("predictleads/companies/news-events", ["developments"], (s) => at(s, (domain) => ({ need: "company_events", domain, since: since(s) })), true),
  viaAlexandria("predictleads/companies/job-openings", ["openings"], (s) => at(s, (domain) => ({ need: "company_openings", domain })), true),
  viaAlexandria("sec-gov/filings/form_d_search", ["filing"], (s) => company(s) && s.request.category === "funding" ? { need: "funding_filing", name: company(s)!.name } : null, true),
  viaAlexandria("firecrawl-trends/trends/interest_over_time", ["search_interest"], (s) => topic(s) ? { need: "search_interest", terms: topic(s)!.terms, ...(topic(s)!.geo ? { geo: topic(s)!.geo! } : {}) } : null, true),
];
export const sourceById = (id: string): Source | null => SOURCES.find((x) => x.id === id) ?? null;
