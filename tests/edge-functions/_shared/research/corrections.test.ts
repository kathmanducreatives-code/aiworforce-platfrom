// One question bought once by anybody, the "www." fallback, what a company says about its customers, and LYRA's ids and dates.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { lyraSources, researchNote } from "../../../../supabase/functions/_shared/research/agents.ts";
import { customerLinks, customerQuotes } from "../../../../supabase/functions/_shared/research/customers.ts";
import { withWww } from "../../../../supabase/functions/_shared/research/sources.ts";
import { ALL_SOURCES, fitRule, names, NOW, request, setup, type World } from "./world.ts";

const NORVIK = { kind: "company" as const, name: "Norvik Pumps" }, MEANT = { ...NORVIK, place: "Dayton, Ohio" }, FOOT = "Norvik Pumps Inc, 1 Mill St, Dayton, OH 45402", B2B = "We build pumps for manufacturers and food companies.", HOME = "We sell sump pumps to homeowners and consumers.";
const record = { name: "Norvik Pumps Inc", slug: "norvik", site: "norvikpumps.com", hq: ["Dayton", "United States"] as [string, string], people: [51, 200] as [number, number], industry: "Machinery Manufacturing" };
const page = (text: string, links: string[] = []) => ({ title: "Norvik Pumps", site: "Norvik Pumps", text: `${text}\n${FOOT}`, links: ["https://www.linkedin.com/company/norvik", ...links] });
const world = (o: World = {}): World => ({ records: [record], pages: { "norvikpumps.com": page(B2B) }, ...o });
const PLAIN = ALL_SOURCES.filter((s) => !s.startsWith("alexandria/")), json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const read = (t: ReturnType<typeof setup>) => t.sent.filter((s) => s.what === "firecrawl/page").map((s) => s.body.url);

// ── bought once ──────────────────────────────────────────────────────────────

Deno.test("two agents need the same thing: it is bought once, one after the other and at the same moment", async () => {
  const t = setup(world(), { sources: PLAIN }), ask = (agent: "lisa" | "atlas" | "orion") => t.run(request("qualify_company", MEANT, { agent }), { fit: fitRule });
  const first = await ask("lisa"), n = t.sent.length; same([first.stop, n], ["answered", 2]);
  const second = await ask("atlas"); same([second.stop, second.spent_usd, t.sent.length, second.customer_type!.quotes[0].text], ["answered", 0, n, B2B]);
  // At once, before either has stored anything.
  const u = setup(world(), { sources: PLAIN }), both = await Promise.all((["lisa", "atlas", "orion"] as const).map((agent) => u.run(request("qualify_company", MEANT, { agent }), { fit: fitRule })));
  const sent = u.sent.map((s) => `${s.what} ${JSON.stringify(s.body)}`); same(new Set(sent).size, sent.length, "no request went out twice"); assert(both.every((r) => r.stop !== "charge_unclear")); same(both.reduce((a, r) => a + r.spent_usd, 0) <= 0.02, true);
});

Deno.test("a request that was refused unpaid may be sent again; one with an unclear charge may not, whoever asks", async () => {
  let down = true; const paid = setup(world({ instead: (what) => what === "apify/company_record" && down ? json({ error: "busy" }, 503) : null }), { sources: PLAIN });
  const a = await paid.run(request("qualify_company", MEANT, { agent: "lisa" }), { fit: fitRule }), tries = names(paid.sent).filter((x) => x.startsWith("apify")).length; down = false;
  await paid.run(request("qualify_company", MEANT, { agent: "atlas" }), { fit: fitRule }); const after = names(paid.sent).filter((x) => x.startsWith("apify")).length;
  // What a 503 means for the bill is this source's own rule. Held money blocks the question, and free it is asked again.
  same(after > tries, a.held_usd === 0, `held ${a.held_usd}`);
  const free = setup(world({ instead: (what) => what === "firecrawl/page" ? json({ success: false, error: "rate" }, 429) : null }), { sources: ["firecrawl/company_page"] }), q = () => free.run(request("identify_company", { ...NORVIK, website: "norvikpumps.com" } as never));
  const r = await q(); same([r.held_usd, r.spent_usd], [0, 0]);
});

// ── the other writing of an address ──────────────────────────────────────────

/** The site answers only under the given address. `no` is what the other one gives. */
const only = (good: RegExp, no: () => Response, text = B2B): World => world({ pages: {}, instead: (what, b) => what !== "firecrawl/page" ? null : good.test(String(b.url)) ? json({ success: true, data: { markdown: `${text}\n${FOOT}`, links: ["https://www.linkedin.com/company/norvik"], metadata: { title: "Norvik Pumps", ogSiteName: "Norvik Pumps", statusCode: 200, url: b.url, sourceURL: b.url } } }) : no() });
const WWW = /^https:\/\/www\.norvikpumps\.com\/$/;

Deno.test("a site that answers only with www. is read there, and it is the same company's address", async () => {
  const t = setup(only(WWW, () => json({ success: false, error: "could not be opened" }, 500)), { sources: PLAIN }), r = await t.run(request("qualify_company", MEANT), { fit: fitRule });
  same([read(t), r.identity!.site.value, r.identity!.site.status, r.customer_type!.quotes[0].url], [["https://norvikpumps.com/", "https://www.norvikpumps.com/"], "norvikpumps.com", "verified", "https://www.norvikpumps.com/"]);
  const gone = setup(only(WWW, () => json({ success: true, data: { markdown: "Not found", links: [], metadata: { statusCode: 404, url: "https://norvikpumps.com/", sourceURL: "https://norvikpumps.com/" } } })), { sources: PLAIN }); same([(await gone.run(request("qualify_company", MEANT), { fit: fitRule })).identity!.site.status, read(gone).length], ["verified", 2], "a page that says 404");
});

Deno.test("nothing follows a charge that is not clear, a site that answered, or a department's address", async () => {
  const unclear = setup(only(WWW, () => new Response("?", { status: 502 })), { sources: PLAIN }), r = await unclear.run(request("qualify_company", MEANT), { fit: fitRule }); same([read(unclear).length, r.stop], [1, "charge_unclear"]);
  const fine = setup(world(), { sources: PLAIN }); await fine.run(request("qualify_company", MEANT), { fit: fitRule }); same(read(fine), ["https://norvikpumps.com/"]);
  same(["acme.com", "acme.co.uk", "shop.acme.com", "shop.acme.co.uk", "co.uk"].map(withWww), ["https://www.acme.com/", "https://www.acme.co.uk/", null, null, "https://www.co.uk/"]);
});

Deno.test("what answers under www. still has to be them: another company, or a page that is for sale, proves nothing", async () => {
  const other = (text: string, title: string, lands: string): World => world({ pages: {}, instead: (what, b) => what !== "firecrawl/page" ? null : WWW.test(String(b.url)) ? json({ success: true, data: { markdown: text, links: [], metadata: { title, ogSiteName: title, statusCode: 200, url: lands, sourceURL: b.url } } }) : json({ success: false }, 500) });
  for (const w of [other("Halden Valves makes valves for homeowners.\nHalden Valves, Austin, TX 78701", "Halden Valves", "https://haldenvalves.example/"), other("This domain is for sale. Buy norvikpumps.com today.", "norvikpumps.com", "https://www.norvikpumps.com/")]) {
    const r = await setup(w, { sources: PLAIN }).run(request("qualify_company", MEANT), { fit: fitRule }); assert(r.identity!.site.status !== "verified", r.identity!.site.why); same(r.customer_type?.quotes ?? [], []);
  }
});

// ── who they say they sell to ────────────────────────────────────────────────

Deno.test("the words of its own pages, each with its page and stored id, and no verdict", async () => {
  const t = setup(world({ pages: { "norvikpumps.com": page(`${B2B}\n${HOME}`) } }), { sources: PLAIN }), r = await t.run(request("qualify_company", MEANT), { fit: fitRule }), c = r.customer_type!;
  same([c.quotes.map((q) => [q.names, q.text]), c.both_named, c.site_status], [[["business", B2B], ["private", HOME]], true, "verified"]);
  const stored = new Set(t.store.rows.map((x) => x.id)); assert(c.quotes.every((q) => stored.has(q.evidence_id!))); assert(c.quotes.every((q) => r.evidence.includes(q.evidence_id!)));
  same(/b2b|b2c|verdict/i.test(JSON.stringify(c)), false); same(r.fit, "fits", "the rule about size and country did not change");
  const note = researchNote(r, { brain: null, now: NOW } as never, null, NOW); same([note.customers!.both_named, note.customers!.quotes.map((q) => q.text)], [true, [B2B, HOME]]);
});

Deno.test("a second page of the same site is read when the first says nothing; the words of another site are never theirs", async () => {
  const more = "https://norvikpumps.com/who-we-serve", t = setup(world({ pages: { "norvikpumps.com": page("Industrial pumps since 1961.", [more, "https://elsewhere.example/who-we-serve"]), [more]: { title: "Who we serve", text: B2B } } }), { sources: PLAIN }), r = await t.run(request("qualify_company", MEANT), { fit: fitRule });
  same([read(t), r.customer_type!.quotes.map((q) => q.url), r.customer_type!.read.length], [["https://norvikpumps.com/", more], [more], 2]);
  // Two addresses are stated and nothing proves one: whose words would these be?
  const unsure = await setup(world({ records: [], pages: { "norvik-shop.com": { title: "Shop", text: HOME } }, tools: { "companyenrich/companies/autocomplete": { credits: 0, data: [{ name: "Norvik Pumps", domain: "norvik-shop.com" }] } } })).run(request("qualify_company", NORVIK), { fit: fitRule });
  same([unsure.identity!.site.status === "verified", unsure.customer_type], [false, null]);
});

Deno.test("a denial, a job advert or a charity is not a customer, and links lead only to the same site", () => {
  for (const x of ["We do not sell to homeowners or private customers.", "We no longer serve manufacturers.", "Careers: join our team of 40 employees serving manufacturers.", "We donate to families and homeowners in need."]) same(customerQuotes(x), [], x);
  same(customerQuotes(`${B2B}\n${B2B}`).length, 1);
  same(customerLinks(["https://norvikpumps.com/industries", "https://norvikpumps.com/privacy-policy", "https://norvikpumps.com/blog/about", "http://norvikpumps.com/about", "https://a:b@norvikpumps.com/about", "https://other.example/about", 7], "norvikpumps.com").map((u) => new URL(u).pathname), ["/industries"]);
});

// ── LYRA ─────────────────────────────────────────────────────────────────────

Deno.test("LYRA: each source keeps one id for as long as it says the same, and an approximate date is never a date", async () => {
  const hit = (date: string, text = "How plants plan automation in small steps.") => ({ url: "https://pub1.example/a", title: "Plant automation", text, date }), ask = () => request("content_evidence", { kind: "topic", terms: ["plant automation"], geo: null } as never, { agent: "lyra", category: null as never });
  const go = async (h: ReturnType<typeof hit>) => { const t = setup({ web: () => [h] }, { sources: ["firecrawl/topic_sources"] }), r = await t.run(ask()); return { s: r.topics[0], r, t }; };
  const exact = await go(hit("2026-12-20")), about = await go(hit("3 weeks ago")), later = await go(hit("4 weeks ago")), changed = await go(hit("2026-12-20", "Plants stopped planning automation altogether."));
  same([exact.s.published_on, exact.s.published_about ?? null, about.s.published_on], ["2026-12-20", null, null]); assert(about.s.published_about);
  same([exact.s.evidence_id === about.s.evidence_id, about.s.evidence_id === later.s.evidence_id, exact.s.evidence_id === changed.s.evidence_id], [true, true, false]); assert(exact.t.store.rows.some((x) => x.id === exact.s.evidence_id));
  same([lyraSources(about.r)[0].id, lyraSources(about.r)[0].date], [`research_evidence:${about.s.evidence_id}`, null]);
});

Deno.test("again: what was asked and stayed open may be bought once more, only when a person says so", async () => {
  const t = setup(world({ records: [], pages: {} }), { sources: ["apify/company_record"] }), ask = (again: boolean) => t.run(request("qualify_company", NORVIK, again ? { again: true } : {}), { fit: fitRule });
  await ask(false); same(t.sent.length, 1); await ask(false); same(t.sent.length, 1, "asked, nothing found: not bought again"); await ask(true); same(t.sent.length, 2);
});
