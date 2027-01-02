// The planner, the gateway and the bounded run, on a made-up internet. Nothing is sent and nothing costs anything.

import { assert, assertEquals as same, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { claim } from "../../../../supabase/functions/_shared/research/identity.ts";
import { requestProblem } from "../../../../supabase/functions/_shared/research/contract.ts";
import { ALL_SOURCES, fitRule, names, NOW, OTHER, request, setup, type World, WS } from "./world.ts";

const NORVIK = { kind: "company" as const, name: "Norvik Pumps" };
const record = { name: "Norvik Pumps Inc", slug: "norvik", site: "norvikpumps.com", hq: ["Dayton", "United States"] as [string, string], people: [51, 200] as [number, number], industry: "Machinery Manufacturing" };
const page = { title: "Norvik Pumps", site: "Norvik Pumps", text: "Industrial pumps.\nWe build pumps for manufacturers and food companies.\nNorvik Pumps Inc, 1 Mill St, Dayton, OH 45402", links: ["https://www.linkedin.com/company/norvik"] };
const story = (host: string, date = "2026-12-20") => ({ url: `https://${host}/norvik-plant`, title: "Norvik Pumps to open new manufacturing plant in Columbus, Ohio", text: "Norvik Pumps announced it will open a new manufacturing plant in Columbus, Ohio, adding 80 jobs.", date });
const world = (o: World = {}): World => ({ records: [record], pages: { "norvikpumps.com": page }, news: (q) => q.includes("plant") || q.includes("facility") || q.includes("expan") ? [story("dayton-news.example")] : [], ...o });
const PLAIN = ALL_SOURCES.filter((s) => !s.startsWith("alexandria/"));

Deno.test("off is off: nothing is read, sent or stored without every switch", async () => {
  for (const env of [{ SHARED_RESEARCH_ENABLED: "" }, { SHARED_RESEARCH_ENABLED: "yes" }, { SHARED_RESEARCH_STOP: "now" }, { SHARED_RESEARCH_WORKSPACES: "" }, { SHARED_RESEARCH_WORKSPACES: OTHER }] as Record<string, string>[]) {
    const t = setup(world(), { env }), r = await t.run(request("qualify_company", NORVIK));
    same([r.stop, t.sent.length, t.store.rows.length, r.spent_usd], [Object.hasOwn(env, "SHARED_RESEARCH_WORKSPACES") ? "workspace_not_allowed" : "disabled", 0, 0, 0]);
  }
  for (const env of [{ SHARED_RESEARCH_SOURCES: "" }, { SHARED_RESEARCH_MAX_USD_PER_RUN: "" }, { SHARED_RESEARCH_MAX_USD_PER_RUN: "1e9" }, { SHARED_RESEARCH_MAX_USD_PER_RUN: "-1" }] as Record<string, string>[]) {
    const t = setup(world(), { env, sources: PLAIN }), r = await t.run(request("qualify_company", NORVIK)); same([t.sent.length, r.spent_usd], [0, 0]); assert(r.missing.length > 0);
  }
});

Deno.test("qualification: one record answers four facts, the page supports it, and the run stops", async () => {
  const t = setup(world(), { sources: PLAIN }), r = await t.run(request("qualify_company", NORVIK), { fit: fitRule });
  same([r.stop, names(t.sent), r.fit, r.missing], ["answered", ["apify/company_record", "firecrawl/page"], "fits", []]);
  // The site and the record point at each other. That supports it; it does not prove it is the Norvik that was meant.
  same([r.identity!.site.value, r.identity!.site.status, r.identity!.site.why], ["norvikpumps.com", "supported", "site_and_record_link_to_each_other"]);
  const meant = setup(world(), { sources: PLAIN }), m = await meant.run(request("qualify_company", { ...NORVIK, place: "Dayton, Ohio" }), { fit: fitRule });
  same([m.identity!.site.status, m.identity!.site.why], ["verified", "name_and_place_on_site"]);
});

Deno.test("a provider's different address is an open question, and today's address stays", async () => {
  // The free name lookup knows another address; no page can settle it. This is how a good website used to get lost.
  const t = setup(world({ pages: {}, tools: { "companyenrich/companies/autocomplete": { credits: 0, data: [{ name: "Norvik Pumps", domain: "norvik-shop.com" }] } } }));
  const r = await t.run(request("identify_company", NORVIK));
  same([r.identity!.site.value, r.identity!.site.status, r.identity!.site.open], ["norvikpumps.com", "supported", ["norvik-shop.com"]]);
  const alone = await setup(world({ records: [], pages: {}, tools: { "companyenrich/companies/autocomplete": { credits: 0, data: [{ name: "Norvik Pumps", domain: "norvik-shop.com" }] } } })).run(request("identify_company", NORVIK)); same([alone.identity!.site.value, alone.identity!.site.status, alone.answered], ["norvik-shop.com", "claimed", []]); // on its own it is only a claim
  const both = await setup(world({ pages: {}, tools: { "companyenrich/companies/autocomplete": { credits: 0, data: [{ name: "Norvik Pumps", domain: "norvik-shop.com" }] } } })).run(request("qualify_company", NORVIK), { fit: fitRule });
  same(both.identity!.site.value, "norvikpumps.com");
});

Deno.test("a record that names another website is kept, and both addresses are looked at", async () => {
  const own = claim({ field: "official_site", value: "norvik.example", basis: "named_record", why: "its_own_announcement", provider: "lisa", seen_on: "2026-12-20" })!;
  // Both pages open and both carry the name. The record's page links back to the record, which only says that those two belong
  // together, not that they are the Norvik that was meant. Nobody wins.
  const t = setup(world({ pages: { "norvikpumps.com": page, "norvik.example": { title: "Norvik Pumps", text: "Norvik Pumps. Coming soon." } } }), { sources: PLAIN }), r = await t.run(request("qualify_company", NORVIK), { fit: fitRule, claims: [own] });
  same([r.identity!.site.value, r.identity!.site.open, r.fit, names(t.sent).filter((x) => x.startsWith("apify")).length], [null, ["norvik.example", "norvikpumps.com"], "unknown", 1]);
  // The other page says nothing about Norvik: it is set aside with the reason, and the record counts.
  const other = setup(world({ pages: { "norvikpumps.com": page, "norvik.example": { title: "Parked", text: "This address is for sale." } } }), { sources: PLAIN }), o = await other.run(request("qualify_company", NORVIK), { fit: fitRule, claims: [own] });
  same([o.identity!.site.value, o.identity!.site.open, o.identity!.site.set_aside, o.fit], ["norvikpumps.com", [], [{ value: "norvik.example", why: "the_page_does_not_carry_the_name" }], "fits"]);
  // Neither page opens: nobody knows which is right, and the record's size is not used for a company it may not belong to.
  const u = setup(world({ pages: {} }), { sources: PLAIN }), q = await u.run(request("qualify_company", NORVIK), { fit: fitRule, claims: [own] });
  same([q.stop, q.identity!.site.status, q.identity!.site.open.sort(), q.record, q.fit], ["identity_unclear", "ambiguous", ["norvik.example", "norvikpumps.com"], null, "unknown"]);
  // A website a person gave: a record with another one is somebody else. It is kept, and nothing is taken from it.
  const v = setup(world(), { sources: PLAIN }), w = await v.run(request("qualify_company", { ...NORVIK, site: "norvik-real.com" }), { fit: fitRule });
  same([w.identity!.site.value, w.identity!.site.open, w.record, w.identity!.linkedin.value, w.fit], ["norvik-real.com", ["norvikpumps.com"], null, null, "unknown"]); assert(v.store.rows.some((a) => a.claim === "company_record"));
});

Deno.test("two companies with one name: nothing is picked, and the stated place decides without a second purchase", async () => {
  const twins = [record, { ...record, name: "Norvik Pumps", slug: "norvik-fl", site: "norvik-tampa.com", hq: ["Tampa", "United States"] as [string, string], people: [2, 9] as [number, number] }];
  const pages = { "norvikpumps.com": page, "norvik-tampa.com": { ...page, text: "Norvik Pumps, Tampa, FL 33601", links: [] } }, t = setup(world({ records: twins, pages }), { sources: PLAIN });
  const r = await t.run(request("company_developments", NORVIK), { fit: fitRule });
  same([r.stop, r.identity!.site.value, r.identity!.site.status, r.record, r.fit], ["identity_unclear", null, "ambiguous", null, "unknown"]);
  same([t.sent.filter((x) => x.what === "firecrawl/search").map((x) => x.body.query), r.missing.find((m) => m.fact === "developments")], [['"Norvik Pumps" official website'], { fact: "developments", state: "not_looked", why: "several_companies_have_this_name" }], "for customers, no news is bought for a name that could be somebody else");
  const s = setup(world({ records: twins, pages }), { sources: PLAIN }), q = await s.run(request("qualify_company", { ...NORVIK, place: "Tampa, Florida" }), { fit: fitRule });
  same([q.identity!.site.value, q.record?.linkedin, q.fit, names(s.sent).filter((x) => x.startsWith("apify")).length], ["norvik-tampa.com", "norvik-fl", "does_not_fit", 1]);
});

Deno.test("a company that does not fit costs nothing more, unless a person asked about it", async () => {
  const big = world({ records: [{ ...record, people: [5001, 10000] }] }), t = setup(big), r = await t.run(request("company_developments", NORVIK), { fit: fitRule });
  same([r.stop, r.fit], ["not_a_fit", "does_not_fit"]); assert(!names(t.sent).some((x) => x.includes("search") || x.includes("predictleads")));
  const asked = setup(big), a = await asked.run(request("company_developments", NORVIK, { only_if_fit: false }), { fit: fitRule });
  assert(names(asked.sent).some((x) => x.includes("news-events") || x.includes("search")) && a.events.length > 0);
});

Deno.test("an unknown size is not a fit: the dear source waits, the cheap one may look", async () => {
  const t = setup(world({ records: [{ ...record, people: undefined }] })), r = await t.run(request("company_developments", NORVIK), { fit: fitRule });
  same(r.fit, "unknown"); assert(!names(t.sent).includes("alexandria/predictleads/news-events") && !names(t.sent).some((x) => x.startsWith("alexandria/predictleads")));
  same(r.missing.find((m) => m.fact === "size")?.why, "asked_and_not_found");
});

Deno.test("openings are bought only when somebody needs openings", async () => {
  for (const objective of ["qualify_company", "company_developments", "corroborate_event", "identify_company"] as const) { const t = setup(world()); await t.run(request(objective, NORVIK), { fit: fitRule }); assert(!names(t.sent).some((x) => x.includes("job-openings")), objective); }
});

Deno.test("news that one paper tells gets one second look, and no more", async () => {
  const t = setup(world({ news: () => [story("dayton-news.example")] }), { sources: PLAIN }), r = await t.run(request("company_developments", NORVIK), { fit: fitRule });
  same([r.events.length, r.events[0].support, names(t.sent).filter((x) => x === "firecrawl/search").length], [1, "single_source", 2]);
  same(r.missing, [{ fact: "corroboration", state: "found_but_not_settled", why: "nobody_else_was_found_to_report_it" }]);
  let n = 0; const two = setup(world({ news: () => n++ ? [{ ...story("pump-weekly.example", "2026-12-28"), text: "The pump maker Norvik Pumps will open a new manufacturing plant in Columbus, Ohio next year, the mayor said on Monday." }] : [story("dayton-news.example")] }), { sources: PLAIN });
  const q = await two.run(request("company_developments", NORVIK), { fit: fitRule }); same([q.stop, q.events.length, q.events[0].support, q.events[0].independent_sources], ["answered", 1, "corroborated", 2]);
});

Deno.test("what one agent found, the next one uses: nothing is asked or paid twice", async () => {
  const t = setup(world(), { sources: PLAIN }), lisa = await t.run(request("company_developments", NORVIK), { fit: fitRule }), sent = t.sent.length;
  const atlas = await t.run(request("qualify_company", NORVIK, { agent: "atlas" }), { fit: fitRule });
  same([t.sent.length, atlas.spent_usd, atlas.stop, atlas.fit, atlas.identity!.site.value], [sent, 0, "answered", "fits", lisa.identity!.site.value]); assert(atlas.evidence.length > 0);
  const again = await t.run(request("company_developments", NORVIK, { agent: "orion" }), { fit: fitRule }); same([t.sent.length, again.events.length], [sent, 1]); // what was asked and not found is remembered too
  // Another workspace sees none of it and pays for its own.
  const other = await t.run(request("qualify_company", NORVIK, { workspace_id: OTHER }), { fit: fitRule }); assert(other.spent_usd > 0 && t.sent.length > sent); assert(t.store.rows.some((a) => a.workspace_id === OTHER) && !other.evidence.some((id) => lisa.evidence.includes(id)));
});

Deno.test("two agents at the same moment: one request, one charge", async () => {
  const t = setup(world(), { sources: PLAIN }), [a, b] = await Promise.all([t.run(request("qualify_company", NORVIK), { fit: fitRule }), t.run(request("qualify_company", NORVIK, { agent: "atlas" }), { fit: fitRule })]);
  same(names(t.sent).sort(), ["apify/company_record", "firecrawl/page"]);
  // Who comes second reads what is stored by then. When the answer is still on its way, it says so, buys nothing and guesses nothing.
  assert([a, b].some((r) => r.fit === "fits")); for (const r of [a, b]) if (r.fit !== "fits") same([r.fit, r.missing.find((m) => m.fact === "size")], ["unknown", { fact: "size", state: "could_not_look", why: "in_flight" }]);
  const later = await t.run(request("qualify_company", NORVIK, { agent: "orion" }), { fit: fitRule }); same([later.fit, later.spent_usd, t.sent.length], ["fits", 0, 2]);
  same(+(a.spent_usd + b.spent_usd).toFixed(5), +t.meter.rows.reduce((n, x) => n + x.held, 0).toFixed(5)); same(t.meter.rows.length, 2);
});

Deno.test("money: never above the request, the switch or the workspace's month", async () => {
  for (const o of [{ limit: 0.02 }, { limit: 0.005 }, { limit: 0 }]) { const t = setup(world(), { ...o, sources: PLAIN }), r = await t.run(request("company_developments", NORVIK), { fit: fitRule }); assert(r.spent_usd + r.held_usd <= o.limit + 1e-9, `${o.limit}`); assert(t.meter.rows.reduce((n, x) => n + x.held, 0) <= o.limit + 1e-9); assert(r.missing.length > 0); }
  const small = setup(world(), { sources: PLAIN }), s = await small.run(request("qualify_company", NORVIK, { limits: { usd: 0.001, seconds: 60, steps: 5 } })); same([small.sent.length, s.stop], [0, "budget"]);
  const poor = setup(world(), { sources: PLAIN, month: 0.001 }), p = await poor.run(request("qualify_company", NORVIK)); same([poor.sent.length, p.stop, p.used[0].detail], [0, "provider_stopped", "over_the_month"]);
  const few = setup(world(), { sources: PLAIN }), f = await few.run(request("qualify_company", NORVIK, { limits: { usd: 1, seconds: 60, steps: 1 } })); same([few.sent.length, f.stop], [1, "steps"]);
  let clock = 0; const slow = setup(world(), { sources: PLAIN }), w = await slow.run(request("qualify_company", NORVIK, { limits: { usd: 1, seconds: 10, steps: 9 } }), { clock: () => (clock += 6000) }); same([slow.sent.length, w.stop], [1, "time"]);
});

Deno.test("a charge nobody can explain is held at its highest price, ends the run and is not sent again", async () => {
  const cases: [string, NonNullable<World["instead"]>][] = [["no answer", () => { throw new Error("gone"); }], ["server error", () => new Response("oops", { status: 502 })], ["unreadable", (w) => w.startsWith("firecrawl") ? new Response("<html>", { status: 200 }) : new Response("oops", { status: 500 })]];
  for (const [what, instead] of cases) for (const only of ["apify/company_record", "firecrawl/find_website"]) {
    const t = setup(world({ instead }), { sources: [only] }), r = await t.run(request("identify_company", NORVIK, { allowed: [only] }));
    same([r.stop, t.sent.length, r.spent_usd], ["charge_unclear", 1, 0], `${what} ${only}`); assert(r.held_usd > 0 && t.meter.rows[0].held === r.held_usd, `${what}: never free`);
    const again = await t.run(request("identify_company", NORVIK, { allowed: [only] })); same([t.sent.length, again.used[0].detail], [1, "charge_unclear"], what);
  }
});

Deno.test("an answer that is known to be free is given back; a refused key ends the run", async () => {
  const t = setup(world({ pages: {} }), { sources: PLAIN }), r = await t.run(request("identify_company", { ...NORVIK, site: "norvikpumps.com" })); same([r.spent_usd, r.held_usd, r.stop], [0, 0, "answered"]); // a person gave the address
  const gone = setup(world({ pages: {} }), { sources: PLAIN }), g = await gone.run(request("qualify_company", NORVIK), { fit: fitRule }); same([g.used.at(-1)!.outcome, g.used.at(-1)!.usd, gone.meter.rows.at(-1)!.held, g.identity!.site.value], ["failed", 0, 0, "norvikpumps.com"]);
  for (const status of [401, 402]) { const k = setup(world({ instead: (w) => w === "firecrawl/search" ? new Response("{}", { status }) : null }), { sources: ["firecrawl/find_website"] }), x = await k.run(request("identify_company", NORVIK)); same([x.stop, x.spent_usd, x.held_usd, k.sent.length], ["provider_stopped", 0, 0, 1]); }
});

Deno.test("a price above the approved one is recorded and ends the run", async () => {
  const t = setup(world({ instead: (w) => w === "firecrawl/search" ? new Response(JSON.stringify({ success: true, creditsUsed: 90, data: { web: [] } })) : null }), { sources: ["firecrawl/find_website", "firecrawl/company_page"] }), r = await t.run(request("identify_company", NORVIK));
  same([r.stop, r.spent_usd, t.sent.length], ["price_higher_than_approved", 0.18, 1]);
});

Deno.test("the Brain's exclusions come first, by name and by address, also when the address is learned on the way", async () => {
  const ex = (o: object) => ({ brain: { fingerprint: "b", excluded_companies: [], excluded_sites: [], ...o } });
  const t = setup(world()), r = await t.run(request("qualify_company", NORVIK, ex({ excluded_companies: ["NORVIK PUMPS, INC."] }))); same([r.stop, t.sent.length], ["excluded_by_brain", 0]);
  const later = setup(world(), { sources: PLAIN }), l = await later.run(request("company_developments", NORVIK, ex({ excluded_sites: ["https://www.norvikpumps.com"] })), { fit: fitRule }); same([l.stop, names(later.sent)], ["excluded_by_brain", ["apify/company_record"]]);
});

Deno.test("licence and agent rules hold at the door, whatever the request says", async () => {
  // The same call for a customer: a source whose terms nobody confirmed stays closed.
  const customer = { SHARED_RESEARCH_TESTING_WORKSPACES: "", ALEXANDRIA_TESTING_WORKSPACES: "" }, t = setup(world(), { env: customer }), r = await t.run(request("qualify_company", NORVIK), { fit: fitRule });
  assert(!names(t.sent).some((x) => x.startsWith("apify"))); assert(!names(t.sent).some((x) => x.startsWith("alexandria")), "the other switch says no as well"); assert(r.spent_usd < 0.02);
  const ok = setup(world(), { env: { ...customer, SHARED_RESEARCH_CUSTOMER_USE_CONFIRMED: "apify/company_record" } }); await ok.run(request("qualify_company", NORVIK), { fit: fitRule }); assert(names(ok.sent).includes("apify/company_record"));
  const narrow = setup(world()), n = await narrow.run(request("qualify_company", NORVIK, { allowed: ["firecrawl/company_page"] })); same([narrow.sent.length, n.stop], [0, "nothing_worth_asking"]);
  const lyra = setup(world()); await lyra.run(request("qualify_company", NORVIK, { agent: "lyra" })); assert(!names(lyra.sent).some((x) => x.startsWith("apify") || x.includes("companyenrich")));
});

Deno.test("a badly formed request is refused before anything happens, and the log names no company", async () => {
  const good = request("qualify_company", NORVIK), bad = [{ ...good, workspace_id: "x" }, { ...good, need: ["openings"] }, { ...good, need: [] }, { ...good, limits: { usd: 50, seconds: 60, steps: 3 } }, { ...good, limits: { usd: NaN, seconds: 60, steps: 3 } }, { ...good, limits: { usd: 1, seconds: 60, steps: 99 } }, { ...good, agent: "brain" }, { ...good, objective: "constructor" }, { ...good, subject: { kind: "topic", terms: ["x y"] } }, { ...good, scope: "everything" }, { ...good, scope: undefined }];
  same(requestProblem(good), null); const t = setup(world(), { sources: PLAIN });
  for (const b of bad) { assert(requestProblem(b as typeof good), JSON.stringify(b).slice(0, 80)); await assertRejects(() => t.run(b as typeof good)); }
  same(t.sent.length, 0); await t.run(good); assert(t.log.length > 0 && !/norvik/i.test(JSON.stringify(t.log)) && !JSON.stringify(t.log).includes("test-key")); same(t.log[0].workspace, WS); assert(NOW);
});

Deno.test("content: three different publishers are enough, and social pages are not sources", async () => {
  const hit = (h: string) => ({ url: `https://${h}/a`, title: "Pump upkeep", text: "How plants plan pump upkeep." }), t = setup({ web: () => ["a.example", "b.example", "c.example", "facebook.com", "www.linkedin.com"].map(hit) }, { sources: PLAIN });
  const r = await t.run(request("content_evidence", { kind: "topic", terms: ["pump upkeep"] }, { agent: "lyra", need: ["topic_sources"] })); same([r.stop, r.topics.map((x) => x.domain), names(t.sent)], ["answered", ["a.example", "b.example", "c.example"], ["firecrawl/search"]]);
});
