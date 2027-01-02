// WHAT TO ASK NEXT, or why to stop. Code decides, from what is missing. No model, no recursion: each turn either asks one
// source that was not asked before or ends, so a run can never be longer than its list of sources.

import { type Fact, FACTS, FIT_FACTS, type Fit, type Stop } from "./contract.ts";
import { customerType, type CustomerType } from "./customers.ts";
import type { Gateway } from "./gateway.ts";
import { contested } from "./identity.ts";
import { plainlySame } from "./sites.ts";
import { type Ask, moreToRead, type Source, type State, uncorroborated } from "./sources.ts";

/** At most this many PAID sources for one fact. A third opinion has never been worth its price in our tests. */
export const TRIES = 2;
/** Above this price a source is only asked about a company that is known to fit. */
export const CHEAP_USD = 0.01;

/** Questions that go on with the next address or the next article. All others are asked once per source. */
const GOES_ON: ReadonlySet<Fact> = new Set(["site_proof", "customer_type", "event_details"]);
/** Is it settled which company this is, well enough to say that something happened THERE? */
export const sure = (s: State): boolean => s.request.subject.kind !== "company" || s.identity?.site.status === "verified" || s.identity?.site.status === "supported";

/** What the company's own site says about whom it sells to, as far as it is settled which site that is. */
export const customersOf = (s: State): CustomerType | null => customerType(s.customers, s.identity?.site, (a, b) => plainlySame(a, b) !== null || !!s.identity?.alternates.some((x) => plainlySame(a, x) !== null));

/** Is this fact answered well enough to stop looking? */
export function known(f: Fact, s: State): boolean {
  const i = s.identity, r = s.record;
  switch (f) {
    case "website": return !!i && (i.site.status === "verified" || i.site.status === "supported");
    // Read, and nothing on it speaks against the record. A page that could not be read, or only carries the name, is no answer.
    // While somebody else names another address, the question stays open.
    case "site_proof": return !!i && (i.site.status === "verified" || !contested(i.site) && (s.pages[i.site.value ?? ""]?.verdict === "agrees" || (i.site.status === "supported" && i.site.why === "site_and_record_link_to_each_other")));
    case "country": return !!r?.country || i?.country.status === "verified";
    case "size": return !!r?.size;
    case "industry": return !!r?.industry;
    // Words of their own, on a site that is settled as theirs. What the words mean is not decided here.
    case "customer_type": return !!customersOf(s)?.quotes.length;
    // One solid, recent event is enough. Old or cancelled ones are not an answer.
    case "developments": return sure(s) && s.events.some((e) => e.category === s.request.category && (e.state === "current" || e.state === "planned"));
    // Nothing found leaves nothing to clear up.
    case "event_details": return !moreToRead(s);
    case "corroboration": return s.events.length > 0 && !uncorroborated(s);
    case "openings": return s.events.some((e) => e.category === "hiring" && e.state === "current" && e.sources.some((x) => x.kind === "job_board" || x.kind === "provider_structured"));
    case "filing": return s.events.some((e) => e.sources.some((x) => x.domain === "sec.gov"));
    case "topic_sources": return new Set(s.topics.map((t) => t.domain)).size >= 3;
    case "search_interest": return s.interest.length > 0;
  }
}

export interface Tried { source: string; facts: Fact[]; ask: string; /** It cost nothing, so it does not count as one of the tries. */ free?: boolean }
export type Next = { source: Source; ask: Ask; for: Fact[] } | { stop: Stop; why: Partial<Record<Fact, string>> };
const RANK: Partial<Record<Source["evidence"], number>> = { web_page: 3, public_register: 3, job_board: 3, company_statement: 3, provider_claim: 2, search_interest: 2, identity_hint: 1 };

/**
 * `couldFit`: at least one company that may be meant could still be a customer. If none could, it is not worth paying to find
 * out which of them it is.
 */
export function next(s: State, fit: Fit, tried: readonly Tried[], sources: readonly Source[], g: Gateway, left: number, couldFit = true): Next {
  const r = s.request, open = FACTS.filter((f) => r.need.includes(f) && !known(f, s)), why: Partial<Record<Fact, string>> = {};
  if (!open.length) return { stop: "answered", why };
  // A company that is known not to fit is not worth another cent, unless a person asked about it by name.
  // For the market view one cheap look at the public news is still allowed: what happens there can matter to others.
  const outside = r.only_if_fit && fit === "does_not_fit", market = r.scope === "market", site = s.identity?.site, unclear = r.subject.kind === "company" && site?.status === "ambiguous";
  const notAFit = (): Next => ({ stop: "not_a_fit", why: Object.fromEntries(open.map((f) => [f, f === "developments" && why[f] ? why[f] : "the_company_does_not_fit"])) });
  if (outside && !market) return notAFit();
  /** Public news, found by name, at a low price. The only thing bought without knowing who the company is or that it fits. */
  const look = (x: Source, a: Ask, facts: Fact[]) => market && x.evidence === "web_page" && a.usd <= CHEAP_USD && facts.includes("developments");
  /** And one article, when that news gives no day: without a day it cannot be used by anybody. */
  const dates = (a: Ask, facts: Fact[]) => market && facts.includes("event_details") && a.usd <= CHEAP_USD && !s.articles.length && s.events.length > 0 && s.events.every((e) => e.state === "undated");
  const options: { source: Source; ask: Ask; for: Fact[] }[] = [],
    // One source is asked once about one fact, however the question is worded. Only page reads go on, to the next address.
    past = (x: Source, a: Ask, facts: Fact[]) => tried.some((t) => t.source === x.id && (t.ask === JSON.stringify(a.options) || facts.every((f) => !GOES_ON.has(f) && t.facts.includes(f))));
  // Before anybody named an address there is nothing to prove about one.
  const stated = !!site?.value || !!site?.open.length; if (!stated && open.includes("site_proof")) why.site_proof = "no_address_is_known";
  for (const source of sources) {
    const facts = open.filter((f) => source.answers.includes(f) && (f !== "site_proof" || stated)); if (!facts.length) continue;
    const later = facts.every((f) => !FIT_FACTS.has(f)), note = (x: string) => { for (const f of facts) why[f] ??= x; };
    const ask = source.ask(s); if (!ask) { note("not_enough_is_known_to_ask"); continue; }
    if (outside && !look(source, ask, facts) && !dates(ask, facts)) continue;
    // News bought under an unclear name can be about somebody else. So: one cheap look, kept as "not certain which company",
    // and the article that may say which one it is. Nothing dearer.
    if (later && unclear && !look(source, ask, facts) && !(facts.includes("event_details") && couldFit) && !dates(ask, facts)) { note("several_companies_have_this_name"); continue; }
    // Paying to find out which company is meant pays off only if one of them could be a customer.
    if (!later && !couldFit && ask.usd > 0 && site && (unclear || contested(site))) { note("none_of_them_could_be_a_customer"); continue; }
    if (past(source, ask, facts)) { note("asked_and_not_found"); continue; }
    const wanted = facts.filter((f) => GOES_ON.has(f) || ask.usd === 0 || tried.filter((t) => !t.free && t.facts.includes(f)).length < TRIES);
    if (!wanted.length) { note("asked_and_not_found"); continue; }
    // "Unknown" is not "fits". A dear source waits until the company is known to fit.
    if (later && r.only_if_fit && r.subject.kind === "company" && ask.usd > CHEAP_USD && fit !== "fits") { note("not_known_to_fit"); continue; }
    if (later && r.subject.kind === "company" && ask.usd > CHEAP_USD && site && contested(site) && (site.voices ?? 0) < 2) { note("another_company_may_be_meant"); continue; }
    const no = g.refuses(source, ask, s, left); if (no) { if (no === "over_the_limit") for (const f of facts) why[f] = no; note(no); continue; }
    options.push({ source, ask, for: wanted });
  }
  // The first missing fact leads, in the order of FACTS: identity, then fit, then the rest. What is a last resort for the
  // identity waits until the news and the articles had their say, because those often settle it on the way.
  const place = (o: typeof options[number]) => o.ask.last ? FACTS.indexOf("corroboration") - 0.5 : Math.min(...o.for.map((f) => FACTS.indexOf(f))), lead = Math.min(...options.map(place));
  if (!options.length) {
    if (outside) return notAFit();
    const budget = open.some((f) => why[f] === "over_the_limit");
    return { stop: budget ? "budget" : unclear ? "identity_unclear" : "nothing_worth_asking", why: Object.fromEntries(open.map((f) => [f, why[f] ?? "no_source_for_this"])) };
  }
  // The most missing facts for one request, then the free ones, then the better kind of evidence, then the lower price.
  const best = options.filter((o) => place(o) === lead).sort((a, b) => b.for.length - a.for.length || Number(a.ask.usd > 0) - Number(b.ask.usd > 0) || (RANK[b.source.evidence] ?? 0) - (RANK[a.source.evidence] ?? 0) || a.ask.usd - b.ask.usd || a.source.id.localeCompare(b.source.id));
  return best[0];
}
