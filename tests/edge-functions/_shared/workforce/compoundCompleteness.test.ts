// COMPOUND REQUEST COMPLETENESS (2026-12-18) — hosted acceptance of 0b8a6d75, Test 6.
//
// The stored trace: asks discover_new:p1 · qualify:p2 · evaluate_recommend:p3 · instruction:-, parts
// source company · research company · converse company. "identify relevant decision-makers" had no
// ask kind of its own, was folded into the company qualify ask, and no check could see it was lost.
// The planner then correctly built four steps from an incomplete reading.
//
// The fix is structural: people work has its own ask kinds; the model ticks an independent checklist
// of the KINDS of work requested, and a ticked kind no ask carries is a violation that goes through the
// one existing repair. A people objective still lost after that repair is restored on the company
// population the reading already has. No prompt text is matched anywhere. Fake transport; no network.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { checkCompleteness, restoreLostObjectives, readWorkRequested, type Ask } from "../../../../supabase/functions/_shared/understandingCompleteness.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { decideWorkforce, type RouteContext, type TaskSpec } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { normalizeParts } from "../../../../supabase/functions/_shared/workforce/normalizeParts.ts";
import { createMission, deriveMission, EMPTY_FACTS } from "../../../../supabase/functions/_shared/workforce/mission.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import { reading, type P } from "../../_helpers/workforceReading.ts";

const T6 = "Find US manufacturing companies expanding their production facilities using LISA, then use ATLAS to verify the companies and identify relevant decision-makers. Finally, have ORION recommend which opportunities deserve our attention. Prepare the complete workforce mission for approval without executing it.";
const MFG: Array<[string, unknown]> = [["industry", ["Manufacturing"]], ["geography", ["United States"]]];
const PERSONAS = ["VP Operations", "Plant Manager"];
const ask = (kind: Ask["kind"], part_id: string | null, text = kind): Ask => ({ kind, part_id, text });
const caps = (ts: TaskSpec[]) => ts.map((t) => `${t.agent}:${t.capability}`);

function route(request: RequestV1, asks: Ask[]) {
  const norm = normalizeParts(request, asks);
  const ctx: RouteContext = { addressed: null, panelMode: null, directives: readDirectives(request.utterance), buyerPersonas: PERSONAS };
  return { request: norm.request, d: decideWorkforce(norm.request, ctx) };
}
function build(request: RequestV1, tasks: TaskSpec[]) {
  return deriveMission(createMission({ mission_id: "m", workspace_id: "w", conversation_id: "c", created_at: "2026-12-18T00:00:00Z",
    request, tasks, addressed: null, directives: readDirectives(request.utterance) }), EMPTY_FACTS);
}

// The hosted reading, exactly as stored.
const HOSTED_PARTS: P[] = [
  { objective: "source", entity: "company", events: ["expansion"], filters: MFG },
  { objective: "research", entity: "company", refs: [["prior_result", "the companies", "all"]], deps: ["p1"] },
  { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] },
];
const HOSTED_ASKS = [ask("discover_new", "p1"), ask("qualify", "p2", "use ATLAS to verify the companies and identify relevant decision-makers"),
  ask("evaluate_recommend", "p3"), ask("instruction", null)];

// ══ The check ═══════════════════════════════════════════════════════════════════════════════════
Deno.test("hosted T6 reading: the checklist ticks find_people, no ask carries it → a violation naming it", () => {
  const c = checkCompleteness(reading(T6, HOSTED_PARTS), HOSTED_ASKS, ["discover_new", "qualify", "find_people", "evaluate_recommend"]);
  assert(c.checked);
  assertEquals(c.lost, ["find_people"]);
  assert(c.violations.some((v) => v.includes("find_people")), c.violations.join(" | "));
});

Deno.test("without a checklist (older readings) the inventory checks are unchanged: hosted T6 passes as before", () => {
  assertEquals(checkCompleteness(reading(T6, HOSTED_PARTS), HOSTED_ASKS).violations, []);
});

Deno.test("a complete four-objective reading passes", () => {
  const parts: P[] = [...HOSTED_PARTS.slice(0, 2),
    { objective: "research", entity: "person", refs: [["prior_result", "the companies", "all"]], deps: ["p2"] },
    { objective: "converse", entity: "company", shape: "answer", deps: ["p2", "p3"] }];
  const asks = [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p3"), ask("evaluate_recommend", "p4"), ask("instruction", null)];
  const c = checkCompleteness(reading(T6, parts), asks, ["discover_new", "qualify", "find_people", "evaluate_recommend"]);
  assertEquals(c.violations, []);
  assertEquals(c.lost, []);
});

Deno.test("people work on a company part, or merged into the company check, is a violation", () => {
  const parts: P[] = [HOSTED_PARTS[0], HOSTED_PARTS[1], { objective: "research", entity: "company", refs: [["prior_result", "the companies", "all"]], deps: ["p2"] }];
  const c = checkCompleteness(reading(T6, parts), [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p3")]);
  assert(c.violations.some((v) => v.includes("entity person")), c.violations.join(" | "));
  const merged = checkCompleteness(reading(T6, HOSTED_PARTS.slice(0, 2)), [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p2")]);
  assert(merged.violations.some((v) => v.includes("merged into p2")), merged.violations.join(" | "));
});

Deno.test("dependency order: people need the companies; contact checks need the people", () => {
  const parts: P[] = [HOSTED_PARTS[0],
    { objective: "research", entity: "person", refs: [["prior_result", "the companies", "all"]] },
    { objective: "research", entity: "person", refs: [["prior_result", "their contacts", "all"]] }];
  const c = checkCompleteness(reading(T6, parts), [ask("discover_new", "p1"), ask("find_people", "p2"), ask("verify_contacts", "p3")]);
  assert(c.violations.some((v) => v.startsWith("p2 must depend on p1")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.startsWith("p3 must depend on p2")), c.violations.join(" | "));
});

Deno.test("a single-objective request is never checked (no extra model call)", () => {
  const c = checkCompleteness(reading("Find decision-makers at our leads", [{ objective: "research", entity: "person", refs: [["saved_set", "our leads", "all"]] }]),
    [ask("find_people", "p1")], ["find_people"]);
  assertFalse(c.checked);
});

Deno.test("readWorkRequested keeps only known work kinds, once each", () => {
  assertEquals(readWorkRequested({ work_requested: ["find_people", "instruction", "bogus", "find_people", "qualify"] }), ["find_people", "qualify"]);
  assertEquals(readWorkRequested({}), []);
});

// ══ The bounded structural restore ══════════════════════════════════════════════════════════════
Deno.test("restore: the lost decision-maker objective is put back on the verified population and T6 builds five connected steps", () => {
  const r = restoreLostObjectives(reading(T6, HOSTED_PARTS), HOSTED_ASKS, ["find_people"]);
  assertEquals(r.restored, [{ kind: "find_people", part_id: "p4", anchored_on: "p2" }]);
  const p4 = r.request.parts.find((p) => p.id === "p4")!;
  assertEquals([p4.objective, p4.subject.entity, p4.depends_on], ["research", "person", ["p2"]]);
  assertEquals(r.request.parts.find((p) => p.id === "p3")!.depends_on, ["p2", "p4"], "the recommendation now uses the people step");
  assertEquals(checkCompleteness(r.request, r.asks, ["discover_new", "qualify", "find_people", "evaluate_recommend"]).violations, []);

  for (let run = 0; run < 3; run++) {
    const { request, d } = route(r.request, r.asks);
    assert(d.kind === "mission");
    assertEquals(caps(d.tasks), ["lisa:market_event_discovery", "atlas:identity_resolution", "atlas:company_verification",
      "atlas:decision_maker_discovery", "orion:opportunity_evaluation"]);
    const m = build(request, d.tasks);
    assertEquals(m.tasks.length, 5, m.tasks.map((t) => `${t.agent}:${t.capability}`).join(", "));
    assertEquals(m.tasks.filter((t) => t.capability === "company_verification").length, 1);
    assertEquals(m.tasks.filter((t) => t.capability === "identity_resolution").length, 1);
    const dm = m.tasks.find((t) => t.capability === "decision_maker_discovery")!;
    assertEquals(dm.status, "blocked", "the people capability is not deployed: blocked, honestly");
    assertEquals(dm.spend.estimated_usd ?? null, null, "no price quoted for an undeployed capability");
    const orion = m.tasks.find((t) => t.agent === "orion")!;
    assert([...orion.depends_on, ...(orion.soft_depends_on ?? [])].includes(dm.id), "ORION is connected to the decision-maker step");
    const verify = m.tasks.find((t) => t.capability === "company_verification")!;
    assert([...dm.depends_on, ...(dm.soft_depends_on ?? [])].includes(verify.id), "decision-makers are found on the verified companies");
  }
});

Deno.test("restore: contact checks are put back on the people step; nothing is invented without an anchor", () => {
  const parts: P[] = [{ objective: "research", entity: "person", refs: [["saved_set", "our leads", "all"]] }];
  const r = restoreLostObjectives(reading("x", parts), [ask("find_people", "p1")], ["verify_contacts"]);
  assertEquals(r.restored, [{ kind: "verify_contacts", part_id: "p2", anchored_on: "p1" }]);
  // No company part, no people part: nothing to anchor on → nothing restored.
  const none = restoreLostObjectives(reading("x", [{ objective: "converse", entity: "company", shape: "answer" }]), [ask("opinion", "p1")], ["find_people", "verify_contacts"]);
  assertEquals(none.restored, []);
  // Kinds whose shape is not fixed by the reading are never restored (left as reported violations).
  assertEquals(restoreLostObjectives(reading(T6, HOSTED_PARTS), HOSTED_ASKS, ["produce_content"]).restored, []);
});

// ══ End to end through understandRequest: one repair at most, then the bounded restore ═════════
const env = (k: string) => (k === "OPENAI_API_KEY" ? "test-placeholder" : undefined);
const wirePart = (id: string, objective: string, entity: string, deps: string[], refs: Array<[string, string]> = []) => ({
  id, objective, subject: { entity, references: refs.map(([kind, value]) => ({ kind, value, cardinality: "all", resolved_key: null })), filters: [] },
  requirements: [], constraints: null, output: { shape: objective === "converse" ? "answer" : "records", count: null, completeness: "all", medium: "text" }, depends_on: deps,
});
const HOSTED_WIRE = {
  asks: HOSTED_ASKS, work_requested: ["discover_new", "qualify", "find_people", "evaluate_recommend"],
  parts: [wirePart("p1", "source", "company", []), wirePart("p2", "research", "company", ["p1"], [["prior_result", "the companies"]]), wirePart("p3", "converse", "company", ["p2"])],
  execution: { plan_only: true, agent_restriction: null }, ambiguity: [], confidence: 0.9,
};
const FIXED_WIRE = {
  ...HOSTED_WIRE,
  asks: [ask("discover_new", "p1"), ask("qualify", "p2"), ask("find_people", "p3"), ask("evaluate_recommend", "p4"), ask("instruction", null)],
  parts: [...HOSTED_WIRE.parts.slice(0, 2), wirePart("p3", "research", "person", ["p2"], [["prior_result", "the companies"]]), wirePart("p4", "converse", "company", ["p2", "p3"])],
};
function transport(replies: unknown[]) {
  const sent: string[] = [];
  const fetch = (_u: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    sent.push(String(body.messages?.[0]?.content ?? ""));
    const r = replies[Math.min(sent.length - 1, replies.length - 1)];
    return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
      choices: [{ finish_reason: "stop", message: { content: JSON.stringify(r) } }], usage: { prompt_tokens: 3000, completion_tokens: 300 } })) });
  };
  return { fetch, sent };
}

Deno.test("e2e: a lost objective triggers the single repair, which restores it (two calls)", async () => {
  const t = transport([HOSTED_WIRE, FIXED_WIRE]);
  const r = await understandRequest(T6, { conversation: [] }, { fetch: t.fetch, readEnv: env });
  assert(r.ok);
  assertEquals(t.sent.length, 2);
  assertStringIncludes(t.sent[1], "find_people");
  assertEquals(r.completeness?.repair_result, "resolved");
  assertEquals(r.completeness?.restored, undefined);
  assert(r.request.parts.some((p) => p.subject.entity === "person"));
});

Deno.test("e2e: a repair that loses it again is NOT retried; the objective is restored structurally (still two calls)", async () => {
  const t = transport([HOSTED_WIRE, { ...HOSTED_WIRE, work_requested: ["discover_new", "qualify", "evaluate_recommend"] }]);
  const r = await understandRequest(T6, { conversation: [] }, { fetch: t.fetch, readEnv: env });
  assert(r.ok);
  assertEquals(t.sent.length, 2, "bounded: one repair, never a loop");
  assertEquals(r.completeness?.restored?.map((x) => x.kind), ["find_people"], "the first checklist still counts");
  assertEquals(r.completeness?.remaining, []);
  assert(r.request.parts.some((p) => p.subject.entity === "person" && p.objective === "research"));
});

Deno.test("e2e: a complete first reading costs one call", async () => {
  const t = transport([FIXED_WIRE]);
  const r = await understandRequest(T6, { conversation: [] }, { fetch: t.fetch, readEnv: env });
  assert(r.ok && !r.repaired);
  assertEquals(t.sent.length, 1);
});

// ══ Natural-language combinations (each a reading that carries every objective) ═════════════════
const HELD: Array<[string, string, "all"]> = [["saved_set", "our leads", "all"]];
const COMBOS: Array<{ msg: string; parts: P[]; asks: Ask[]; expect: string[] }> = [
  { msg: "Check these saved accounts and find out who runs procurement at each.",
    parts: [{ objective: "research", entity: "company", refs: HELD }, { objective: "research", entity: "person", refs: [["prior_result", "those accounts", "all"]], filters: [["role", ["procurement lead"]]], deps: ["p1"] }],
    asks: [ask("qualify", "p1"), ask("find_people", "p2")],
    expect: ["atlas:company_verification", "atlas:decision_maker_discovery"] },
  { msg: "Find the decision-makers at our leads and verify their emails before we reach out.",
    parts: [{ objective: "research", entity: "person", refs: HELD }, { objective: "research", entity: "person", refs: [["prior_result", "their contacts", "all"]], deps: ["p1"] }],
    asks: [ask("find_people", "p1"), ask("verify_contacts", "p2")],
    expect: ["atlas:decision_maker_discovery", "atlas:contact_verification"] },
  { msg: "Look for US food manufacturers opening new plants, name their plant managers, and tell me which are worth chasing.",
    parts: [{ objective: "source", entity: "company", events: ["expansion"], filters: MFG },
      { objective: "research", entity: "person", refs: [["prior_result", "the companies", "all"]], filters: [["role", ["plant managers"]]], deps: ["p1"] },
      { objective: "converse", entity: "company", shape: "answer", deps: ["p1", "p2"] }],
    asks: [ask("discover_new", "p1"), ask("find_people", "p2"), ask("evaluate_recommend", "p3")],
    expect: ["lisa:market_event_discovery", "atlas:identity_resolution", "atlas:decision_maker_discovery", "orion:opportunity_evaluation"] },
  { msg: "Get me the operations directors at our saved leads, confirm the contacts are current, and rank which accounts to prioritise.",
    parts: [{ objective: "research", entity: "person", refs: HELD, filters: [["role", ["operations directors"]]] },
      { objective: "research", entity: "person", refs: [["prior_result", "their contacts", "all"]], deps: ["p1"] },
      { objective: "converse", entity: "company", shape: "answer", deps: ["p1", "p2"] }],
    asks: [ask("find_people", "p1"), ask("verify_contacts", "p2"), ask("evaluate_recommend", "p3")],
    expect: ["atlas:decision_maker_discovery", "atlas:contact_verification", "orion:opportunity_evaluation"] },
  { msg: "Research our existing leads and recommend the best three to pursue.",
    parts: [{ objective: "research", entity: "company", refs: HELD }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    asks: [ask("qualify", "p1"), ask("evaluate_recommend", "p2")],
    expect: ["atlas:company_verification", "orion:opportunity_evaluation"] },
];
for (const c of COMBOS) {
  Deno.test(`combination: "${c.msg}" keeps every objective, on the same population, with no duplicates`, () => {
    const r = reading(c.msg, c.parts);
    assertEquals(checkCompleteness(r, c.asks, [...new Set(c.asks.map((a) => a.kind))]).violations, []);
    const { request, d } = route(r, c.asks);
    assert(d.kind === "mission", `expected a mission, got ${d.kind}`);
    const got = caps(d.tasks);
    for (const e of c.expect) assert(got.includes(e), `${e} missing from ${got.join(", ")}`);
    assertEquals(new Set(got).size, got.length, `no duplicate steps: ${got.join(", ")}`);
    const m = build(request, d.tasks);
    assertEquals(m.tasks.filter((t) => t.capability === "company_verification").length <= 1, true);
    for (const t of m.tasks) for (const dep of [...t.depends_on, ...(t.soft_depends_on ?? [])]) assert(m.tasks.some((u) => u.id === dep), `${t.id} → ${dep} connected`);
  });
}
