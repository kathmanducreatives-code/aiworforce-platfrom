// D1 stage 1c (2026-12-19): a 10–200-employee manufacturing plan searched "manufacturer announces new
// manufacturing plant United States" and got Lockheed, J&J, Eaton. A small target now leads with the
// phrasings small manufacturers' expansions are reported under. Offline, $0.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { planQueries, smallTarget } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { watchFromPlan, type PlanRow } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";

const NOW = new Date("2026-12-19T12:00:00Z");
// Plan 613fe2de's target as stored on Brain TEST (the fields planning reads).
const plan = (company_size: unknown, max_searches = 2): PlanRow => ({
  id: "613fe2de", workspace_id: "ws", kind: "icp", status: "approved", title: "Monitor United States manufacturing with 10–200 employees",
  signal_categories: ["expansion"],
  target: { industries: ["manufacturing"], locations: ["United States"], company_size,
    scope: { facility_types: ["plant"], mixed_use_policy: "manufacturing_confirmed", max_searches, max_source_reads: 6 } },
});
const queriesFor = (p: PlanRow) => {
  const w = watchFromPlan(p);
  assert(w.ok);
  return planQueries(w.watch, collectContext(null, NOW, w.watch)).map((x) => x.query);
};

Deno.test("D1 small target · the 10–200 plan's two searches are the small-manufacturer phrasings", () => {
  assertEquals(queriesFor(plan({ min: 10, max: 200 })), [
    "manufacturer to invest million create jobs new facility economic development United States",
    "family-owned OR privately held manufacturer expands plant adds jobs United States",
  ]);
});

Deno.test("D1 small target · the small phrasings replace the generic ones: the query count (the plan's approved bound) never grows", () => {
  for (const ms of [2, 12]) {
    const small = queriesFor(plan({ min: 10, max: 200 }, ms));
    const generic = queriesFor(plan(null, ms));
    assertEquals(small.length, generic.length, `same count at max_searches ${ms}`);
    assert(small.every((q) => !/distribution|warehouse/i.test(q)));
  }
  // Without any max_searches (the stored plan has none) the count is still V2.2's.
  const noCap = (sz: unknown) => { const p = plan(sz); delete (p.target.scope as Record<string, unknown>).max_searches; return queriesFor(p); };
  assertEquals(noCap({ min: 10, max: 200 }).length, noCap(null).length);
  assertEquals(noCap({ min: 10, max: 200 }).length, 2);
});

Deno.test("D1 small target · large or unsized targets keep the V2.2 plan unchanged", () => {
  const v22 = ["manufacturer announces new manufacturing plant United States", "manufacturer expands production capacity new facility jobs United States"];
  assertEquals(queriesFor(plan(null)), v22);
  assertEquals(queriesFor(plan({ min: 1000, max: 50000 })), v22);
  assertEquals(queriesFor(plan({ min: 200, max: null })), v22);
  assert(smallTarget({ industries: [], geographies: [], year: 2026, company_size: { min: null, max: 500 } }));
  assert(!smallTarget({ industries: [], geographies: [], year: 2026, company_size: { min: 10, max: 501 } }));
});
