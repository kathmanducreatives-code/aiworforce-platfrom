// EXCLUSION SEMANTICS AND PRESENTATION (2026-12-18) — hosted acceptance of 0b8a6d75.
//
//   T1     "distribution-only expansions" was stored as an excluded INDUSTRY as well as a facility exclusion.
//   T2/T3  hiring and technology were persisted as excluded categories; the plan did not say so plainly.
//   ATLAS  one exclusion showed twice on the card (two sources / two letter cases).
//   ORION  "This needs more than one agent" for a single ATLAS step.
//   Card   an undeployed execution service summarised as "blocked by a provider"; "Estimated $0.000" while a
//          required step had no price.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { exclusionKind, mergeInstructions, readMonitoringInstructions } from "../../../../supabase/functions/_shared/monitoringInstructions.ts";
import { buildMonitoringPlan, renderMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { criteriaSections, type MissionCriterion } from "../../../../supabase/functions/_shared/missionCriteria.ts";
import { decideWorkforce, type RouteContext } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { createMission, deriveMission, EMPTY_FACTS, estimateText, missionLead, renderMission } from "../../../../supabase/functions/_shared/workforce/mission.ts";
import { estimateLine, type EstimateView as WorkforceMissionView } from "../../../../src/components/chat/workspace/plan/missionEstimate.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import { reading, type P } from "../../_helpers/workforceReading.ts";

const MFG: Array<[string, unknown]> = [["industry", ["Manufacturing"]], ["geography", ["United States"]]];
const READY = { lisa: true, jobs: false, fixture_mode: false };
const TARGETING = { industries: ["Manufacturing"], locations: ["United States"], excluded_industries: ["Consumer retail"], job_titles: [] } as never;

// ══ T1: what an exclusion excludes ═════════════════════════════════════════════════════════════
Deno.test("exclusion kind: a kind of SITE is a facility exclusion whatever kind the reading gave it; industries stay industries", () => {
  assertEquals(exclusionKind({ kind: "industry", value: "distribution-only expansions" }), "facility");
  assertEquals(exclusionKind({ kind: "industry", value: "warehouse-only" }), "facility");
  assertEquals(exclusionKind({ kind: "other", value: "pure warehouse sites" }), "facility");
  assertEquals(exclusionKind({ kind: "industry", value: "distribution companies" }), "industry");
  assertEquals(exclusionKind({ kind: "industry", value: "Consumer retail" }), "industry");
  assertEquals(exclusionKind({ kind: "industry", value: "logistics" }), "industry", "a bare sector word is an industry");
  assertEquals(exclusionKind({ kind: "event", value: "hiring" }), "event");
});

const T1 = "Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days, excluding warehouse-only and distribution-only expansions.";
function t1Plan(kind: string, viaFilter = false) {
  const r = reading(T1, [{ objective: "monitor", entity: "company", events: ["expansion"], filters: viaFilter ? [...MFG, ["industry", ["distribution-only expansions"]]] : MFG }]);
  if (viaFilter) (r.parts[0].subject.filters![2] as { op: string }).op = "not";
  else r.parts[0].constraints = { exclusions: [{ kind: kind as never, value: "warehouse-only" }, { kind: kind as never, value: "distribution-only expansions" }] };
  return buildMonitoringPlan({ request: r, message: T1, targeting: TARGETING, readiness: READY });
}
for (const [label, kind, viaFilter] of [["kind industry", "industry", false], ["kind facility", "facility", false], ["an industry NOT filter", "industry", true]] as const) {
  Deno.test(`T1 (${label}): distribution-only expansions are a facility exclusion, never an excluded industry, shown once`, () => {
    const p = t1Plan(kind, viaFilter);
    assert(p.ok);
    const ex = p.plan.constraints.respects_exclusions.map((x) => x.toLowerCase());
    assertFalse(ex.some((x) => x.includes("distribution") || x.includes("warehouse")), `excluded industries: ${ex.join(", ")}`);
    assert(ex.includes("consumer retail"), "the Brain's industry exclusion is kept");
    assert((p.plan.scope?.excluded_facility_types ?? []).includes("distribution_center"));
    const text = renderMonitoringPlan(p.plan);
    assertFalse(/Excludes \(Company Brain and request industries\):[^\n]*distribution/i.test(text), text);
    assertStringIncludes(text, "not warehouse / distribution sites");
  });
}

Deno.test("mergeInstructions keeps a genuine industry exclusion as an industry", () => {
  const m = mergeInstructions(readMonitoringInstructions("Watch US manufacturers, but not distribution companies."),
    { exclusions: [{ kind: "industry", value: "distribution companies" }] }, []);
  assertEquals(m.other_exclusions, [{ kind: "industry", value: "distribution companies" }]);
});

// ══ T2/T3: excluded categories are shown as not watched ════════════════════════════════════════
const T2 = "Create a one-time LISA monitoring draft. Expansion ONLY. Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days. Exclude technology adoption and hiring. Exclude warehouse-only and distribution-only expansions. Include mixed-use facilities only if manufacturing activity is explicitly confirmed. Maximum 3 searches and 6 source reads. LISA-only task. One-time draft without execution.";
const T3 = "Track plant openings by US manufacturers with 10 to 200 staff over the past quarter. Leave recruiting and new software rollouts out of it, and anything that is purely a warehouse. Keep it to three lookups and half a dozen page reads.";
for (const [name, msg] of [["T2", T2], ["T3", T3]] as const) {
  Deno.test(`${name}: the excluded categories hiring and technology are listed as not watched, because the user excluded them`, () => {
    const r = reading(msg, [{ objective: "monitor", entity: "company", events: ["expansion"], filters: MFG }]);
    r.parts[0].constraints = { exclusions: [{ kind: "event", event: "hiring", value: name === "T2" ? "hiring" : "recruiting" } as never,
      { kind: "event", event: "technology", value: name === "T2" ? "technology adoption" : "new software rollouts" } as never] };
    const p = buildMonitoringPlan({ request: r, message: msg, targeting: TARGETING, readiness: READY });
    assert(p.ok);
    assertEquals([...(p.plan.scope?.excluded_categories ?? [])].sort(), ["hiring", "technology"]);
    const text = renderMonitoringPlan(p.plan);
    assertStringIncludes(text, "- Watching for: Expansion");
    const line = text.split("\n").find((l) => l.startsWith("- Not watched:")) ?? "";
    assertStringIncludes(line, "Hiring (you excluded it)");
    assertStringIncludes(line, "Technology adoption (you excluded it)");
  });
}

// ══ ATLAS: one line per exclusion ══════════════════════════════════════════════════════════════
const crit = (label: string, source: MissionCriterion["source"]): MissionCriterion => ({ id: label + source, kind: "hard", dimension: "exclusion" as never,
  value: null, label, source, user_phrase: "", rationale: "", status: "ok" } as MissionCriterion);
Deno.test("ATLAS card: the same exclusion from two sources or in two cases is one line, attributed to the user when they said it", () => {
  const s = criteriaSections({ criteria: [crit("Excluding: Consumer retail", "company_brain"), crit("Excluding: consumer retail", "user_explicit"),
    crit("Excluding: Crypto, consumer retail", "company_brain"), crit("Excluding: Consumer retail, crypto", "company_brain")] } as never);
  assertEquals(s.hard.length, 2, s.hard.join(" | "));
  assert(s.hard[0].startsWith("Excluding: consumer retail · ") && !s.hard[0].includes("Company Brain"), s.hard[0]);
});

// ══ Missions: one-agent wording, blocked reasons, estimate ═════════════════════════════════════
const PERSONAS = ["VP Operations", "Plant Manager"];
function mission(msg: string, parts: P[]) {
  const r: RequestV1 = reading(msg, parts);
  const ctx: RouteContext = { addressed: null, panelMode: null, directives: readDirectives(msg), buyerPersonas: PERSONAS };
  const d = decideWorkforce(r, ctx);
  assert(d.kind === "mission", d.kind);
  return deriveMission(createMission({ mission_id: "m", workspace_id: "w", conversation_id: "c", created_at: "2026-12-18T00:00:00Z",
    request: r, tasks: d.tasks, addressed: null, directives: readDirectives(msg) }), EMPTY_FACTS);
}
Deno.test("a single ATLAS decision-maker step is never introduced as needing more than one agent", () => {
  const m = mission("Find the decision-makers at our saved leads.", [{ objective: "research", entity: "person", refs: [["saved_set", "our saved leads", "all"]] }]);
  assertEquals(m.tasks.map((t) => t.agent), ["atlas"]);
  const lead = missionLead(m);
  assertFalse(/more than one agent/i.test(lead), lead);
  assertStringIncludes(lead, "one ATLAS task");
  assertStringIncludes(missionLead({ tasks: [{ agent: "lisa" }, { agent: "atlas" }] as never }), "more than one agent");
});

const T6 = "Find US manufacturing companies expanding their production facilities using LISA, then use ATLAS to verify the companies and identify relevant decision-makers. Finally, have ORION recommend which opportunities deserve our attention. Prepare the complete workforce mission for approval without executing it.";
const T6_PARTS: P[] = [
  { objective: "source", entity: "company", events: ["expansion"], filters: MFG },
  { objective: "research", entity: "company", refs: [["prior_result", "the companies", "all"]], deps: ["p1"] },
  { objective: "research", entity: "person", refs: [["prior_result", "the companies", "all"]], deps: ["p2"] },
  { objective: "converse", entity: "company", shape: "answer", deps: ["p2", "p3"] },
];
Deno.test("T6: an undeployed service is named as such (not a missing provider); the estimate names the unpriced steps instead of $0", () => {
  const m = mission(T6, T6_PARTS);
  assertEquals(m.tasks.length, 5);
  const dm = m.tasks.find((t) => t.capability === "decision_maker_discovery")!;
  assertEquals(dm.status, "blocked");
  assertStringIncludes(m.result ?? "", "not deployed on this workspace");
  assertFalse(/blocked by a provider/i.test(m.result ?? ""), m.result ?? "");
  // Priced: verification $0.25. Unpriced but paid: LISA's scan (no plan yet), identity resolution, decision-makers.
  assertEquals(m.estimate?.known_usd, 0.25);
  const unpricedCaps = m.estimate!.unpriced_task_ids.map((id) => m.tasks.find((t) => t.id === id)!.capability);
  assert(unpricedCaps.includes("decision_maker_discovery"), unpricedCaps.join(", "));
  assertFalse(unpricedCaps.includes("opportunity_evaluation"), "ORION's evaluation is free");
  const text = estimateText(m);
  assertStringIncludes(text, "$0.25 for the priced steps, plus step");
  assertStringIncludes(renderMission(m), text);
  const card = estimateLine(m as unknown as WorkforceMissionView, 0.25);
  assertStringIncludes(card, "not priced yet");
  assertFalse(card.includes("$0.000"));
});

Deno.test("estimate: only unpriced paid steps → 'not priced yet', never $0.000; no paid step → $0", () => {
  const dmOnly = mission("Find the decision-makers at our saved leads.", [{ objective: "research", entity: "person", refs: [["saved_set", "our saved leads", "all"]] }]);
  assertEquals(dmOnly.estimate, { known_usd: 0, unpriced_task_ids: [dmOnly.tasks[0].id] });
  assertEquals(estimateText(dmOnly), "Estimated: not priced yet (step 1).");
  const line = estimateLine(dmOnly as unknown as WorkforceMissionView, 0);
  assertEquals(line, "Estimated: not priced yet (step 1)");
  // An older stored mission without `estimate`: an unpriced step shows "—", never $0.000.
  const legacy = { ...dmOnly, estimate: undefined } as unknown as WorkforceMissionView;
  assertEquals(estimateLine(legacy, 0), "Estimated —");
});
