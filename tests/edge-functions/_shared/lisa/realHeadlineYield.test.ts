// Regression: the first real Northwind LISA scan (Firecrawl, US manufacturing/distribution,
// expansion + funding) stored 0 events. Real news titles are Title Case ("Acme Foods Opens
// New $50 Million Plant in Ohio"), use "to invest", carry wire datelines, or end names in
// "Corp." — all of which the old case-sensitive subject regex dropped as `no_company`.
// These cases pin the fix, keep genuine non-events dropped, and pin the run diagnostics.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { companyFromHeadline, extract } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { FUNNEL_SAMPLE_MAX, runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import type { LisaCategory, SearchHit, WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { brainFrom, memoryStore } from "./lisaFixtures.ts";

const NOW = new Date("2026-12-03T12:00:00Z");
const market = (categories: LisaCategory[]): WatchSubject => ({ kind: "market", domain: null, name: "ICP: Manufacturing", origin: "icp",
  categories, cadence_minutes: 10080, scope: { industries: ["Manufacturing", "Distribution"], geographies: ["United States"] } });
const hit = (title: string, description = "", url = `https://news.example/${encodeURIComponent(title).slice(0, 40)}`): SearchHit =>
  ({ url, title, description, published_at: "2026-11-25", kind: "news" });
// V2.2: a hit with no usable name is kept as an UNRESOLVED candidate (for source reading), never as a company.
const company = (h: SearchHit, c: LisaCategory) => {
  const o = extract(h, market([c]), c).observations[0];
  return o && o.identity?.status !== "unresolved" ? o.company_name : null;
};

Deno.test("yield · Title Case expansion headline names the company", () => {
  assertEquals(company(hit("Acme Foods Opens New $50 Million Plant in Ohio", "The plant will employ 120 people."), "expansion"), "Acme Foods");
});

Deno.test("yield · 'to invest' and 'Breaks Ground' headlines; names ending in Corp.", () => {
  assertEquals(companyFromHeadline("Midwest Fasteners to Invest $12 Million in Indiana Expansion"), "Midwest Fasteners");
  assertEquals(companyFromHeadline("Precision Castparts Corp. Breaks Ground on New Facility in Texas"), "Precision Castparts");
});

Deno.test("yield · wire datelines in the snippet are stripped before naming the company", () => {
  assertEquals(company(hit("New distribution center coming to Fort Wayne",
    "FORT WAYNE, Ind. — Midwest Fasteners plans a new 200,000-square-foot distribution center in Fort Wayne."), "expansion"), "Midwest Fasteners");
  assertEquals(company(hit("Packaging firm expands",
    "CHICAGO, Dec. 2, 2026 /PRNewswire/ -- Lakeshore Packaging today announced it will open a new plant in Illinois."), "expansion"), "Lakeshore Packaging");
});

Deno.test("yield · Title Case funding headline", () => {
  assertEquals(company(hit("RoboWeld Raises $15 Million Series B to Scale Manufacturing", "RoboWeld raised $15 million."), "funding"), "RoboWeld");
});

Deno.test("yield · non-events and descriptions are NOT turned into companies", () => {
  assertEquals(company(hit("10 Manufacturing Trends to Watch in 2027", "Industry experts weigh in."), "expansion"), null);
  assertEquals(company(hit("Manufacturing Output Rises in November", "Factory activity grew."), "expansion"), null);
  assertEquals(company(hit("Investors Raise $500 Million Fund for Industrial Tech", "A new fund."), "funding"), null);
  assertEquals(companyFromHeadline("Family-Owned Plastics Maker Opens Ohio Plant"), null, "a description is not a name");
});

Deno.test("yield · diagnostics: exact queries, raw hit counts and a bounded funnel sample are recorded", async () => {
  const hits = [
    hit("Acme Foods Opens New $50 Million Plant in Ohio", "Acme Foods opened a new plant."),
    hit("10 Manufacturing Trends to Watch in 2027", "Industry experts weigh in."),
  ];
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion"]), brain: brainFrom(), store: memoryStore(),
    source: fixtureSource(() => ({ hits, error: null, credits: 2 })), budget: countingBudget(30), now: NOW, method: "lisa_v2_on_demand" });
  const q = r.counts.queries!;
  assert(q.length >= 1);
  assertEquals(q.every((x) => typeof x.q === "string" && x.q.length > 0 && x.hits === 2), true);
  const f = r.counts.funnel!;
  assert(f.length <= FUNNEL_SAMPLE_MAX);
  assertEquals(f[0].outcome, "observation"); assertEquals(f[0].company, "Acme Foods");
  // V2.2: a missing name no longer rejects a hit on its own; this one is dropped because it is not an event.
  assertEquals(f[1].outcome, "not_an_event"); assertEquals(f[1].company, null);
  assert(r.counts.events >= 1, "the real-style headline now produces an event");
});

Deno.test("yield · a provider error is recorded per query and never reported as 'empty'", async () => {
  const r = await runPass({ workspace_id: "ws", subject: market(["expansion"]), brain: brainFrom(), store: memoryStore(),
    source: fixtureSource(() => ({ hits: [], error: "http_502", credits: 0 })), budget: countingBudget(30), now: NOW, method: "lisa_v2_on_demand" });
  assertEquals(r.counts.queries![0].error, "http_502");
  assert(r.status !== "empty");
});
