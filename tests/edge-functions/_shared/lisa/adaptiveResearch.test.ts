// Priority 1 acceptance — LISA adaptive research planning (lisa-research-1). OFFLINE, $0:
// synthetic Company Brains, a synthetic planning-model generator and a synthetic search source.
// Five customers in unrelated markets go through the SAME source code: draft → (optional model
// refinement) → store → run → extract. Nothing here is evidence about real markets; it proves the
// planner adapts to the Brain, stays bounded, and never runs a query the user did not approve.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { radarTargeting } from "../../../../supabase/functions/_shared/radarScanPlanner.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext, runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { watchFromPlan, type PlanRow } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import { extract, siteRegex } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import {
  deterministicResearchPlan, queryProblem, refineResearchPlan, researchContextFromBrain, RESEARCH_PLAN_VERSION, storedResearch, triggerCategory,
  type ResearchGenerate, type ResearchPlanV1,
} from "../../../../supabase/functions/_shared/lisa/researchPlan.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import type { WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { compiled, type Scenario, SCENARIOS } from "./adaptiveResearchScenarios.ts";
import { memoryStore } from "./lisaFixtures.ts";

const NOW = new Date("2026-12-24T12:00:00Z");
const READY = { lisa: true, jobs: false, fixture_mode: false, source_reading: false };
const part = (asks: Scenario["asks"]) => ({ id: "p1", objective: "monitor", subject: { entity: "signal", references: [], filters: [] },
  requirements: asks.map((a) => ({ event: a.event, subject: "company", phrase: a.phrase })), output: { shape: "events", count: null }, depends_on: [] });
const request = (s: Scenario) => ({ version: "request-v1", utterance: s.message, objective: "monitor", ambiguity: [], provenance: {}, confidence: 1,
  authority: { may_spend: false, max_cost_units: null, requires_confirmation: true }, parts: [part(s.asks)] } as unknown as RequestV1);

function draft(s: Scenario) {
  const brain = compiled(s);
  const d = buildMonitoringPlan({ request: request(s), message: s.message, targeting: radarTargeting(brain), readiness: READY, brain });
  assert(d.ok, `${s.key}: plan drafted (${!d.ok ? d.refusal : ""})`);
  return { brain, plan: d.plan };
}
const rowOf = (s: Scenario, p: ReturnType<typeof draft>["plan"]): PlanRow => ({ id: `plan-${s.key}`, workspace_id: `ws-${s.key}`, kind: p.kind, status: "approved",
  title: p.title, target: p.scope ? { ...p.target, scope: p.scope } : p.target, signal_categories: p.signal_categories });
const generatorFor = (s: Scenario): ResearchGenerate => async (input) => {
  const reply = s.modelReply(input.objectives.map((o) => o.id));   // may throw: provider failure
  return { ok: true, value: reply, model: "synthetic-planner" };
};

for (const s of SCENARIOS) {
  Deno.test(`adaptive research · ${s.key} · drafted from the Company Brain, bounded and costed from the same plan`, () => {
    const { brain, plan } = draft(s);
    const r = plan.scope?.research as ResearchPlanV1;
    assert(r, "a research plan is stored with the draft");
    assertEquals(r.version, RESEARCH_PLAN_VERSION);
    assertEquals(r.basis, "brain_template");
    assert(r.queries.length > 0);
    assertEquals([...plan.signal_categories].sort(), [...s.categories].sort(), `${s.key}: the plan watches what was asked`);
    // The estimate is counted from exactly these queries (the bound the user approves).
    assertEquals(plan.estimated_usage.max_searches_per_scan, r.queries.length);
    const ctx = researchContextFromBrain(brain, { kind: "market", categories: plan.signal_categories, industries: (plan.target as { industries?: string[] }).industries,
      geographies: (plan.target as { locations?: string[] }).locations, facility_types: plan.scope?.facility_types ?? null });
    for (const q of r.queries) {
      assertFalse(s.foreign.test(q.query), `${s.key}: no other industry's vocabulary in "${q.query}"`);
      const o = r.objectives.find((x) => x.id === q.objective_id)!;
      assertEquals(queryProblem(q.query, ctx, o), null, `${s.key}: the drafted query "${q.query}" passes the same validation a model query must`);
      for (const ex of ctx.excluded_terms) assertFalse(q.query.toLowerCase().includes(ex.toLowerCase()), `excluded term ${ex}`);
    }
    // Every objective says which Brain field it came from; at least one is the customer's own trigger.
    for (const o of r.objectives) assert(o.basis.length && o.basis.every((b) => b.field && b.value), `${o.id} has a basis`);
    assert(r.objectives.some((o) => o.basis.some((b) => b.field === "buying_triggers.declared" || b.field.startsWith("plan."))), `${s.key}: uses the Brain's own triggers`);
    // Each watched category has at least one objective, and nothing outside them is searched.
    for (const q of r.queries) assert(plan.signal_categories.includes(q.category), q.category);
  });

  Deno.test(`adaptive research · ${s.key} · the synthetic model can only replace queries; bad proposals are refused with a reason`, async () => {
    const { brain, plan } = draft(s);
    const base = plan.scope!.research!;
    const ctx = researchContextFromBrain(brain, { kind: "market", categories: plan.signal_categories, industries: (plan.target as { industries?: string[] }).industries,
      geographies: (plan.target as { locations?: string[] }).locations, facility_types: plan.scope?.facility_types ?? null });
    const refined = await refineResearchPlan(ctx, base, generatorFor(s));
    assertEquals(refined.queries.length, base.queries.length, "never more queries than drafted");
    assertEquals(refined.queries.map((q) => q.objective_id), base.queries.map((q) => q.objective_id), "same objectives, same order");
    for (const q of refined.queries.filter((x) => x.source === "model")) assertEquals(queryProblem(q.query, ctx, refined.objectives.find((o) => o.id === q.objective_id)!), null);
    if (s.key === "restaurant-pos") {
      assertEquals(refined.basis, "brain_template", "model failure → the deterministic plan stands");
      assert(refined.rejected.some((x) => x.reason.startsWith("model_unavailable")));
    } else {
      assert(refined.queries.some((q) => q.source === "model"), `${s.key}: at least one domain-language rewrite accepted`);
      assert(refined.basis === "mixed" || refined.basis === "model");
      assertEquals(refined.model, "synthetic-planner");
    }
    const reasons = refined.rejected.map((x) => x.reason);
    if (s.key === "dental-software") {
      assert(reasons.includes("over_objective_bound") && reasons.includes("unknown_objective") && reasons.some((x) => x.startsWith("excluded_term:")), reasons.join());
    }
    if (s.key === "credit-union-security") assert(reasons.some((x) => x.startsWith("excluded_term:")) && reasons.includes("operator_or_url"), reasons.join());
    if (s.key === "hr-saas") assert(reasons.includes("not_anchored"), reasons.join());
  });

  Deno.test(`adaptive research · ${s.key} · the run searches exactly the stored queries and keeps this customer's events`, async () => {
    const { plan } = draft(s);
    const row = rowOf(s, plan);
    const w = watchFromPlan(JSON.parse(JSON.stringify(row)));   // as stored and read back
    assert(w.ok);
    const planned = planQueries(w.watch, collectContext(null, NOW, w.watch)).map((x) => x.query);
    assertEquals(planned, plan.scope!.research!.queries.map((q) => q.query), "run plan == approved research plan");
    const sent: string[] = [];
    const source = fixtureSource((q) => {
      sent.push(q);
      const h = s.hits.filter((x) => x.when.test(q)).map((x) => x.hit);
      return { hits: h, error: null, credits: 0 };
    });
    const r = await runPass({ workspace_id: row.workspace_id, subject: w.watch, brain: null, store: memoryStore(), source,
      budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
    assertEquals(sent, planned, "no query outside the approved plan was sent");
    const companies = r.signals.map((x) => x.company_name);
    assert(companies.includes(s.expectCompany), `${s.key}: kept "${s.expectCompany}" (status ${r.status}, dropped ${JSON.stringify(r.counts.dropped)})`);
  });
}

Deno.test("adaptive research · the extractor learns a site word only from the plan (a clinic opening is dropped without it, kept with it)", () => {
  const h = { title: "Smile Harbor Dental opens new dental clinic in Austin, Texas", description: "It will open a new dental clinic in Austin, Texas.", url: "https://localnews.example.test/a", published_at: "2026-12-10" };
  const base: WatchSubject = { kind: "market", domain: null, name: "ICP", origin: "icp", categories: ["expansion"], cadence_minutes: 0 };
  assertEquals(extract(h as never, base, "expansion").observations.length, 0, "legacy vocabulary: not an industrial site");
  assertEquals(extract(h as never, { ...base, site_terms: ["clinic"] }, "expansion").observations.length, 1);
  assert(siteRegex(["clinic"]).test("a new clinic") && !siteRegex(undefined).test("a new clinic"));
  assert(!siteRegex(["cl(inic"]).test("cl(inic"), "malformed terms are ignored, never compiled");
});

Deno.test("adaptive research · a plan drafted before lisa-research-1 runs its approved legacy queries unchanged", () => {
  const legacy: PlanRow = { id: "613fe2de", workspace_id: "ws", kind: "icp", status: "approved", title: "Monitor United States manufacturing with 10–200 employees",
    signal_categories: ["expansion"], target: { industries: ["manufacturing"], locations: ["United States"], company_size: { min: 10, max: 200 },
      scope: { facility_types: ["plant"], max_searches: 2 } } };
  const w = watchFromPlan(legacy);
  assert(w.ok && !w.watch.research);
  assertEquals(planQueries(w.watch, collectContext(null, NOW, w.watch)).map((x) => x.query), [
    "manufacturer to invest million create jobs new facility economic development United States",
    "family-owned OR privately held manufacturer expands plant adds jobs United States",
  ]);
  // Without a Brain the draft keeps the legacy planner too (no research block is invented).
  const s = SCENARIOS[4];
  const d = buildMonitoringPlan({ request: request(s), message: s.message, targeting: radarTargeting(compiled(s)), readiness: READY });
  assert(d.ok && !d.plan.scope?.research);
});

Deno.test("adaptive research · a stored research block is re-validated on read: foreign categories, junk and unknown versions are ignored", () => {
  assertEquals(storedResearch({ version: "lisa-research-0", queries: [{ category: "expansion", query: "x y z" }] }, ["expansion"]), null);
  const r = storedResearch({ version: RESEARCH_PLAN_VERSION, site_terms: ["clinic", "<script>"], queries: [
    { category: "expansion", query: "dental practices opening a new dental clinic United States" },
    { category: "funding", query: "not watched" },
    { category: "pricing", query: "an extension point" },
    { category: "expansion", query: "  " },
  ] }, ["expansion"]);
  assertEquals(r?.queries.map((q) => q.query), ["dental practices opening a new dental clinic United States"]);
  assertEquals(r?.site_terms, ["clinic"]);
  // The plan's own cap still narrows a stored plan at run time.
  const w: WatchSubject = { kind: "market", domain: null, name: "x", origin: "icp", categories: ["expansion", "hiring"], cadence_minutes: 0, limits: { max_searches: 1 },
    research: [{ category: "expansion", query: "a b c" }, { category: "hiring", query: "d e f" }] };
  assertEquals(planQueries(w, collectContext(null, NOW, w)).length, 1);
});

Deno.test("adaptive research · trigger classes come from the event's verb, not the industry", () => {
  const cases: Array<[string, string]> = [
    ["Opening a new dental clinic", "expansion"], ["New branch openings", "expansion"], ["Opening new restaurant locations", "expansion"],
    ["Raises funding to expand", "funding"], ["Raises Series A or Series B", "funding"], ["Core banking system conversion", "technology"],
    ["Switching practice management software", "technology"], ["Appointing a new CISO", "leadership_change"], ["Hiring office managers", "hiring"],
    ["Launches a new product line", "product_launch"], ["New production facility", "expansion"],
  ];
  for (const [t, cat] of cases) assertEquals(triggerCategory(t), cat, t);
});

Deno.test("adaptive research · the same five Brains produce five different plans from one code path", () => {
  const plans = SCENARIOS.map((s) => {
    const b = compiled(s);
    return deterministicResearchPlan(researchContextFromBrain(b, { kind: "market", categories: s.categories, facility_types: s.facility_types ?? null })).queries.map((q) => q.query).join("|");
  });
  assertEquals(new Set(plans).size, SCENARIOS.length);
});
