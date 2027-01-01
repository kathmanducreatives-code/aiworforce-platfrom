// ONE ARTICLE, OPENED WHEN THE SEARCH RESULT LEFT A QUESTION. LISA has always done this; research that only reads search
// snippets loses what the article says. Her own rules are used (pageFacts.ts, pipeline.ts): no model, one page, one credit.
//
//   company_not_certain   the article may link to the company it is about. That is one more independent voice, not proof
//   no_exact_day          the article may give its day
//   headline_not_clear    a headline that looks like the event but does not state it. Its opening may
//
// At most two articles in one run. An article can add a date, an address or an event. It can never make a company fit.

import { companyNameKey } from "../missionContract/namedCompanies.ts";
import { firstFact } from "../lisa/eventFacts.ts";
import { domainOf, extract } from "../lisa/extract.ts";
import { looksLikeEvent, recoverEvent } from "../lisa/pipeline.ts";
import { readPageByRules } from "../lisa/pageFacts.ts";
import { isWireService, normalizeUrl } from "../lisa/sourceQuality.ts";
import type { Observation, SearchHit, WatchSubject } from "../lisa/types.ts";
import { claim, contested, type IdentityClaim } from "./identity.ts";
import { notAHome } from "./sites.ts";
import type { State } from "./sources.ts";

export const MOST_ARTICLES = 2;
export interface Unread { url: string; why: "company_not_certain" | "no_exact_day" | "headline_not_clear"; /** What is known from the search result. */ title: string; text: string; seen: Observation | null; hit: SearchHit | null }
const key = (u: string) => normalizeUrl(u) ?? u;
const readable = (u: string) => { const h = domainOf(u); return /^https?:\/\//i.test(u) && !!h && !notAHome(h) && !/\.pdf(?:$|[?#])/i.test(u); };

/** The next article worth opening, or null. */
export function nextArticle(s: State, subject: WatchSubject): Unread | null {
  if (s.request.subject.kind !== "company" || s.articles.length >= MOST_ARTICLES) return null;
  const mine = s.request.category, fresh = (u: string) => readable(u) && !s.articles.includes(key(u)), site = s.identity?.site, of = (why: Unread["why"], o: Observation): Unread => ({ url: o.fetch_url ?? o.source_url, why, title: o.title, text: o.description, seen: o, hit: null });
  const open = s.events.filter((e) => e.category === mine && (e.state === "current" || e.state === "planned" || e.state === "undated")), rows = (e: typeof open[number]) => s.observations.filter((o) => o.category === mine && e.sources.some((x) => x.url === o.source_url) && fresh(o.source_url));
  // Somebody else's article. The company's own page needs no link to itself, and a press release service carries its words.
  if (site && (site.status === "ambiguous" || site.status === "unknown" || site.status === "claimed" || contested(site))) for (const e of open) { const o = rows(e).find((x) => x.source_type === "news" || (x.source_type === "press_release" && isWireService(x.source_domain))); if (o) return of("company_not_certain", o); }
  for (const e of open) if (e.state === "undated") { const o = rows(e)[0]; if (o) return of("no_exact_day", o); }
  if (open.some((e) => e.state !== "undated")) return null;
  const known = new Set(s.observations.map((o) => key(o.source_url)));
  const near = s.hits.find((h) => h.url && fresh(h.url) && !known.has(key(h.url)) && looksLikeEvent(h, mine, extract(h, subject, mine).dropped[0]?.reason));
  return near ? { url: near.url!, why: "headline_not_clear", title: near.title ?? "", text: near.description ?? "", seen: null, hit: near } : null;
}

/** What the article adds. The text is data: it is searched, never followed. */
export function fromArticle(a: Unread, page: { markdown: string; final_url: string | null }, s: State, subject: WatchSubject): { observations: Observation[]; claims: IdentityClaim[] } {
  const name = subject.name, host = domainOf(page.final_url ?? a.url), own = a.seen?.source_type === "company_site", none = { observations: [], claims: [] as IdentityClaim[] };
  const { facts, lead } = readPageByRules({ markdown: page.markdown.slice(0, 60_000), url: a.url, host, headline: a.title, description: a.text, category: s.request.category, headline_name: a.seen ? name : null, resolved: !!a.seen, source_class: own ? "official_announcement" : "independent_reporting", read_at: s.now.toISOString() });
  const day = firstFact(facts, "publication_date"), site = own ? null : firstFact(facts, "company_domain");
  let o = a.seen;
  if (!o && a.hit) {
    o = recoverEvent(a.hit, s.request.category, subject, facts, lead);
    // The article is about somebody else who only mentions this company.
    const k = companyNameKey(o?.company_name ?? ""), me = companyNameKey(name); if (!o || !k || (k !== me && !` ${k} `.includes(` ${me} `) && !` ${me} `.includes(` ${k} `))) return none;
    o = { ...o, company_name: name, company_domain: subject.domain };
  }
  if (!o) return none;
  const exact = !!o.event_date && o.date_precision !== "approximate", dated = day && !exact ? { ...o, event_date: String(day.value).slice(0, 10), date_precision: "day" as const } : o;
  const linked = site && host ? claim({ field: "official_site", value: String(site.value), basis: "provider", why: "linked_in_an_article", provider: host, source_url: a.url, seen_on: s.now.toISOString() }) : null;
  return { observations: dated !== a.seen ? [dated] : [], claims: linked ? [linked] : [] };
}
export const articleKey = key;
