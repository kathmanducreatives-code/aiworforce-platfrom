// R3 (2026-12-19) — hosted R2 acceptance of db2eba1d on Brain TEST passed every SQL assertion, but two
// functional defects were found by inspection:
//   L6  "Find US manufacturing expansions, check which of those companies fit our ICP, and recommend the
//       three best to approach." — asks discover_new:p1, qualify:p2, evaluate_recommend:p3 (correct), but
//       the mission planned decision_maker_discovery for p2 and no company verification; "three" was lost.
//   L1  "Find US manufacturing expansion announcements …" — the plan's target became every Company Brain
//       industry (Manufacturing, Distribution, Field Services, Contracting) instead of manufacturing.
// Every reading below is a Chat Brain reading written compactly; no model, network or provider is used.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideWorkforce, type RouteContext, type TaskSpec } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { normalizeParts, type AskLike } from "../../../../supabase/functions/_shared/workforce/normalizeParts.ts";
import { createMission, deriveMission, EMPTY_FACTS, renderMission } from "../../../../supabase/functions/_shared/workforce/mission.ts";
import { checkMissionCompleteness } from "../../../../supabase/functions/_shared/workforce/missionCompleteness.ts";
import { asMonitorRequest, buildMonitoringPlan, renderMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import { reading, type P } from "../../_helpers/workforceReading.ts";
import { actualText, spendText } from "../../../../src/components/chat/workspace/plan/missionEstimate.ts";

const MFG: Array<[string, unknown]> = [["industry", ["Manufacturing"]], ["geography", ["United States"]]];
const PERSONAS = ["VP Operations", "Plant Manager"];
const ctxFor = (msg: string): RouteContext => ({ addressed: null, panelMode: null, directives: readDirectives(msg), buyerPersonas: PERSONAS });

function plan(msg: string, parts: P[], asks: AskLike[] | null) {
  const norm = normalizeParts(reading(msg, parts), asks);
  const d = decideWorkforce(norm.request, ctxFor(msg));
  return { request: norm.request, rewrites: norm.rewrites, d };
}
const capsOf = (ts: TaskSpec[]) => ts.map((t) => t.capability);
const byCap = (ts: TaskSpec[], c: string) => ts.find((t) => t.capability === c)!;
const ask = (kind: string, part_id: string | null): AskLike => ({ kind, part_id });

// ══ L6: company qualification is company verification, the count is kept ══════════════════════════
const L6 = "Find US manufacturing expansions, check which of those companies fit our ICP, and recommend the three best to approach.";
const L6_ASKS = [ask("discover_new", "p1"), ask("qualify", "p2"), ask("evaluate_recommend", "p3")];
const L6_DISC: P = { objective: "source", entity: "signal", events: ["expansion"], filters: MFG };
const L6_ORION: P = { objective: "converse", entity: "company", shape: "answer", count: 3, deps: ["p2"] };
const QUALIFY = (o: Partial<P> = {}): P => ({ objective: "research", entity: "company", refs: [["prior_result", "those companies", "all"]], deps: ["p1"], ...o });
const L6_READINGS: Record<string, P[]> = {
  // How the hosted reading produced decision-maker discovery: the qualify part shaped as people work.
  "qualify part on entity person": [L6_DISC, QUALIFY({ entity: "person" }), L6_ORION],
  "qualify part with a role filter (buyer personas read into it)": [L6_DISC, QUALIFY({ filters: [["role", ["VP Operations"]]] }), L6_ORION],
  "qualify part read correctly": [L6_DISC, QUALIFY(), L6_ORION],
};
const L6_EXPECTED = ["market_event_discovery", "identity_resolution", "company_verification", "opportunity_evaluation"];

for (const [name, parts] of Object.entries(L6_READINGS)) {
  Deno.test(`L6 (${name}): discovery → identity → company verification → ORION, top 3 kept, no decision-makers`, () => {
    for (let run = 0; run < 3; run++) {
      const { request, d, rewrites } = plan(L6, parts, L6_ASKS);
      assert(d.kind === "mission");
      assertEquals(capsOf(d.tasks), L6_EXPECTED);
      assertFalse(capsOf(d.tasks).includes("decision_maker_discovery"));
      // Dependencies: identity after discovery, verification after identity, ORION hard on discovery and
      // soft on the verification (proceeds on labelled unverified evidence if ATLAS is blocked).
      const [disc, idr, ver, orion] = d.tasks;
      assertEquals(idr.depends_on, [disc.id]);
      assertEquals(ver.depends_on, [idr.id]);
      assert(orion.depends_on.includes(disc.id) && orion.soft_depends_on.includes(ver.id), JSON.stringify(orion));
      // The requested output count is a constraint of ORION's step.
      assertEquals(orion.inputs?.count, 3);
      const check = checkMissionCompleteness(request, L6_ASKS, d.tasks);
      assert(check.checked && check.ok, JSON.stringify(check));
      if (name !== "qualify part read correctly") assertEquals(rewrites.map((r) => `${r.part}:${r.from}->${r.to}`), ["p2:person_work->company_work"]);
      else assertEquals(rewrites, []);
      // The card and chat text say the count; one verification allowance.
      const m = deriveMission(createMission({ mission_id: "m", workspace_id: "w", conversation_id: "c", created_at: "2026-12-19T00:00:00Z",
        request, tasks: d.tasks, addressed: null, directives: readDirectives(L6) }), EMPTY_FACTS);
      assertStringIncludes(m.tasks[3].next, "Recommends the 3 best, as asked.");
      assertEquals(m.tasks.filter((t) => t.capability === "company_verification").map((t) => t.spend.estimated_usd), [0.25]);
      assertStringIncludes(renderMission(m), "Recommends the 3 best");
    }
  });
}

Deno.test("L6 role words removed from a company part are kept in the trace, never silently dropped", () => {
  const { rewrites } = plan(L6, L6_READINGS["qualify part with a role filter (buyer personas read into it)"], L6_ASKS);
  assertEquals(rewrites, [{ part: "p2", from: "person_work", to: "company_work", why: "company_ask", dropped_roles: ["VP Operations"] }]);
});

// Paraphrases: the same structure in other words and counts.
const PARAPHRASES: Array<[string, P[], AskLike[], number]> = [
  ["Look for plant expansions by US manufacturers, see which ones match our ideal customer profile, then pick the top 5 to pursue.",
    [L6_DISC, QUALIFY({ entity: "person" }), { ...L6_ORION, count: 5 }], L6_ASKS, 5],
  ["Discover recent US factory expansions; qualify those companies against our ICP and give me your two strongest opportunities.",
    [L6_DISC, QUALIFY({ filters: [["role", ["decision-makers"]]] }), { ...L6_ORION, count: 2 }], L6_ASKS, 2],
  ["Find expanding US manufacturers, assess their fit with our ICP and rank the ten best.",
    [L6_DISC, QUALIFY({ entity: "person" }), { ...L6_ORION, count: 10 }], [ask("discover_new", "p1"), ask("assess_fit", "p2"), ask("evaluate_recommend", "p3")], 10],
];
for (const [msg, parts, asks, n] of PARAPHRASES) {
  Deno.test(`L6 paraphrase keeps company work and count ${n}: ${msg.slice(0, 60)}…`, () => {
    const { request, d } = plan(msg, parts, asks);
    assert(d.kind === "mission");
    assertEquals(capsOf(d.tasks), L6_EXPECTED);
    assertEquals(byCap(d.tasks, "opportunity_evaluation").inputs?.count, n);
    assert(checkMissionCompleteness(request, asks, d.tasks).ok);
  });
}

// ══ Negative controls: people work that WAS asked for is kept ══════════════════════════════════════
const M6 = "Find US manufacturing companies expanding their production facilities, verify the companies and identify the decision-makers, then recommend which to pursue.";
const M6_ASKS = [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p3"), ask("evaluate_recommend", "p4")];
const PEOPLE = (o: Partial<P> = {}): P => ({ objective: "research", entity: "person", filters: [["role", ["decision-makers"]]], refs: [["prior_result", "those companies", "all"]], deps: ["p2"], ...o });
Deno.test("control: an explicit decision-maker request still plans decision-maker discovery after verification", () => {
  const { request, d, rewrites } = plan(M6, [L6_DISC, QUALIFY(), PEOPLE(), { ...L6_ORION, count: null, deps: ["p2", "p3"] }], M6_ASKS);
  assert(d.kind === "mission");
  assertEquals(capsOf(d.tasks), ["market_event_discovery", "identity_resolution", "company_verification", "decision_maker_discovery", "opportunity_evaluation"]);
  assertEquals(rewrites, []);
  const dm = byCap(d.tasks, "decision_maker_discovery");
  assert(dm.depends_on.includes(byCap(d.tasks, "company_verification").id));
  assert(checkMissionCompleteness(request, M6_ASKS, d.tasks).ok);
});
Deno.test("control: a find_people ask on a part read as company work becomes people work", () => {
  const { d, rewrites } = plan(M6, [L6_DISC, QUALIFY(), PEOPLE({ entity: "company", filters: [] }), { ...L6_ORION, count: null, deps: ["p2", "p3"] }], M6_ASKS);
  assert(d.kind === "mission");
  assertEquals(rewrites.map((r) => `${r.part}:${r.to}`), ["p3:person_work"]);
  assert(capsOf(d.tasks).includes("decision_maker_discovery"));
  assert(capsOf(d.tasks).includes("company_verification"));
});
Deno.test("control: one part carrying both company and people asks is not rewritten (completeness reports the merge)", () => {
  const asks = [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p2"), ask("evaluate_recommend", "p3")];
  const { rewrites } = plan(M6, [L6_DISC, QUALIFY({ entity: "person" }), L6_ORION], asks);
  assertEquals(rewrites, []);
});
Deno.test("control: no ask inventory (older readings): nothing is rewritten and the validator does not judge", () => {
  const { request, d, rewrites } = plan(L6, L6_READINGS["qualify part on entity person"], null);
  assertEquals(rewrites, []);
  assert(d.kind === "mission");
  const check = checkMissionCompleteness(request, null, d.tasks);
  assertFalse(check.checked);
});

// ══ The mission validator on its own ═══════════════════════════════════════════════════════════════
const TASK = (id: string, capability: string, part_ids: string[], depends_on: string[] = [], o: Partial<TaskSpec> = {}): TaskSpec =>
  ({ id, agent: "atlas", capability: capability as never, title: capability, part_ids, depends_on, soft_depends_on: [], optional: false, ...o });
const L6_REQ: RequestV1 = reading(L6, L6_READINGS["qualify part read correctly"]);
Deno.test("validator: the hosted L6 mission (decision-makers for qualify:p2, no verification) is flagged", () => {
  const hosted = [TASK("t1", "market_event_discovery", ["p1"]), TASK("t2", "identity_resolution", ["p2"], ["t1"]),
    TASK("t3", "decision_maker_discovery", ["p2"], ["t2"]), TASK("t4", "opportunity_evaluation", ["p3"], ["t1"], { soft_depends_on: ["t3"] })];
  const c = checkMissionCompleteness(L6_REQ, L6_ASKS, hosted);
  assertFalse(c.ok);
  assert(c.missing.some((m) => m.startsWith("qualify:p2")), JSON.stringify(c));
  assert(c.unsupported.some((u) => u.includes("decision_maker_discovery")), JSON.stringify(c));
  assert(c.constraints.some((x) => x.includes("asks for 3")), JSON.stringify(c));
});
Deno.test("validator: broken dependencies are reported", () => {
  const ts = [TASK("t1", "market_event_discovery", ["p1"]), TASK("t2", "identity_resolution", ["p2"], ["t1"]),
    TASK("t3", "company_verification", ["p2"], ["t9"]), TASK("t4", "opportunity_evaluation", ["p3"], [], { inputs: { count: 3 } })];
  const c = checkMissionCompleteness(L6_REQ, L6_ASKS, ts);
  assert(c.dependencies.some((x) => x.includes("t9")), JSON.stringify(c));
  assert(c.dependencies.some((x) => x.startsWith("p3 depends on p2")), JSON.stringify(c));
  // The identity resolution no step waits for is reported too.
  assert(c.unsupported.some((x) => x.startsWith("t2 (identity_resolution)")), JSON.stringify(c));
});
Deno.test("validator: an identity resolution that serves no step is unsupported", () => {
  const ts = [TASK("t1", "market_event_discovery", ["p1"]), TASK("t2", "identity_resolution", ["p2"], ["t1"]),
    TASK("t3", "company_verification", ["p2"], ["t1"]), TASK("t4", "opportunity_evaluation", ["p3"], ["t1"], { soft_depends_on: ["t3"], inputs: { count: 3 } })];
  const c = checkMissionCompleteness(L6_REQ, L6_ASKS, ts);
  assert(c.unsupported.some((x) => x.startsWith("t2 (identity_resolution)")), JSON.stringify(c));
});

// ══ Presentation ══════════════════════════════════════════════════════════════════════════════════
Deno.test("a one-step blocked mission never says 'every other step continues'", () => {
  const msg = "Find the decision-makers at our saved leads.";
  const { request, d } = plan(msg, [{ objective: "research", entity: "person", refs: [["saved_set", "our saved leads", "all"]] }], [ask("find_people", "p1")]);
  assert(d.kind === "mission");
  const m = deriveMission(createMission({ mission_id: "m", workspace_id: "w", conversation_id: "c", created_at: "2026-12-19T00:00:00Z",
    request, tasks: d.tasks, addressed: null, directives: readDirectives(msg) }), EMPTY_FACTS);
  assertEquals(m.tasks.length, 1);
  assertStringIncludes(m.result ?? "", "Nothing else is planned in this mission");
  assertFalse((m.result ?? "").includes("Every other step continues"));
  assertFalse((m.result ?? "").includes("repeating discovery"));
});
Deno.test("spend: unknown is 'not priced', nothing run is 'nothing spent yet', a recorded zero is $0", () => {
  assertEquals(spendText({ estimated_usd: null, actual_usd: null, note: null }), "Spend: estimated not priced · nothing spent yet");
  assertEquals(spendText({ estimated_usd: 0.25, actual_usd: 0, note: null }), "Spend: estimated $0.25 · spent $0");
  assertEquals(actualText([{ spend: { estimated_usd: null, actual_usd: null, note: null } }]), "nothing spent yet");
  assertEquals(actualText([{ spend: { estimated_usd: 0.25, actual_usd: 0, note: null } }, { spend: { estimated_usd: null, actual_usd: null, note: null } }]), "spent $0");
});

// ══ L1: explicit scope beats Company Brain defaults ═══════════════════════════════════════════════
const BRAIN = { industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], locations: ["United States"],
  excluded_industries: ["Consumer retail"], company_size: { min: 10, max: 200 } };
const READY = { lisa: true, jobs: false, fixture_mode: false, source_reading: false };
function lisaPlan(msg: string, filters: Array<[string, unknown]>, phrase = "expansion") {
  const r = reading(msg, [{ objective: "source", entity: "signal", events: ["expansion"], filters }]);
  r.parts[0].requirements = [{ event: "expansion" as never, subject: "company" as never, phrase, recency_days: 90 }];
  const p = buildMonitoringPlan({ request: asMonitorRequest(r), message: msg, targeting: BRAIN as never, readiness: READY });
  assert(p.ok, JSON.stringify(p));
  return p.plan as Extract<typeof p, { ok: true }>["plan"] & { target: { industries: string[]; industry_basis?: string; label: string } };
}
const L1 = "Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days, excluding warehouse-only and distribution-only expansions.";
const SCOPE_CASES: Array<[string, string, Array<[string, unknown]>, string]> = [
  ["L1 hosted reading (manufacturing only in the event phrase, no industry filter)", L1, [["geography", ["United States"]]], "manufacturing expansion announcements"],
  ["L1 read with an industry filter", L1, MFG, "manufacturing expansion announcements"],
  ["paraphrase: new plants by American manufacturers", "Track new plants opened by American manufacturers over the past quarter, leaving out distribution-only sites.", [["geography", ["United States"]]], "new plants opened by American manufacturers"],
];
for (const [name, msg, filters, phrase] of SCOPE_CASES) {
  Deno.test(`scope: ${name} → target Manufacturing only, stored = searched = rendered`, () => {
    const p = lisaPlan(msg, filters, phrase);
    assertEquals(p.target.industries, ["Manufacturing"]);
    assert(["request", "request_text"].includes(p.target.industry_basis ?? ""), p.target.industry_basis);
    // Facility exclusion stays a facility exclusion; Distribution is neither a target nor an excluded industry.
    assertFalse(JSON.stringify(p.target.industries).includes("Distribution"));
    assertFalse((p.target as { excluded_industries?: string[] }).excluded_industries?.some((x) => /distribution|warehouse/i.test(x)) ?? false);
    // The text reader recognises "excluding …" (not "leaving out …"; the model's structured exclusions
    // carry that in hosted turns). Where it does, the facility exclusion is stored as a facility.
    if (/excluding/i.test(msg)) assertEquals(p.scope?.excluded_facility_types, ["distribution_center"]);
    // Search scope (what lisa-monitor runs) is built from the stored target.
    const w = watchFromPlan({ id: "x", title: p.title, kind: p.kind, target: p.target, signal_categories: p.signal_categories, scope: p.scope, constraints: p.constraints } as never);
    assert(w.ok);
    assertEquals((w.watch as { scope?: { industries: string[] } }).scope?.industries, ["Manufacturing"]);
    // Rendered target agrees.
    const text = renderMonitoringPlan(p as never);
    const target = text.split("\n").find((l) => l.startsWith("- Target:")) ?? "";
    assertStringIncludes(target, "Manufacturing");
    assertFalse(/Distribution|Field Services|Contracting/.test(target), target);
  });
}
Deno.test("scope control: a request naming no industry is filled from the Company Brain, and says so", () => {
  const p = lisaPlan("Find US expansion announcements from the last 90 days.", [["geography", ["United States"]]], "expansion announcements");
  assertEquals(p.target.industries, BRAIN.industries);
  assertEquals(p.target.industry_basis, "company_brain");
  assertStringIncludes(renderMonitoringPlan(p as never), "(industries from your Company Brain: the request named none)");
});
Deno.test("scope control: an explicit industry outside the Company Brain is kept as the only target", () => {
  const p = lisaPlan("Find US food processing expansions.", [["industry", ["Food processing"]], ["geography", ["United States"]]]);
  assertEquals(p.target.industries, ["Food processing"]);
  assertEquals(p.target.industry_basis, "request");
});
Deno.test("scope control: an excluded Brain industry named only in an exclusion clause is never a target", () => {
  const p = lisaPlan("Find US manufacturing expansions, excluding distribution companies.", [["geography", ["United States"]]], "manufacturing expansions");
  assertEquals(p.target.industries, ["Manufacturing"]);
});
Deno.test("scope control: two Brain industries named in the request are both kept, the others are not", () => {
  const p = lisaPlan("Find expansions by US manufacturing and contracting companies.", [["geography", ["United States"]]], "expansions by manufacturing and contracting companies");
  assertEquals(p.target.industries, ["Manufacturing", "Contracting"]);
});
