// UNIFIED LISA RESEARCH PLANNING — acceptance (2026-12-25). OFFLINE, $0: synthetic Brains, goals,
// model replies and search results; no Firecrawl, no model, no network.
//
// One canonical planner (lisa-research-1). The Brain's goals are one more objective source, read at
// DRAFT time only (AGENTORY_LISA_GOAL_RESEARCH, off); W5's scan-time rewriting is retired. Six
// materially different businesses go through the same source code. Proves: the goal narrows only
// inside the Brain, the plan's own words win, the count is unchanged, the run executes the stored
// queries exactly, legacy plans run their templates byte-for-byte, and the model cannot drop a goal.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { radarTargeting } from "../../../../supabase/functions/_shared/radarScanPlanner.ts";
import { compileCompanyBrainContext } from "../../../../supabase/functions/_shared/companyBrainCompiler.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext, runPass } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { watchFromPlan, type PlanRow } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { countingBudget, fixtureSource } from "../../../../supabase/functions/_shared/lisa/providers.ts";
import {
  GOAL_RESEARCH_FLAG, goalInputsFromProfile, goalResearchEnabled, goalScopeFor, queryProblem, refineResearchPlan, researchContextFromBrain,
  triggerCategories, triggerCategory, type ResearchGenerate, type ResearchPlanV1,
} from "../../../../supabase/functions/_shared/lisa/researchPlan.ts";
import { triggerTypesIn } from "../../../../supabase/functions/_shared/brainStrategy/concepts.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import { memoryStore } from "./lisaFixtures.ts";
import { DOCK_HITS, MIDWEST, UNIFIED, type UnifiedScenario } from "./unifiedResearchScenarios.ts";

const NOW = new Date("2026-12-25T12:00:00Z");
const READY = { lisa: true, jobs: false, fixture_mode: false, source_reading: false };
const request = (s: { message: string; asks: UnifiedScenario["asks"] }) => ({ version: "request-v1", utterance: s.message, objective: "monitor", ambiguity: [], provenance: {}, confidence: 1,
  authority: { may_spend: false, max_cost_units: null, requires_confirmation: true },
  parts: [{ id: "p1", objective: "monitor", subject: { entity: "signal", references: [], filters: [] },
    requirements: s.asks.map((a) => ({ event: a.event, subject: "company", phrase: a.phrase })), output: { shape: "events", count: null }, depends_on: [] }] } as unknown as RequestV1);

/** Draft as pilot-chat does: the goal source only when the flag is on. */
function draft(s: { key: string; profile: Record<string, unknown>; message: string; asks: UnifiedScenario["asks"] }, goalsOn: boolean) {
  const brain = compileCompanyBrainContext({ workspace_id: `ws-${s.key}`, profile: s.profile });
  const flag = (k: string) => k === GOAL_RESEARCH_FLAG && goalsOn ? "true" : undefined;
  const d = buildMonitoringPlan({ request: request(s), message: s.message, targeting: radarTargeting(brain), readiness: READY, brain,
    goals: goalResearchEnabled(flag) ? goalInputsFromProfile(s.profile) : null, now: NOW });
  assert(d.ok, `${s.key}: drafted (${!d.ok ? d.refusal : ""})`);
  return { brain, plan: d.plan, research: d.plan.scope!.research as ResearchPlanV1 };
}
const rowOf = (key: string, p: ReturnType<typeof draft>["plan"]): PlanRow => ({ id: `plan-${key}`, workspace_id: `ws-${key}`, kind: p.kind, status: "approved",
  title: p.title, target: p.scope ? { ...p.target, scope: p.scope } : p.target, signal_categories: p.signal_categories });
const byCat = (r: ResearchPlanV1, cat: string) => r.queries.filter((q) => q.category === cat).map((q) => q.query);

for (const s of UNIFIED) {
  Deno.test(`unified research · ${s.key} · the goal narrows only inside the Brain; same objectives, same count`, () => {
    const off = draft(s, false), on = draft(s, true);
    // SAME BOUND: the goal changes words, never how many searches are approved or what they cost.
    assertEquals(on.research.queries.length, off.research.queries.length, "drafted count unchanged");
    assertEquals(on.research.objectives.map((o) => o.id), off.research.objectives.map((o) => o.id), "same objectives");
    assertEquals(on.plan.estimated_usage, off.plan.estimated_usage, "same estimate");
    assertEquals(on.plan.signal_categories, off.plan.signal_categories);
    const g = on.research.goal_scope!;
    assert(g, "the goal source is recorded on the plan");
    assertEquals(g.applied, s.expect.applied);
    assertEquals([...g.categories].sort(), s.expect.narrowed.filter((c) => on.plan.signal_categories.includes(c as never)).sort(), `${s.key}: narrowed categories`);
    if (s.expect.link) assertEquals(g.link, s.expect.link);
    for (const lo of s.expect.left_out ?? []) assert(g.left_out.some((x) => x.what === lo.what && x.reason === lo.reason), JSON.stringify(g.left_out));
    for (const cat of on.plan.signal_categories) {
      const narrowed = g.categories.includes(cat as never);
      for (const q of byCat(on.research, cat)) {
        if (narrowed) for (const w of s.expect.narrowedWords) assertStringIncludes(q.toLowerCase(), w.toLowerCase(), `${s.key}: "${q}" keeps "${w}"`);
        if (s.expect.never) assertFalse(s.expect.never.test(q), `${s.key}: "${q}"`);
      }
      // Categories the goal does not link to keep the Brain's scope byte-for-byte.
      if (!narrowed) assertEquals(byCat(on.research, cat), byCat(off.research, cat), `${s.key}: ${cat} unchanged`);
    }
    // Every narrowed objective says so: its scope and the goal as a basis.
    for (const o of on.research.objectives.filter((x) => g.categories.includes(x.category) && g.applied)) {
      assertEquals(o.scope?.goal_id, g.goal_id);
      assert(o.basis.some((b) => b.field.startsWith("goals") && b.value === g.text));
    }
    for (const [cat, q] of Object.entries(s.expect.exact ?? {})) assertEquals(byCat(on.research, cat)[0], q, `${s.key}: ${cat}`);
    // Exclusions are never searched.
    const ex = [...(on.brain.disqualifiers.industries ?? [])].map((x) => x.toLowerCase());
    for (const q of on.research.queries) for (const e of ex) assertFalse(q.query.toLowerCase().includes(e), `excluded ${e} in "${q.query}"`);
  });

  Deno.test(`unified research · ${s.key} · flag off = the plan drafted exactly as before (no goal source)`, () => {
    const off = draft(s, false);
    assertEquals(off.research.goal_scope, undefined);
    assert(off.research.objectives.every((o) => !o.scope));
    // Byte-identical to drafting with no goals argument at all (the pre-unification call).
    const brain = compileCompanyBrainContext({ workspace_id: `ws-${s.key}`, profile: s.profile });
    const legacyCall = buildMonitoringPlan({ request: request(s), message: s.message, targeting: radarTargeting(brain), readiness: READY, brain });
    assert(legacyCall.ok);
    assertEquals(JSON.stringify(legacyCall.plan), JSON.stringify(off.plan));
  });

  Deno.test(`unified research · ${s.key} · the run searches exactly the stored queries (never rewritten at execution)`, async () => {
    const { plan, research } = draft(s, true);
    const row = rowOf(s.key, plan);
    const w = watchFromPlan(JSON.parse(JSON.stringify(row)));
    assert(w.ok);
    const planned = planQueries(w.watch, collectContext(null, NOW, w.watch)).map((x) => x.query);
    assertEquals(planned, research.queries.map((q) => q.query), "run plan == approved stored plan");
    // A different day, and a Brain whose goals changed since: the stored queries still run unchanged.
    const later = planQueries(w.watch, collectContext(null, new Date("2027-02-01T00:00:00Z"), w.watch)).map((x) => x.query);
    assertEquals(later, planned, "no rotation, no re-drafting at run time");
    const sent: string[] = [];
    await runPass({ workspace_id: row.workspace_id, subject: w.watch, brain: null, store: memoryStore(), source: fixtureSource((q) => { sent.push(q); return { hits: [], error: null, credits: 0 }; }),
      budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand" });
    assertEquals(sent, planned, "nothing outside the approved plan was sent");
    for (const q of planQueries(w.watch, collectContext(null, NOW, w.watch))) assertFalse("focus" in q, "no scan-time focus");
  });
}

Deno.test("unified research · the plan's own words win: a request that names its market keeps it; the goal is recorded as left out", () => {
  const s = UNIFIED[0];
  // "Texas" is not mapped to a location by the request reader; it is still the user's word, so it wins.
  const precedence = { ...s, key: "dock-precedence", message: "Watch US manufacturing companies in Texas for expansion, hiring and funding news" };
  const on = draft(precedence, true), off = draft(precedence, false);
  assertEquals(on.research.queries.map((q) => q.query), off.research.queries.map((q) => q.query), "nothing replaced");
  assertFalse(on.research.queries.some((q) => /midwest|logistics/i.test(q.query)));
  const g = on.research.goal_scope!;
  assertFalse(g.applied);
  assert(g.left_out.some((x) => x.what === "place" && x.reason === "plan_states_it"), JSON.stringify(g.left_out));
  assert(g.left_out.some((x) => x.what === "industry" && x.reason === "plan_states_it"), JSON.stringify(g.left_out));
});

Deno.test("unified research · goalScopeFor: never wider, never excluded, soonest goal first, content goals ignored", () => {
  const base = { categories: ["expansion", "hiring"] as never, declared: ["Opening a new warehouse"], excluded_terms: ["Cryptocurrency"],
    brain: { industries: ["Logistics", "Manufacturing"], geographies: ["United States"] }, stated: { industries: false, geographies: false }, now: NOW };
  // Soonest deadline wins; a content goal and a hiring-our-team goal are not research goals.
  const g = goalScopeFor([
    { text: "Grow brand awareness with weekly posts", source: "profile goals.content" },
    { text: "Win manufacturing customers in Ohio by June", source: "profile goals.gtm" },
    { text: "Win logistics customers in the Midwest by March", source: "profile goals.sales" },
  ], base)!;
  assertEquals([g.place, g.segment], ["Midwest", "Logistics"]);
  // Excluded industry: never a segment, even when the Brain would otherwise contain it.
  const ex = goalScopeFor([{ text: "Win retail chains in Ohio by March", source: "g" }],
    { ...base, excluded_terms: ["Retail"], brain: { ...base.brain, industries: ["Retail", "Logistics"] } })!;
  assertEquals(ex.segment, null);
  assert(ex.left_out.some((x) => x.what === "industry" && x.reason === "excluded"), JSON.stringify(ex.left_out));
  assertEquals(ex.place, "Ohio", "the place inside the Brain still narrows");
  // An industry the Brain does not search: recorded, not searched.
  const wider = goalScopeFor([{ text: "Win restaurant groups in Ohio by March", source: "g" }], base)!;
  assertEquals(wider.segment, null);
  assert(wider.left_out.some((x) => x.what === "industry" && x.reason === "outside_brain_scope"), JSON.stringify(wider.left_out));
  // Outside the Brain's geography: recorded, not searched.
  const out = goalScopeFor([{ text: "Win logistics customers in Canada", source: "g" }], base)!;
  assertEquals(out.place, null);
  assert(out.left_out.some((x) => x.what === "place" && x.reason === "outside_brain_scope"));
  // No goals, or goals without a target: no goal source.
  assertEquals(goalScopeFor([], base), null);
  assertEquals(goalScopeFor([{ text: "Be the best", source: "g" }], base), null);
  // Flag parsing.
  assertFalse(goalResearchEnabled(() => undefined));
  assertFalse(goalResearchEnabled(() => "maybe"));
  for (const v of ["true", "1", "on"]) assert(goalResearchEnabled(() => v));
  assertEquals(goalInputsFromProfile({ goals: { gtm: " Win X ", empty: "" }, founder: { first_help_goal: "Find Y" } }).map((x) => x.source), ["profile goals.gtm", "profile founder.first_help_goal"]);
});

Deno.test("unified research · the model may rephrase a goal-narrowed query but never drop its segment or place", async () => {
  const s = UNIFIED[0];
  const { brain, research } = draft(s, true);
  const exp = research.objectives.find((o) => o.category === "expansion")!;
  const hire = research.objectives.find((o) => o.category === "hiring")!;
  const ctx = researchContextFromBrain(brain, { kind: "market", categories: ["expansion", "hiring", "funding"], goal: research.goal_scope });
  assertEquals(queryProblem("third-party logistics firm opens new warehouse United States", ctx, exp), "goal_scope_dropped:place");
  assertEquals(queryProblem("manufacturer opens new distribution warehouse Midwest", ctx, exp), "goal_scope_dropped:segment");
  assertEquals(queryProblem("3PL logistics provider opens new warehouse Midwest", ctx, exp), null);
  const gen: ResearchGenerate = (input) => {
    const o = input.objectives.find((x) => x.id === exp.id)!;
    assertEquals(o.must_include, ["Logistics", "Midwest"], "the model is told what to keep");
    return Promise.resolve({ ok: true, model: "synthetic-planner", value: { queries: [
      { objective_id: exp.id, query: "logistics provider opening a new warehouse United States" },        // dropped the place
      { objective_id: hire.id, query: "manufacturer hiring warehouse jobs United States" },             // not narrowed: allowed
    ] } });
  };
  const refined = await refineResearchPlan(ctx, research, gen);
  assertEquals(refined.queries.length, research.queries.length, "never more queries");
  assertEquals(byCat(refined, "expansion"), byCat(research, "expansion"), "the goal-narrowed query stands");
  assert(refined.rejected.some((r) => r.reason === "goal_scope_dropped:place"));
  assertEquals(byCat(refined, "hiring"), ["manufacturer hiring warehouse jobs United States"]);
  assertEquals(refined.goal_scope, research.goal_scope, "the goal scope is kept with the plan");
});

Deno.test("unified research · a legacy plan (no research block) runs its templates byte-for-byte; no goal touches it", () => {
  const legacy = { id: "plan-legacy", workspace_id: "ws-legacy", kind: "icp", status: "approved", title: "Monitor United States Manufacturing",
    target: { label: "United States Manufacturing", industries: ["Manufacturing", "Logistics"], locations: ["United States"],
      scope: { industries: ["Manufacturing", "Logistics"], geographies: ["United States"], window_days: null, facility_types: null } },
    signal_categories: ["expansion", "hiring", "funding"] } as unknown as PlanRow;
  const w = watchFromPlan(legacy);
  assert(w.ok);
  assertEquals(w.watch.research, undefined);
  const q = planQueries(w.watch, collectContext(null, NOW, w.watch)).map((x) => x.query);
  // The reconciliation document's legacy column (§2): the same seven templates (here in the planner's order).
  assertEquals(q, [
    "Manufacturing company to hire new jobs expansion United States", "Logistics company to hire new jobs expansion United States",
    "Manufacturing company raises funding growth capital United States", "Logistics company raises funding growth capital United States",
    "manufacturer announces new manufacturing plant United States", "Logistics company announces new manufacturing plant United States",
    "manufacturer expands production capacity new facility jobs United States",
  ]);
});

Deno.test("unified research · R7 (offline, recorded responses): at the same drafted count, the goal plan's signals fall inside the goal", async () => {
  const s = UNIFIED[0];
  const measure = async (goalsOn: boolean) => {
    const { plan, research } = draft(s, goalsOn);
    const w = watchFromPlan(JSON.parse(JSON.stringify(rowOf(s.key, plan))));
    assert(w.ok);
    const store = memoryStore();
    const r = await runPass({ workspace_id: `ws-${s.key}`, subject: w.watch, brain: null, store, budget: countingBudget(50), now: NOW, method: "lisa_v2_on_demand",
      source: fixtureSource((q) => ({ hits: DOCK_HITS.filter((x) => x.when.test(q)).flatMap((x) => x.hits), error: null, credits: 0 })) });
    const names = r.signals.map((x) => `${x.company_name} | ${(x as unknown as { location?: string }).location ?? ""} | ${x.headline ?? ""}`);
    const inGoal = r.signals.filter((x) => MIDWEST.test(JSON.stringify(x)) && /logistic|freight|cartage|transfer/i.test(JSON.stringify(x)));
    return { searches: research.queries.length, kept: r.signals.length, inGoal: inGoal.length, names };
  };
  const off = await measure(false), on = await measure(true);
  assertEquals(on.searches, off.searches, "same drafted count");
  assert(off.kept > 0 && on.kept > 0, `kept off=${off.kept} on=${on.kept}`);
  const share = (m: { kept: number; inGoal: number }) => m.inGoal / m.kept;
  assert(share(on) > share(off), `goal share on=${share(on)} off=${share(off)}\n${off.names.join("\n")}\n--\n${on.names.join("\n")}`);
  if (Deno.env.get("R7_REPORT")) console.log(`R7 synthetic: off ${off.inGoal}/${off.kept}, on ${on.inGoal}/${on.kept}, searches ${on.searches}`);
});

Deno.test("unified research · R5 one LISA vocabulary: search planning reads triggers with LISA's classifier only", () => {
  // triggerCategories is the full reading; triggerCategory its first class (the planner's existing rule).
  for (const p of ["Opening a new warehouse", "Raises funding to expand", "Appointing a new CISO", "Switching core banking systems", "Hiring office managers", "Launching a new menu"]) {
    const all = triggerCategories(p), first = triggerCategory(p);
    assert(first === null || all.includes(first) || all.length === 0, p);
  }
  // Where the strategy concepts (ranking/explanation only) read differently, search planning does not use them.
  const src = Deno.readTextFileSync(new URL("../../../../supabase/functions/_shared/lisa/researchPlan.ts", import.meta.url));
  assertFalse(/triggerTypesIn/.test(src), "researchPlan.ts never reads the strategy trigger vocabulary");
  assertEquals(triggerTypesIn("Appointing a new CISO"), [], "known difference: concepts miss it, LISA reads leadership_change");
  assertEquals(triggerCategory("Appointing a new CISO"), "leadership_change");
});

Deno.test("unified research · W5's scan-time path is retired: no goal or focus reaches the collectors at run time", () => {
  const read = (p: string) => Deno.readTextFileSync(new URL(`../../../../supabase/functions/_shared/lisa/${p}`, import.meta.url));
  assertFalse(/focus/.test(read("collectors.ts")));
  assertFalse(/goalSearchFocus|goalResearch/.test(read("pipeline.ts")));
  let gone = false;
  try { read("goalResearch.ts"); } catch { gone = true; }
  assert(gone, "goalResearch.ts removed");
});
