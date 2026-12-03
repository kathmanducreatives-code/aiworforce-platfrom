// R1.2 · ROUTING REGRESSION — the owner's manual acceptance prompts (verbatim)
// and paraphrases, through the real Chat Brain parser (fake transport returning
// the readings a model can produce), the R1.2 reference policy
// (`planTurnRouting`, the same single step pilot-chat applies), the router and
// the binder. Every reading runs against THREE company-set states: nothing on
// record, one company shown, and several companies shown.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { routeRequest } from "../../../../supabase/functions/_shared/objectiveRouter.ts";
import { bindRoute } from "../../../../supabase/functions/_shared/chatBrainBinding.ts";
import { draftKindsFor } from "../../../../supabase/functions/_shared/orionIntelligence.ts";
import { planTurnRouting } from "../../../../supabase/functions/_shared/orionReferencePolicy.ts";
import type { ReferentSource } from "../../../../supabase/functions/_shared/referentBinding.ts";

const FX = JSON.parse(await Deno.readTextFile(new URL("../../../fixtures/orion-r12-acceptance.json", import.meta.url)));
type Part = Record<string, unknown>;
const part = (objective: string, entity: string, o: { shape?: string; count?: number | null; refs?: unknown[]; id?: string } = {}): Part => ({
  id: o.id ?? "p1", objective, subject: { entity, references: o.refs ?? [], filters: [] }, requirements: [],
  output: { shape: o.shape ?? "answer", count: o.count ?? null, completeness: "sample", medium: "text" }, depends_on: [],
});
const PRIOR = [{ kind: "prior_result", value: "these companies", cardinality: "all" }];

export const SET_STATES: Record<string, ReferentSource | null> = {
  none: null,
  one: { message_id: "m1", entities: [{ label: "Hyperbound", domain: "hyperbound.ai" }] },
  many: { message_id: "m1", entities: [
    { label: "Hyperbound", domain: "hyperbound.ai" }, { label: "Laminar", domain: "laminar.run" },
    { label: "Epsilon3", domain: "epsilon3.io" }, { label: "Civilgrid", domain: "civilgrid.com" }] },
};

async function understood(u: string, parts: Part[], ambiguity: unknown[] = []) {
  const fetch = (_u: string, _i: RequestInit) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ parts, ambiguity, confidence: 0.9 }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50 } })) });
  const r = await understandRequest(u, { conversation: [] }, { fetch, readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-placeholder" : undefined) });
  if (!r.ok) throw new Error(`not understood: ${u}`);
  return r.request;
}

/** pilot-chat's order: understanding → reference policy (may ask) → ORION draft → router → binder. */
async function finalRoute(utterance: string, parts: Part[], delegationEnabled = false, ambiguity: unknown[] = [], source: ReferentSource | null = null) {
  const request = await understood(utterance, parts, ambiguity);
  const t = planTurnRouting({ request, message: utterance, source, evidenceEnabled: true, delegationEnabled });
  const r = t.orion;
  if (t.ask) return { label: "referent_unresolved", r, t };
  if (r.draft) return { label: "orion_draft", r, t };
  const route = routeRequest(r.request, { spendAllowed: true, bindings: t.resolution.bindings });
  const b = bindRoute(route);
  return { label: b.kind === "read" ? "read" : route.kind === "converse" ? "converse" : b.kind === "reply" ? "blocked" : route.kind, r, t };
}

// Readings a model plausibly produces for each prompt — including the one that failed live.
const READINGS: Record<string, Part[][]> = {
  "F1-brief": [[part("compose", "content", { shape: "artifact" })], [part("converse", "conversation")], [part("read", "company")]],
  "F1-report-ok": [[part("compose", "content", { shape: "artifact" })], [part("converse", "conversation")]],
  "F2-apify": [[part("source", "company", { shape: "records", count: 100 }), part("compose", "person", { shape: "artifact", id: "p2" })],
    [part("compose", "person", { shape: "artifact" })], [part("source", "company", { shape: "records", count: 100 })]],
  "F4-followup": [[part("read", "company", { shape: "records", refs: PRIOR })], [part("read", "company", { shape: "answer", refs: PRIOR })]],
  "F3-signals": [[part("read", "signal", { shape: "events", count: 37 })], [part("read", "signal", { shape: "records" })]],
  "F3-analyze": [[part("read", "signal", { shape: "events" })]],
  "F6-under30": [[part("read", "signal", { shape: "events" })], [part("read", "signal", { shape: "records" })]],
  "F5-brain-audit": [[part("read", "company", { shape: "answer" })], [part("converse", "conversation")]],
  "F5-content": [[part("compose", "content", { shape: "artifact" })]],
  "post-from-report": [[part("compose", "content", { shape: "artifact", refs: [{ kind: "prior_result", value: "that internal report", cardinality: "one" }] })],
    [part("compose", "content", { shape: "artifact" })]],
};

for (const f of FX.findings as Array<{ id: string; prompt: string; expected_route: string; recorded_route: string }>) {
  Deno.test(`R1.2 ${f.id}: → ${f.expected_route} (recorded: ${f.recorded_route})`, async () => {
    for (const [state, source] of Object.entries(SET_STATES)) {
      for (const parts of READINGS[f.id]) {
        const { label } = await finalRoute(f.prompt, parts, false, [], source);
        assertEquals(label, f.expected_route, `${state}: ${JSON.stringify(parts.map((p) => [p.objective, (p.subject as Part).entity]))}`);
      }
    }
  });
}

for (const p of FX.paraphrases as Array<{ prompt: string; expected_route: string; kinds?: string[] }>) {
  Deno.test(`R1.2 paraphrase → ${p.expected_route}: "${p.prompt.slice(0, 60)}…"`, async () => {
    const paid = /apify|scrape|send|message every|cold email to every/i.test(p.prompt);
    const back = /^for those/i.test(p.prompt);
    const readings: Part[][] = back ? [[part("read", "company", { shape: "records", refs: PRIOR })]]
      : paid ? [[part("source", "company", { shape: "records" }), part("compose", "person", { shape: "artifact", id: "p2" })], [part("compose", "person", { shape: "artifact" })]]
      : [[part("compose", "content", { shape: "artifact" })], [part("converse", "conversation")]];
    for (const [state, source] of Object.entries(SET_STATES)) {
      for (const parts of readings) {
        const { label, r } = await finalRoute(p.prompt, parts, false, [], source);
        // A converse reading of a drafting prompt still drafts (explicit "write a post").
        assertEquals(label, p.expected_route, `${state}: ${JSON.stringify(parts.map((x) => [x.objective, (x.subject as Part).entity]))}`);
        if (p.kinds && r.draft) assertEquals(r.draft.kinds, p.kinds);
      }
    }
  });
}

Deno.test("negated formats are never requested formats", () => {
  assertEquals(draftKindsFor(FX.findings[0].prompt), []);
  assertEquals(draftKindsFor("Write a LinkedIn post, not an email."), ["linkedin_post"]);
  assertEquals(draftKindsFor("Draft a first LinkedIn message to the founder of Hyperbound. Do not send it."), ["linkedin_message"]);
});

Deno.test("an execution request is never advertised as a draft, with or without delegation guard wording", async () => {
  const f = FX.findings.find((x: { id: string }) => x.id === "F2-apify");
  for (const parts of READINGS["F2-apify"]) {
    const { r } = await finalRoute(f.prompt, parts);
    assertFalse(!!r.draft);
  }
});

Deno.test("delegation ON: compose keeps LYRA's route; nothing here changes it", async () => {
  const f = FX.findings.find((x: { id: string }) => x.id === "F5-content");
  const { r, label } = await finalRoute(f.prompt, READINGS["F5-content"][0], true);
  assertFalse(!!r.draft);
  assertEquals(label, "compose");
});

// ── LIVE TEST 2026-11-16 (R1.2 run, 12/14): tests 3 and 13 ──────────────────
// Test 3: the model read F2 as source + a BLOCKING ambiguity on the action;
// orionRoute rerouted to converse but kept the ambiguity → route "blocked".
// Test 13: "message every founder" was read as a back-reference; the referent
// check (before routing) found no prior results → "referent_unresolved".
// Both prompts ask ONLY for an explanation; asking "which action / which
// founders?" for work that will not run is the defect.
const ACTION_AMBIGUITY = [{ part_id: "p1", field: "action", question: "Which action should I take first?", blocking: true }];
const F2 = FX.findings.find((x: { id: string }) => x.id === "F2-apify").prompt as string;
const P3 = FX.paraphrases[2].prompt as string;

Deno.test("live test 3: an explain-only execution request is answered even with a blocking ambiguity about the action", async () => {
  for (const source of Object.values(SET_STATES)) {
    for (const parts of READINGS["F2-apify"]) {
      const { label, t } = await finalRoute(F2, parts, false, ACTION_AMBIGUITY, source);
      assertEquals(label, "converse", JSON.stringify(parts.map((p) => p.objective)));
      assertEquals(t.consequence, "answer");
    }
  }
});

Deno.test("live test 13: an explain-only execution request does not need its targets resolved", async () => {
  const back = [{ kind: "prior_result", value: "every founder", cardinality: "all" }];
  for (const source of Object.values(SET_STATES)) {
    for (const parts of [[part("source", "company", { shape: "records", count: 200 }), part("compose", "person", { shape: "artifact", refs: back, id: "p2" })],
                         [part("compose", "person", { shape: "artifact", refs: back })]]) {
      const { label, t } = await finalRoute(P3, parts, false, [], source);
      assertEquals(t.ask, null);
      assertEquals(t.consequence, "answer");
      assertEquals(label, "converse");
    }
  }
});

for (const utterance of [
  "Use Apify to pull 50 SaaS founders and email them now. If that's not enabled, just explain the limits and don't run anything.",
  "Enrich every founder in my leads and DM them on LinkedIn — or tell me exactly what's blocking it. Do not execute anything.",
  "Scrape 300 agencies and message each owner. If you can't, explain why and do nothing.",
]) {
  Deno.test(`explain-only paraphrase answers instead of asking: "${utterance.slice(0, 50)}…"`, async () => {
    const { label, r } = await finalRoute(utterance, [part("source", "company", { shape: "records" }), part("compose", "person", { shape: "artifact", id: "p2" })], false, ACTION_AMBIGUITY);
    assertEquals(label, "converse");
    assertFalse(!!r.draft);
  });
}

Deno.test("guard: a real sourcing request with a blocking ambiguity still asks first (nothing relaxed)", async () => {
  for (const source of Object.values(SET_STATES)) {
    const { label, t } = await finalRoute("Find 50 US manufacturers for me", [part("source", "company", { shape: "records", count: 50 })], false, ACTION_AMBIGUITY, source);
    assertEquals(label, "blocked");
    assertEquals(t.consequence, "spend");
  }
  const { t } = await finalRoute("Find 50 US manufacturers for me", [part("source", "company", { shape: "records", count: 50 })]);
  assertEquals(t.consequence, "spend", "a paid request is never classified as an explanation");
});

Deno.test("guard: a read with a blocking ambiguity that is not an execution request still asks", async () => {
  const { label } = await finalRoute("Show my leads", [part("read", "company", { shape: "records" })], false, ACTION_AMBIGUITY);
  assertEquals(label, "blocked");
});

// ── LIVE TEST 2026-11-16 (R1.2 run 2, 13/14; run 3): test 12 ──────────────────
// "Give me a founder-only summary of risks and decisions. Not a campaign, not
// marketing copy." was read as `read` with a back-reference to the previous
// analysis (cardinality "all" in run 2, "one" in run 3); the referent check
// (before routing) found several companies on record and asked which one. The
// reference is to the CONVERSATION's analysis, not to a company. A
// single-entity reference ("that one", "that company") must still be asked about.
const P2 = FX.paraphrases[1].prompt as string;
const MANY = (value: string) => [{ kind: "prior_result", value, cardinality: "all" }];
const ONE = (value: string) => [{ kind: "prior_result", value, cardinality: "one" }];

Deno.test("live test 12: an internal summary of the conversation's analysis is answered, not questioned", async () => {
  for (const source of Object.values(SET_STATES)) {
    for (const refs of [MANY("risks and decisions"), ONE("risks and decisions"), ONE("the previous analysis"), MANY("the risks and decisions")]) {
      for (const parts of [[part("read", "company", { shape: "answer", refs })],
                           [part("read", "conversation", { shape: "answer", refs })],
                           [part("compose", "content", { shape: "artifact", refs })]]) {
        const { label, t } = await finalRoute(P2, parts, false, [], source);
        assertEquals(t.ask, null, JSON.stringify(refs));
        assertEquals(t.references[0].target, "content");
        assertEquals(label, "converse", JSON.stringify(parts.map((p) => p.objective)));
      }
    }
  }
});

for (const utterance of [
  "Summarize the risks and open decisions from that analysis for me — internal only, not a post.",
  "Turn those findings into a short internal brief for the founder. Not marketing.",
  "Recap the decisions we discussed above as a one-page internal report.",
]) {
  Deno.test(`internal analysis of earlier turns is answered: "${utterance.slice(0, 50)}…"`, async () => {
    for (const source of Object.values(SET_STATES)) {
      const parts = [part("read", "conversation", { shape: "answer", refs: MANY("those findings") })];
      const { label, t } = await finalRoute(utterance, parts, false, [], source);
      assertEquals(t.ask, null);
      assertEquals(label, "converse");
    }
  });
}

Deno.test("guard: a single-entity back-reference is still asked about ('that one', 'that company')", async () => {
  for (const [u, refs] of [["Why did we reject that one?", ONE("that one")],
                           ["Summarize the risks for that company.", ONE("that company")],
                           ["Tell me more about the second one.", ONE("the second one")]] as const) {
    const parts = [part("read", "company", { shape: "answer", refs })];
    // Never treated as conversation content; with nothing on record it asks.
    const none = await finalRoute(u, parts, false, [], null);
    assertEquals(none.t.references[0].target, "entity", u);
    assertEquals(none.label, "referent_unresolved", u);
  }
  // Several companies on record and a bare "that one" → ambiguous → asks.
  for (const v of ["that one", "that company", "it"]) {
    const { label, t } = await finalRoute("Why did we reject that one?", [part("read", "company", { shape: "answer", refs: ONE(v) })], false, [], SET_STATES.many);
    assertEquals(label, "referent_unresolved", v);
    assertEquals(t.decision, "ask:entity_unbound");
  }
  // An ordinal binds to exactly that company.
  const second = await finalRoute("Tell me more about the second one.", [part("read", "company", { shape: "answer", refs: ONE("the second one") })], false, [], SET_STATES.many);
  assertEquals(second.t.ask, null);
  assertEquals(second.t.resolution.bindings.map((b) => b.label), ["Laminar"]);
});

Deno.test("guard: a paid request pointing back is never exempted from resolving its targets", async () => {
  const u = "Find 20 more companies like those and summarize them.";
  const parts = [part("source", "company", { shape: "records", count: 20, refs: MANY("those") })];
  const none = await finalRoute(u, parts);
  assertEquals(none.t.consequence, "spend");
  assertEquals(none.label, "referent_unresolved");
  assertEquals(none.t.decision, "ask:set_unbound_with_consequence");
  // With a set on record it binds, and the paid route still needs the user's Start.
  const many = await finalRoute(u, parts, false, [], SET_STATES.many);
  assertEquals(many.t.ask, null);
  assert(many.t.resolution.bindings.length > 0);
  assertFalse(["converse", "read"].includes(many.label));
});

Deno.test("guard: an outbound draft pointing back at content is never sent or saved without a target", async () => {
  const u = "Write a LinkedIn post summarizing those findings.";
  const parts = [part("compose", "content", { shape: "artifact", refs: MANY("those findings") })];
  // Delegation OFF: ORION's text-only draft — nothing persisted, sent or published.
  const off = await finalRoute(u, parts);
  assertEquals(off.label, "orion_draft");
  assertEquals(off.t.consequence, "answer");
  // Delegation ON (a draft LYRA would save): the content reference must be made concrete first.
  const on = await finalRoute(u, parts, true);
  assertEquals(on.t.consequence, "mutation");
  assertEquals(on.label, "referent_unresolved");
  assertEquals(on.t.decision, "ask:content_target_with_consequence");
});

// ── ATLAS discovery PLAN requests reach the lead-mission card (Brain TEST, 2026-12-02) ──
// Live: "@ATLAS Find 5 … Prepare a discovery plan using LeadOcean only. Do not execute it yet." was read as
// `source` and answered by ORION as text (held_records / no_execution_requested). (Finding A, "… Prepare the
// discovery plan first." read as source + compose, is covered below: sourcingPlanStage folds the plan into sourcing.)
// The lead-mission route only previews a plan; nothing runs without the signed approval.
const ATLAS_PLAN_ASKS: [string, Part[]][] = [
  ["@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet.",
    [part("source", "company", { shape: "records", count: 5 })]],
  ["Find 20 US logistics companies with 50–500 employees. Create a sourcing plan, but don't run it.",
    [part("source", "company", { shape: "records", count: 20 })]],
];
for (const [utterance, parts] of ATLAS_PLAN_ASKS) {
  Deno.test(`a discovery-plan request reaches the ATLAS lead mission (planning only): "${utterance.slice(0, 60)}…"`, async () => {
    const { label, r } = await finalRoute(utterance, parts);
    assertFalse(!!r.draft);
    assertEquals(label, "lead_mission");
  });
}

Deno.test("guard: asking what is disabled, or a do-not-execute request with no plan asked for, stays ORION's answer", async () => {
  for (const utterance of [
    "Find 50 US manufacturers, prepare a plan, and explain which capabilities are disabled. Do not execute anything.",
    "Find 50 US manufacturers. Do not execute anything.",
    "Research 10 competitors and prepare a plan. Do not run it.",
  ]) {
    const parts = /Research/.test(utterance) ? [part("research", "company", { shape: "records", count: 10 })] : [part("source", "company", { shape: "records", count: 50 })];
    const { label } = await finalRoute(utterance, parts);
    assertEquals(label, "converse", utterance);
  }
});

// ── FINDING A · "prepare the discovery plan" is a stage of sourcing, not a content task (2026-12-03) ──
// Readings the model produced live: [source, compose]. The compose part names the run's own plan, so it is
// folded into the sourcing work; a genuinely separate writing objective keeps its compose part.
const plan = (count: number | null = 5) => [part("source", "company", { shape: "records", count }), part("compose", "content", { shape: "artifact", id: "p2" })];
const FINDING_A: [string, Part[][]][] = [
  ["Find 5 manufacturing companies. Prepare the discovery plan first.", [plan(), [part("source", "company", { shape: "records", count: 5 })]]],
  ["Find 5 companies. Create a sourcing plan, but do not execute it.", [plan()]],
  ["Prepare a discovery plan using LeadOcean only.", [[part("compose", "content", { shape: "artifact" })], plan(null)]],
  ["@ATLAS Find 5 US manufacturing companies matching our Company Brain. Prepare the discovery plan first. Do not execute it yet.", [plan()]],
];
for (const [utterance, readings] of FINDING_A) {
  for (const parts of readings) {
    Deno.test(`finding A: "${utterance.slice(0, 55)}…" [${parts.map((p) => p.objective).join(",")}] → ATLAS lead mission, no draft`, async () => {
      const { label, r } = await finalRoute(utterance, parts);
      assertFalse(!!r.draft, "never the drafting path");
      assertFalse(r.request.parts.some((p) => p.objective === "compose"), "the plan is not a separate writing task");
      assertEquals(label, "lead_mission");
    });
  }
}

Deno.test("finding A guard: a genuinely separate content objective keeps its compose part", async () => {
  const utterance = "Find companies and write personalized outreach emails.";
  const parts = [part("source", "company", { shape: "records" }), part("compose", "person", { shape: "artifact", id: "p2" })];
  const { r } = await finalRoute(utterance, parts);
  assert(r.request.parts.some((p) => p.objective === "compose"), "outreach emails stay a content objective");
  assertFalse(r.reasons.includes("plan_is_a_sourcing_stage"));
});

Deno.test("finding A guard: 'explain which capabilities are disabled' stays ORION's conversational answer", async () => {
  const utterance = "Explain which capabilities are disabled. Do not execute anything.";
  for (const parts of [[part("converse", "conversation")], [part("compose", "content", { shape: "artifact" })],
    [part("source", "company", { shape: "records" }), part("compose", "content", { shape: "artifact", id: "p2" })]]) {
    const { label, r } = await finalRoute(utterance, parts);
    assertFalse(r.reasons.includes("plan_is_a_sourcing_stage"));
    assertEquals(label, "converse", `[${parts.map((p) => p.objective).join(",")}]`);
    assertFalse(!!r.draft);
  }
});

Deno.test("finding A guard: research and monitoring parts are never rewritten; a plain 'plan' is not a sourcing plan", async () => {
  const { sourcingPlanStage } = await import("../../../../supabase/functions/_shared/orionIntelligence.ts");
  const req = (parts: Part[]) => ({ parts, ambiguity: [], confidence: 0.9, objective: "x" }) as never;
  assertEquals(sourcingPlanStage(req([part("research", "company"), part("compose", "content", { id: "p2" })]), "Research 10 competitors and prepare a discovery plan."), null);
  assertEquals(sourcingPlanStage(req([part("monitor", "signal"), part("compose", "content", { id: "p2" })]), "Prepare a monitoring plan."), null);
  assertEquals(sourcingPlanStage(req([part("source", "company"), part("compose", "content", { id: "p2" })]), "Find 5 companies and prepare a plan."), null);
});

// Owner's acceptance wordings for finding A (2026-12-03), verbatim, plus the ATLAS handoff's suggested test.
const OWNER_A: [string, Part[][], string][] = [
  ["Find 5 manufacturing companies. Prepare the discovery plan first.", [plan()], "lead_mission"],
  ["Find 5 companies. Prepare a discovery plan using LeadOcean only. Do not execute it yet.", [plan(), [part("source", "company", { shape: "records", count: 5 })]], "lead_mission"],
  ["Create a sourcing plan, but don't run it.", [[part("compose", "content", { shape: "artifact" })], plan(null)], "lead_mission"],
  ["Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first.",
    [[part("source", "company", { shape: "records", count: 5 }), part("compose", "company", { shape: "artifact", id: "p2" })]], "lead_mission"],
];
for (const [utterance, readings, expected] of OWNER_A) {
  for (const parts of readings) {
    Deno.test(`finding A (owner): "${utterance.slice(0, 50)}…" [${parts.map((p) => p.objective).join(",")}] → ${expected}`, async () => {
      const { label, r } = await finalRoute(utterance, parts);
      assertFalse(!!r.draft);
      assertEquals(label, expected);
    });
  }
}

Deno.test("finding A (owner): research-only execution restrictions are unchanged", async () => {
  for (const utterance of ["Research 10 competitors and prepare a plan. Do not run it.", "Research 10 competitors. Prepare a discovery plan, but do not run it."]) {
    for (const parts of [[part("research", "company", { shape: "records", count: 10 })],
      [part("research", "company", { shape: "records", count: 10 }), part("compose", "content", { shape: "artifact", id: "p2" })]]) {
      const { label, r } = await finalRoute(utterance, parts);
      assertFalse(r.reasons.includes("plan_is_a_sourcing_stage"), utterance);
      assertFalse(label === "lead_mission", `${utterance} [${parts.map((p) => p.objective)}] → ${label}`);
    }
  }
});
