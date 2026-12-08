// SEMANTIC COMPLETENESS: the three readings the live evaluation accepted although an ask was lost
// (2026-12-08), checked against the model's own ask inventory, and repaired through the existing
// single repair. Simple requests are never checked.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { checkCompleteness, readAsks, type Ask } from "../../../../supabase/functions/_shared/understandingCompleteness.ts";
import { parseRequestStrict } from "../../../../supabase/functions/_shared/requestV1Parser.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { installFakeNetwork } from "../../_helpers/fakeNetwork.ts";
import { modelRequest, SUPABASE_URL } from "../../_helpers/pilotTurn.ts";

const T5 = "Find US manufacturers that recently announced expansion plans, determine which match our ideal customer profile, and recommend the best sales opportunities. Prepare the mission first.";
const EXP = [{ event: "expansion" }];
const read = (raw: unknown, msg = T5) => {
  const p = parseRequestStrict(raw, msg);
  assert(p.request, JSON.stringify(p.violations));
  return p.request!;
};
const ask = (text: string, kind: Ask["kind"], part_id: string | null): Ask => ({ text, kind, part_id });
const T5_ASKS = [ask("Find US manufacturers…", "discover_new", "part1"), ask("determine which match our ICP", "qualify", "part2"),
  ask("recommend the best sales opportunities", "evaluate_recommend", "part3"), ask("Prepare the mission first", "instruction", null)];

Deno.test("failure A (T5a r1): qualification read as `read` on companies this message is about to find → violation", () => {
  const r = read(modelRequest([
    { objective: "source", entity: "company", requirements: EXP },
    { objective: "read", entity: "company", depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] },
  ]));
  const c = checkCompleteness(r, T5_ASKS);
  assert(c.checked);
  assert(c.violations.some((v) => v.includes("not established yet") && v.includes("research")), c.violations.join(" | "));
});

Deno.test("failure B (E4c r2): discovery and recommendation merged into one source part → violation", () => {
  const msg = "Which expanding manufacturers should we prioritise for outreach? Find them first.";
  const r = read(modelRequest([{ objective: "source", entity: "company", requirements: EXP }]), msg);
  const c = checkCompleteness(r, [ask("Which expanding manufacturers should we prioritise", "evaluate_recommend", "part1"), ask("Find them first", "discover_new", "part1")]);
  assert(c.violations.some((v) => v.includes("merged into part1")), c.violations.join(" | "));
  assert(c.violations.some((v) => v.includes("cannot serve it")));
});

Deno.test("failure C (T5b r3): the whole compound request collapsed into one converse part → violation", () => {
  const r = read(modelRequest([{ objective: "converse", entity: "market", requirements: EXP }]));
  const c = checkCompleteness(r, T5_ASKS.map((a) => a.kind === "instruction" ? a : { ...a, part_id: "part1" }));
  assert(c.violations.some((v) => v.includes("discover_new") && v.includes("cannot serve it")), c.violations.join(" | "));
});

Deno.test("complete readings pass; missing dependencies are named; single asks and inventories without asks are never checked", () => {
  const good = read(modelRequest([
    { objective: "source", entity: "company", requirements: EXP },
    { objective: "research", entity: "company", depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] },
  ]));
  assertEquals(checkCompleteness(good, T5_ASKS).violations, []);
  const noDeps = read(modelRequest([
    { objective: "source", entity: "company", requirements: EXP },
    { objective: "research", entity: "company" },
    { objective: "converse", entity: "company", shape: "answer" },
  ]));
  const v = checkCompleteness(noDeps, T5_ASKS).violations;
  assert(v.some((x) => x.includes("part2 must depend on part1")));
  assert(v.some((x) => x.includes("part3 must depend on part2")));
  // Existing verified leads, ranked: use_existing + evaluate on read is fine (no research forced).
  const held = read(modelRequest([{ objective: "read", entity: "company", references: [{ kind: "saved_set", value: "my verified leads", cardinality: "all" }] },
    { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] }]), "Rank my verified leads and recommend which to call first");
  assertEquals(checkCompleteness(held, [ask("Rank my verified leads", "use_existing", "part1"), ask("recommend which to call first", "evaluate_recommend", "part2")]).violations, []);
  const single = read(modelRequest([{ objective: "source", entity: "company", requirements: EXP }]), "Find manufacturers that announced factory expansions");
  assertEquals(checkCompleteness(single, [ask("Find manufacturers…", "discover_new", "part1"), ask("Prepare the mission first", "instruction", null)]).checked, false);
  assertEquals(checkCompleteness(single, []).checked, false);
  assertEquals(readAsks({ asks: [{ text: "x", kind: "bogus", part_id: "part1" }, { kind: "qualify", part_id: null }] }).length, 1);
});

Deno.test("'prepare the mission first' is a planning-only directive; it is not a part and does not remove the work", () => {
  assert(readDirectives(T5).plan_only);
  assert(readDirectives("Plan it first, don't run anything.").plan_only);
  assertEquals(readDirectives("Find companies and plan the outreach").plan_only, false);
});

Deno.test("understandRequest: an incomplete but well-formed compound reading is repaired once; the repaired reading routes to LISA → ATLAS → ORION", async () => {
  const incomplete = { ...modelRequest([
    { objective: "source", entity: "company", requirements: EXP },
    { objective: "read", entity: "company", depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] },
  ]), asks: T5_ASKS };
  const complete = { ...modelRequest([
    { objective: "source", entity: "company", requirements: EXP },
    { objective: "research", entity: "company", depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] },
  ]), asks: T5_ASKS };
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: {},
    modelReplies: [{ when: (_u, s) => s.includes("INCOMPLETE"), content: complete }, { when: () => true, content: incomplete }] });
  try {
    const out = await understandRequest(T5, {}, { readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-key" : undefined) });
    assert(out.ok);
    assertEquals(out.repaired, true);
    assertEquals(out.completeness?.repair_sent, true);
    assertEquals(out.completeness?.repair_result, "resolved");
    assertEquals(net.modelCalls.length, 2, "one read + one repair, never more");
    assertStringIncludes(net.modelCalls[1].system, "INCOMPLETE");
    const d = decideWorkforce(out.request, { addressed: null, panelMode: null, directives: readDirectives(T5) });
    assert(d.kind === "mission");
    assertEquals(d.tasks.map((t) => `${t.agent}:${t.capability}`), ["lisa:market_event_discovery", "atlas:identity_resolution", "atlas:company_verification", "orion:opportunity_evaluation", "orion:opportunity_prioritisation"]);
  } finally { net.restore(); }
});

Deno.test("understandRequest: a simple single-agent request is never re-read (no extra call)", async () => {
  const one = { ...modelRequest([{ objective: "source", entity: "company", requirements: EXP }]), asks: [ask("Find manufacturers that announced factory expansions", "discover_new", "part1")] };
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: {}, modelReplies: [{ when: () => true, content: one }] });
  try {
    const out = await understandRequest("Find manufacturers that announced factory expansions.", {}, { readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-key" : undefined) });
    assert(out.ok);
    assertEquals(out.repaired, false);
    assertEquals(out.completeness?.checked, false);
    assertEquals(net.modelCalls.length, 1);
  } finally { net.restore(); }
});

Deno.test("understandRequest: an unusable repair keeps the first well-formed reading (never worse than before)", async () => {
  const incomplete = { ...modelRequest([{ objective: "converse", entity: "market", requirements: EXP }]),
    asks: T5_ASKS.map((a) => a.kind === "instruction" ? a : { ...a, part_id: "part1" }) };
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: {},
    modelReplies: [{ when: (_u, s) => s.includes("INCOMPLETE"), content: { parts: [] } }, { when: () => true, content: incomplete }] });
  try {
    const out = await understandRequest(T5, {}, { readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-key" : undefined) });
    assert(out.ok);
    assertEquals(out.completeness?.repair_result, "repair_unusable");
    assertEquals(out.request.parts.length, 1);
    assert(out.completeness!.remaining.length > 0, "the trace still says what is missing");
  } finally { net.restore(); }
});
