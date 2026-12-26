// SIGNAL QUALITY (audit of the 25 hosted signals, 2026-12-26). Every text below is a real recorded hit
// or a minimal variant of one. Offline: no search, no page read, no model.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { ownSiteDomain } from "../../../../supabase/functions/_shared/lisa/identity.ts";
import { scaleHint } from "../../../../supabase/functions/_shared/lisa/relevance.ts";
import { deterministicResearchPlan, queryProblem, type ResearchContext } from "../../../../supabase/functions/_shared/lisa/researchPlan.ts";
import { hostedScorecard, replayHits } from "../../../../scripts/dev/quality-benchmark/lisa.ts";

const S = { kind: "market", domain: null, name: "ICP", origin: "icp", categories: ["expansion"] } as unknown as Parameters<typeof extract>[1];
const read = (title: string, description = "", url = "https://news.example.org/a") => {
  const x = extract({ url, title, description, published_at: "2026-12-01" }, S, "expansion");
  const o = x.observations[0];
  return { name: o?.company_name ?? null, place: o?.attributes.location ?? null, status: o?.identity?.status ?? null, dropped: (x.dropped[0]?.reason ?? null) as string | null };
};

Deno.test("signal quality · 'U.S.' does not end a sentence, so the event keeps its facility", () => {
  const r = read("Johnson & Johnson Expands U.S. Footprint with New Plant in Pennsylvania", "", "https://www.jnj.com/x");
  assertEquals([r.name, r.place], ["Johnson & Johnson", "Pennsylvania"]);
});

Deno.test("signal quality · how small manufacturers' projects are headlined", () => {
  assertEquals(read("Westerman Inc. to create 135 jobs in Hebron"), { name: "Westerman", place: "Hebron", status: "candidate", dropped: null });
  assertEquals(read("Kenda's Martin Wheel Opens New Ohio Manufacturing Facility").place, "Ohio");
  const a = read("AmericanMaid housewares expands production to the Midwest", "AmericanMaid Plastics is adding a Fort Scott, Kan., injection and blow molding plant expected to open in April 2027, creating about 200 jobs.");
  assertEquals(a.place, "Fort Scott, Kansas", "the dateline, never the month");
  assertEquals(read("stow Group opens first U.S. manufacturing plant in Georgia").name, "stow Group");
});

Deno.test("signal quality · a line in a reference list is not an event", () => {
  const r = read("Reshoring ETF outlook", "9. Reuters. (2025, June 9). Eaton to build new plant in Arkansas. 10. AutoTechInsight. (2025, March 28). Fuyao Glass announces new plant in Illinois.");
  assertEquals([r.name, r.dropped], [null, "not_an_event"]);
  // An ordinary numbered headline is untouched.
  assertEquals(read("Myer Industries opens new plant in Grand Bay, Alabama", "The $2.3 million project (24 jobs) starts in 2026.").name, "Myer Industries");
});

Deno.test("signal quality · a website is stored only when the page's host spells the company's whole name", () => {
  assertEquals(ownSiteDomain("Bayer", "www.bayer.com"), "bayer.com");
  assertEquals(ownSiteDomain("Fastenal", "investor.fastenal.com"), "fastenal.com");
  assertEquals(ownSiteDomain("Lockheed Martin", "news.lockheedmartin.com"), "lockheedmartin.com");
  assertEquals(ownSiteDomain("Johnson & Johnson", "jnj.com"), "jnj.com");
  assertEquals(ownSiteDomain("Westerman Inc.", "westerman.com"), "westerman.com");
  for (const [n, d] of [["Future Form", "future.com"], ["Brunk Industries", "pa.gov"], ["Myer Industries", "imts.com"], ["Mississippi Industries", "mi.com"], ["", "a.com"], ["Bayer", null]] as const) {
    assertEquals(ownSiteDomain(n, d), null, `${n} / ${d}`);
  }
});

Deno.test("signal quality · project scale is a hint for small targets, tied to the company's own figure, never a rejection", () => {
  const s = (title: string, excerpt = "", company_name = "Bayer") => ({ company_name, title, evidence: [{ excerpt }] }) as unknown as Parameters<typeof scaleHint>[0];
  assertEquals(scaleHint(s("Bayer to Invest $2.2 Billion in New Site in Ohio"), { max: 200 }), "$2.2 billion");
  assertEquals(scaleHint(s("Bayer to Invest $2.2 Billion in New Site in Ohio"), { max: 5000 }), null, "a large target is unaffected");
  assertEquals(scaleHint(s("Bayer to Invest $2.2 Billion in New Site in Ohio"), null), null);
  const brunk = `Brunk Industries will invest $31.7 million and create 64 jobs. ${"The Governor welcomed the project and thanked local partners. ".repeat(5)}Since taking office the Administration has won over $41 billion in private investment.`;
  assertEquals(scaleHint(s("Creating Jobs in Armstrong County", brunk, "Brunk Industries"), { max: 200 }), null, "a statewide total is not the company's project");
});

const ctx = (max: number, declared: string[], categories: string[]): ResearchContext => ({ kind: "market", subject: null, offer: { product: null, category: null, value_prop: null, outcome: null }, pains: [],
  industries: ["Manufacturing"], segments: [], geographies: ["United States"], company_size: { min: 10, max }, goals: [], triggers: { declared, hiring: [], funding: [], technology: [], workflow_pain: [] },
  buyer_titles: [], tools: [], excluded_terms: [], roles: [], categories, facility_types: null, goal: null } as unknown as ResearchContext);

Deno.test("signal quality · a small-company target is searched with small-company wording, for every trigger", () => {
  const cats = ["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology"];
  const c = ctx(200, ["Hiring growth", "New funding", "Leadership changes", "Product launches", "Market expansion", "Technology adoption"], cats);
  const plan = deterministicResearchPlan(c);
  assertEquals([...new Set(plan.queries.map((q) => q.category))].sort(), [...cats].sort(), "every declared trigger is searched");
  for (const cat of cats) assert(plan.queries.some((q) => q.category === cat && /family-owned|to invest million/.test(q.query)), cat);
  for (const q of plan.queries) {
    assertFalse(/market expansion|hiring growth|technology adoption|new funding/i.test(q.query), `a label is not a search: ${q.query}`);
    assertEquals(queryProblem(q.query, c, plan.objectives.find((o) => o.id === q.objective_id)!), null, q.query);
  }
  assertEquals(new Set(plan.queries.map((q) => q.query)).size, plan.queries.length, "no search is paid for twice");
  // Large targets keep the general wording, and the customer's own phrase is never replaced.
  assertFalse(deterministicResearchPlan(ctx(5000, ["Market expansion"], ["expansion"])).queries.some((q) => /family-owned/.test(q.query)));
  assert(deterministicResearchPlan(ctx(200, ["opens second machine shop"], ["expansion"])).queries.some((q) => /machine shop/i.test(q.query)));
});

Deno.test("signal quality · benchmark floor: recorded hits never regress", async () => {
  const r = await replayHits(new URL("../../../../", import.meta.url).pathname);
  assertEquals(r.wrongNames, [], "no wrong company name");
  assert(r.recall.found >= 20, `found ${r.recall.found}/${r.recall.of}`);
  assertEquals(r.recallSmall.found, r.recallSmall.of, "every small company behind an openable link");
  assert(r.withWebsite >= 5);
  const h = await hostedScorecard();
  assertEquals([h.signals, h.useful, h.wrongName, h.websiteStored], [25, 5, 5, 1], "the hosted record is history: it does not change");
});

// Headline SHAPES that the first independent holdout exposed (companies below are invented).
const as = (category: string, title: string) => {
  const x = extract({ url: "https://news.example.org/a", title, description: "", published_at: "2026-12-01" }, S, category as "expansion");
  const o = x.observations[0];
  return o && o.identity?.status !== "unresolved" ? o.company_name : null;
};
Deno.test("signal quality · an infinitive or a place is never the company", () => {
  assertEquals(as("expansion", "Ohio Firm Investing $17 Million to Boost Output, Will Add 21 New Jobs at Plant"), null);
  assertEquals(as("hiring", "Borel Tooling continues to grow in Cedar Park, hires 200 workers"), "Borel Tooling");
});
Deno.test("signal quality · a person named to a post at a company yields the company, never the person", () => {
  assertEquals(as("leadership_change", "Jörg Bauer Named New President of Halden Pumps"), "Halden Pumps");
  assertEquals(as("leadership_change", "Ana Ruiz Named CEO"), null);
  assertEquals(as("leadership_change", "Halden Pumps Names New President"), "Halden Pumps");
});
Deno.test("signal quality · 'completes … expansion' is an event only with a stated place", () => {
  assertEquals(as("expansion", "Borel & Sons completes Utah expansion"), "Borel & Sons");
  assertEquals(as("expansion", "Borel & Sons completes brand expansion"), null);
});

// From the second holdout's WRONG names (fixed after it was measured; its recorded result stays 4 of 20).
Deno.test("signal quality · a home town or a bare legal form is never part of the name", () => {
  assertEquals(as("leadership_change", "Dayton's Borelworks names new president"), null, "home town or brand: the page decides");
  assertEquals(as("leadership_change", "Kevin's Natural Foods names new president"), "Kevin's Natural Foods");
  assertEquals(as("leadership_change", "Halden GmbH + Co. KG names new CEO"), null);
});
Deno.test("signal quality · an investor is not the company that raised the money", () => {
  assertEquals(as("funding", "Borel Tooling announces equity investment by Halden Capital Partners"), "Borel Tooling");
  assertEquals(as("funding", "Halden Equity Partners Closes Fund III at $548 Million"), null);
  assertEquals(as("funding", "Dayton's Borelworks announces equity investment by Halden Capital Partners"), null);
});
