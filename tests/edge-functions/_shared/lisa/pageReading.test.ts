// LISA · reading a page by rules: the company and its website, or nothing. Every company, person, place and
// address below is invented (.example hosts), so nothing here is evidence about a real business.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { assessCandidateName } from "../../../../supabase/functions/_shared/lisa/identity.ts";
import { findWebsite, readPageByRules, type PageInput } from "../../../../supabase/functions/_shared/lisa/pageFacts.ts";
import { runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { RunCostMeter } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { sourceReadingMode } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { runCaps } from "../../../../supabase/functions/lisa-monitor/handler.ts";
import type { LisaCategory, SearchHit, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import type { SourceReader } from "../../../../supabase/functions/_shared/lisa/sourceReading.ts";

const NOW = new Date("2026-12-20T00:00:00Z");
const input = (markdown: string, over: Partial<PageInput> = {}): PageInput => ({ markdown, url: "https://valleypaper.example/story", host: "valleypaper.example", headline: "Local plant breaks ground for expansion",
  description: "", category: "expansion", headline_name: null, resolved: false, source_class: "independent_reporting", read_at: NOW.toISOString(), ...over });
const fact = (p: PageInput, field: string) => readPageByRules(p).facts.facts.find((f) => f.field === field)?.value ?? null;

const STORY = `Tarnwell Fabrication, a family-owned manufacturer of steel brackets, broke ground on a 40,000-square-foot addition in Dayton, Ohio on Monday.

The project will add 35 jobs, and Tarnwell Fabrication expects to finish it next fall, plant leaders told the crowd.

"We have outgrown the building," said Dana Okoro, president of Tarnwell Fabrication, at the ceremony on the north side.`;

Deno.test("page · the article's own subject is named, with the sentence that says so", () => {
  const r = readPageByRules(input(STORY)).facts;
  const f = r.facts.find((x) => x.field === "company_name")!;
  assertEquals(f.value, "Tarnwell Fabrication");
  assert(STORY.includes(f.excerpt), "the excerpt is verbatim");
  assertEquals(r.model, null);
});
Deno.test("page · two equally plausible companies, a round-up, or no company: nothing is named", () => {
  const two = `Tarnwell Fabrication opens a plant in Dayton this week, the company said in a long statement on Monday.\n\nOrlebar Machine opens a plant in Dayton this week, the company said in a long statement on Monday.\n\nTarnwell Fabrication and Orlebar Machine declined to comment further on the timing of the two openings.`;
  assertEquals(fact(input(two), "company_name"), null);
  assertEquals(fact(input(STORY, { headline: "5 Manufacturers Break Ground on New Facilities" }), "company_name"), null);
  assertEquals(fact(input("A manufacturer in the county has announced an expansion, according to reports that did not name the company behind it."), "company_name"), null);
});
Deno.test("page · a governor, an investor and a person are never the company", () => {
  const gov = `Governor Lena Marsh joined leaders of Orlebar Machine to break ground on the company's $15 million expansion project in Salem on Monday.\n\n"Orlebar Machine's decision to reinvest shows that our state is the best place for business," said Marsh at the event.\n\nOrlebar Machine will add 44 jobs at the site, and Marsh thanked the workers of the plant for their patience.`;
  assertEquals(fact(input(gov, { headline: "Marsh breaks ground on $15M Salem project", headline_name: "Marsh" }), "company_name"), "Orlebar Machine");
  const deal = `Fennimore Capital Partners announced today a majority investment in Tarnwell Fabrication, a manufacturer of steel brackets.\n\nTarnwell Fabrication will keep its name and its leaders, and Fennimore Capital Partners will add two directors.\n\nTarnwell Fabrication employs 120 people in Dayton and sells to equipment makers across the region.`;
  assertEquals(fact(input(deal, { category: "funding", headline: "Fennimore Capital Partners Announces Majority Investment in Tarnwell Fabrication", headline_name: "Fennimore Capital Partners" }), "company_name"), "Tarnwell Fabrication");
});
Deno.test("page · a confirmed headline name is never replaced by another name on the page", () => {
  assertEquals(fact(input(STORY, { headline: "Quillmark Tool to expand Ohio plant", headline_name: "Quillmark Tool", resolved: true }), "company_name"), null);
});
Deno.test("website · only when the page states it: linked name or name in the address, never the publisher or a guess", () => {
  const w = (md: string, name = "Tarnwell Fabrication", host = "valleypaper.example") => findWebsite(name, md, host)?.host ?? null;
  assertEquals(w("Read about [Tarnwell Fabrication](https://www.tarnwellfab.com/) here."), "tarnwellfab.com");
  assertEquals(w("For more information, visit www.tarnwellfabrication.com today."), "tarnwellfabrication.com");
  assertEquals(w(STORY), null, "never built from the name");
  assertEquals(w("[Tarnwell Fabrication](https://www.linkedin.com/company/tarnwell) and [more](https://valleypaper.example/tag/tarnwell-fabrication)"), null);
  assertEquals(w("Visit www.othercompany.com for details about Tarnwell Fabrication."), null, "an address that does not carry the name");
});

const market: WatchSubject = { kind: "market", domain: null, name: "Ohio manufacturers", origin: "icp", categories: ["expansion"], cadence_minutes: 10080 };
async function run(hit: SearchHit, markdown: string, category: LisaCategory, maxPages = 1, reading = true) {
  let pages = 0, reserved = 0;
  const budget = { authorize: () => Promise.resolve({ ok: true as const, token: "t" }), settle: () => Promise.resolve() };
  const reader: SourceReader = { model: null, budget: { ...budget, authorize: () => { reserved++; return Promise.resolve({ ok: true as const, token: "p" }); } },
    pages: { provider: "test", fetch: () => { pages++; return Promise.resolve({ status: "ok" as const, markdown, final_url: hit.url ?? null, credits: 1, detail: null }); } } };
  const r = await runPass({ workspace_id: "w", brain: null, now: NOW, method: "lisa_v2_on_demand", budget, limit: 10,
    subject: { ...market, categories: [category], research: [{ category, query: "recorded" }] },
    source: { provider: "test", search: () => Promise.resolve({ hits: [hit], error: null, credits: 2 }) },
    store: { record: () => Promise.resolve({ status: "new", event_id: "e" }) },
    meter: new RunCostMeter({ max_requests: 20, max_usd: 1, max_pages: maxPages, max_model_usd: 0 }, NOW),
    ...(reading ? { reader, max_pages: maxPages } : {}) });
  return { r, pages, reserved };
}
const HIT: SearchHit = { url: "https://valleypaper.example/story", title: "Local plant breaks ground for large expansion", description: "", published_at: "2026-12-15" } as SearchHit;

Deno.test("pass · a headline that names nobody becomes an event only through its page, inside the page cap, without a model", async () => {
  const off = await run(HIT, STORY, "expansion", 1, false);
  assertEquals(off.r.signals.length, 0);
  const on = await run(HIT, STORY, "expansion");
  assertEquals(on.r.signals.map((s) => s.company_name), ["Tarnwell Fabrication"]);
  // Naming a company makes the EVENT usable; it says nothing about the company being a customer to sell to.
  assert(on.r.signals.every((s) => s.assessment?.prospect_status !== "qualified"), "LISA never qualifies a prospect");
  assertEquals(on.r.counts.reading?.model_calls ?? 0, 0);
  assertEquals([on.pages, on.reserved], [1, 1], "one page, reserved in the ledger first");
  const capped = await run(HIT, STORY, "expansion", 0);
  assertEquals([capped.pages, capped.r.signals.length], [0, 0], "a page cap of zero reads nothing");
});
Deno.test("pass · advice, lists and price pages are never read, whatever words they use", async () => {
  for (const title of ["How to open a new plant", "Top 10 factory openings of the year", "ERP software pricing guide", "5 Manufacturers Break Ground on New Facilities"]) {
    assertEquals((await run({ ...HIT, title }, STORY, title.startsWith("ERP") ? "technology" : "expansion")).pages, 0, title);
  }
});
Deno.test("switch · reading stays off without its own flag, and the mode never turns it on or adds model money", () => {
  const env = (o: Record<string, string>) => (k: string) => o[k];
  assertEquals(sourceReadingMode(env({})), "model");
  assertEquals(sourceReadingMode(env({ LISA_SOURCE_READING_MODE: "typo" })), "rules");
  assertEquals(runCaps(env({ LISA_SOURCE_READING_MODE: "rules" })).max_pages, 0);
  const on = runCaps(env({ LISA_SOURCE_READING_ENABLED: "true", LISA_SOURCE_READING_MODE: "rules" }));
  assertEquals([on.max_pages, on.max_model_usd], [6, 0]);
});

Deno.test("headline · small-company phrasings, still with no invented name or place", async () => {
  const one = async (title: string, c: LisaCategory) => (await run({ ...HIT, title }, "", c, 0, false)).r.signals.map((s) => s.company_name);
  assertEquals(await one("Tarnwell Fabrication plans $12 million expansion", "expansion"), ["Tarnwell Fabrication"]);
  assertEquals(await one("Tarnwell Fabrication plans expansion", "expansion"), [], "no size, no place: insignificant");
  assertEquals(await one("Tarnwell Fabrication to hire 60 production workers in Dayton", "hiring"), ["Tarnwell Fabrication"]);
  assertEquals(await one("US Tarnwell appoints Dana Okoro as chief executive officer", "leadership_change"), ["US Tarnwell"]);
  assertEquals(await one("NASA names new chief information officer", "leadership_change"), []);
  assertEquals(await one("US manufacturers add 12,000 jobs", "hiring"), []);
  assertEquals(await one("Fennimore Capital Partners closes $300 million fund", "funding"), [], "an investor's own fund is not a prospect's funding");
});

// Four wrong names found by the frozen evaluation of 2026-12-26 (its result is recorded unchanged). Each is a CLASS.
Deno.test("identity · sentence pieces, trade bodies and stake buyers are never the company", () => {
  const status = (n: string, text: string) => assessCandidateName(n, { text, sourceDomain: "example-news.com" }).status;
  assertEquals(status("We're", "We're hiring. We're growing."), "unresolved");
  assertEquals(status("Million Ohio Factory", "Birch Electric's $45 Million Ohio Factory Will Bring 160 Jobs"), "unresolved");
  assertEquals(status("Antonio. Birch Battery", "Two sites near San Antonio. Birch Battery will invest"), "unresolved");
  assertEquals(status("Roofing Contractors Association of America", "Roofing Contractors Association of America names Lee Park President"), "unresolved");
  assertEquals(status("Birch Catalyst", "Birch Catalyst Acquires Majority Stake in WillowTree"), "unresolved");
  assertEquals(status("Birch Catalyst", "Birch Catalyst has agreed to acquire a majority stake in WillowTree."), "unresolved");
  assertEquals(status("WillowTree Holdings", "WillowTree Holdings receives majority investment from Birch Catalyst"), "candidate");
  assertEquals(status("St. Marys Foundry", "St. Marys Foundry expands. St. Marys Foundry adds a line."), "candidate");
});
