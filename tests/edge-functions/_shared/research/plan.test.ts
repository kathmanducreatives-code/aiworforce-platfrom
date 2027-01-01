// The rules of the planner, the article reader and the weighing of addresses, one at a time. Names are invented. Nothing is sent.

import { assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { Observation, SearchHit, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { fromArticle, MOST_ARTICLES, nextArticle } from "../../../../supabase/functions/_shared/research/articles.ts";
import type { Fact } from "../../../../supabase/functions/_shared/research/contract.ts";
import { events } from "../../../../supabase/functions/_shared/research/events.ts";
import type { Gateway } from "../../../../supabase/functions/_shared/research/gateway.ts";
import { claim, contested, type IdentityClaim, OWN_ANNOUNCEMENT, settleIdentity, type SiteVerdict } from "../../../../supabase/functions/_shared/research/identity.ts";
import { next, type Tried } from "../../../../supabase/functions/_shared/research/planner.ts";
import type { Source, State } from "../../../../supabase/functions/_shared/research/sources.ts";
import { NOW, request } from "./world.ts";

const NAME = "Kestrel Works", SUBJECT: WatchSubject = { kind: "tracked_company", domain: null, name: NAME, origin: "watchlist", categories: ["expansion"], cadence_minutes: 1440 };
const site = (value: string, basis: IdentityClaim["basis"], provider: string) => claim({ field: "official_site", value, basis, why: "t", provider, seen_on: "2027-01-01" })!;
const state = (claims: IdentityClaim[], o: Partial<State> = {}): State => ({ request: request("company_developments", { kind: "company", name: NAME }, { scope: "market" }), now: NOW, claims, identity: claims.length ? settleIdentity(NAME, claims, [], o.pages ?? {}) : null, records: [], record: null, pages: {}, hits: [], articles: [], observations: [], events: [], topics: [], interest: [], ...o } as State);
const source = (id: string, answers: Fact[], usd: number, o: { evidence?: Source["evidence"]; last?: boolean } = {}) => ({ id, answers, evidence: o.evidence ?? "web_page", ask: () => ({ options: { id }, usd, ...(o.last ? { last: true } : {}) }) }) as unknown as Source;
const open = { refuses: () => null } as unknown as Gateway, ONE = [site("kestrel.example", "named_record", "register")], RIVAL = [...ONE, site("other.example", "provider", "paper.example")], TWO = [...ONE, site("kestrel-ag.example", "named_record", "register")];
const ask = (s: State, fit: Parameters<typeof next>[1], sources: Source[], tried: Tried[] = [], couldFit = true) => { const n = next(s, fit, tried, sources, open, 1, couldFit); return "stop" in n ? n.stop : n.source.id; };
const report = (url: string, o: Partial<Observation> = {}): Observation => ({ category: "expansion", company_name: NAME, company_domain: null, title: `${NAME} opens a plant in Fulton`, description: "d", attributes: { expansion_kind: "new_site", location: "Fulton, Missouri" }, event_date: null, source_url: url, source_domain: new URL(url).hostname, source_type: "news", excerpt: url, negation: null, ...o } as unknown as Observation);

Deno.test("market news of a company that is no customer is bought only when it is cheap", () => {
  same(ask(state(ONE), "does_not_fit", [source("news", ["developments"], 0.008)]), "news"); same(ask(state(ONE), "does_not_fit", [source("news", ["developments"], 0.02)]), "not_a_fit");
});
Deno.test("a dear source waits while another company may be meant", () => {
  const dear = [source("list", ["developments"], 0.02, { evidence: "provider_claim" })], why = next(state(RIVAL), "fits", [], dear, open, 1); same(["why" in why && why.why.developments, ask(state(ONE), "fits", dear)], ["another_company_may_be_meant", "list"]);
  same(ask(state([...RIVAL, site("kestrel.example", "provider", "second.example")]), "fits", dear), "list", "two voices that do not copy each other are enough to look further");
});
Deno.test("before anybody named an address nothing is paid to prove one", () => {
  const proof = [source("page", ["site_proof"], 0.002)], n = next(state([]), "unknown", [], proof, open, 1); same(["why" in n && n.why.site_proof, ask(state(ONE), "unknown", proof)], ["no_address_is_known", "page"]);
});
Deno.test("the last resort for the identity comes after the news, which often settles it on the way", () => {
  const both = [source("search", ["website"], 0.004, { last: true }), source("news", ["developments"], 0.008)], seen: Tried = { source: "news", facts: ["developments"], ask: '{"id":"news"}' };
  same([ask(state(TWO), "unknown", both), ask(state(TWO), "unknown", both, [seen])], ["news", "search"]); same(ask(state(TWO), "unknown", [source("search", ["website"], 0.004)], [], false), "identity_unclear");
});
Deno.test("at most two articles are opened, however many questions are left", () => {
  const rows = ["a", "b", "c"].map((x) => report(`https://${x}.example/1`)), s = (n: number) => state(ONE, { observations: rows, events: events(rows, "kestrel.example", NOW).events, articles: ["https://x.example/1", "https://y.example/1"].slice(0, n) });
  same([MOST_ARTICLES, nextArticle(s(0), SUBJECT)?.why, !!nextArticle(s(1), SUBJECT), nextArticle(s(2), SUBJECT)], [2, "no_exact_day", true, null]);
});
Deno.test("an article that turns out to be about somebody else adds no event", () => {
  const hit: SearchHit = { url: "https://paper.example/1", title: "Kestrel Works neighbour opens new manufacturing plant in Fulton, Missouri", description: "A new plant.", published_at: "2026-12-01" }, of = (who: string) => fromArticle({ url: hit.url!, why: "headline_not_clear", title: hit.title!, text: hit.description!, seen: null, hit }, { markdown: `${who} opened a new manufacturing plant in Fulton, Missouri on Tuesday.\n\nKestrel Works is next door.`, final_url: null }, state(ONE), SUBJECT).observations.length;
  same([of("Kestrel Works Inc."), of("Copperline Tooling Inc.")], [1, 0]);
});
Deno.test("a rough day that may be too old is an open question, and an exact old day is history", () => {
  const at = (o: Partial<Observation>) => events([report("https://a.example/1", { event_date: "2026-05-01", ...o })], "kestrel.example", NOW).events[0].state; same([at({ date_precision: "approximate" }), at({ date_precision: "day" })], ["undated", "outdated"]);
});
Deno.test("one voice is a claim, also when the page carries the name; two are support", () => {
  const page = { "kestrel.example": { verdict: "unproven", why: "name_only", landed: null } as SiteVerdict }, by = (...p: string[]) => settleIdentity(NAME, p.map((x) => site("kestrel.example", "provider", x)), [], page).site.status;
  same([by("one.example"), by("one.example", "one.example"), by("one.example", "two.example")], ["claimed", "claimed", "supported"]);
});
Deno.test("an announcement on a page nobody can open does not cancel a record whose own page fits it, and it stays open", () => {
  const record = site("kestrel.example", "named_record", "register"), fits = site("kestrel.example", "record_site", "register"), news = { ...site("kestrel-news.example", "named_record", "lisa"), why: OWN_ANNOUNCEMENT }, second = site("kestrel-news.example", "named_record", "register"), page = (why: string, verdict = "unknown") => ({ "kestrel-news.example": { verdict, why, landed: null } as SiteVerdict });
  const of = (claims: IdentityClaim[], pages: Record<string, SiteVerdict> = {}) => settleIdentity(NAME, claims, [], pages).site, held = of([record, fits, news]);
  same([held.value, held.status, held.open, contested(held)], ["kestrel.example", "supported", ["kestrel-news.example"], true]); for (const x of [of([news, fits, record]), of([record, fits, news], page("not_readable"))]) same([x.value, x.open], [held.value, held.open]);
  // It carries the name after all, the record's own page was not read, or a register lists it as a second company: nobody wins.
  for (const x of [of([record, fits, news], page("name_only", "unproven")), of([record, news]), of([record, fits, second]), of([record, fits, second], page("not_readable"))]) same([x.value, x.status], [null, "ambiguous"]);
});
