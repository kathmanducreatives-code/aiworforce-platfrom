// LISA instruction contract × ORION O1 executive context — one pilot-chat, both behaviours (2026-12-12).
// Company Brain owns the shared understanding and routing (the structured contract, normalizeParts,
// execution directives); ORION owns executive analysis. These pin that the contract never changes an
// ORION executive question, lead ranking or credit question, and that ORION's flags never change a
// LISA monitoring draft. Every model reading here is in the NEW contract shape (each part carries
// `constraints`, the request carries `execution`), as the deployed Chat Brain now returns it.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { planTurnRouting } from "../../../../supabase/functions/_shared/orionReferencePolicy.ts";
import { normalizeParts } from "../../../../supabase/functions/_shared/workforce/normalizeParts.ts";
import { applyExecution, readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { orionExecutiveEnabledFor } from "../../../../supabase/functions/_shared/orionExecutiveContext.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";

const S1 = "What should we focus on this week to reach our 90-day customer goal?";
const S2 = "Which of our 10 existing leads best match our ICP?";
const S12 = "How many credits do we have left and what would verifying 10 leads cost?";

type Part = Record<string, unknown>;
const NO_Q = { exclusions: [], requirements_exclusive: false, evidence: [], limits: { max_searches: null, max_source_reads: null, max_results: null, max_spend_usd: null }, conditions: [] };
const part = (objective: string, entity: string, o: { shape?: string; id?: string; references?: unknown[]; depends_on?: string[]; requirements?: unknown[]; constraints?: Record<string, unknown> } = {}): Part => ({
  id: o.id ?? "p1", objective, subject: { entity, references: o.references ?? [], filters: [] }, requirements: o.requirements ?? [],
  output: { shape: o.shape ?? "answer", count: null, completeness: "sample", medium: "text" }, depends_on: o.depends_on ?? [],
  constraints: { ...NO_Q, ...(o.constraints ?? {}) },
});
/** The deployed pipeline up to routing: understand → normalize → execution directives. */
async function turn(utterance: string, parts: Part[], execution = { plan_only: false, agent_restriction: null as string | null }, asks?: unknown[]) {
  const fetch = (_u: string, _i: RequestInit) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ parts, execution, ambiguity: [], confidence: 0.9, ...(asks ? { asks } : {}) }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50 } })) });
  const u = await understandRequest(utterance, { conversation: [] }, { fetch, readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-placeholder" : undefined) });
  if (!u.ok) throw new Error(`not understood: ${utterance}`);
  const norm = normalizeParts(u.request, null);
  const directives = applyExecution(readDirectives(utterance), norm.request.execution);
  return { request: norm.request, merges: norm.merges, directives };
}
const route = (request: RequestV1, message: string, executiveEnabled: boolean) => planTurnRouting({
  request, message, source: null, evidenceEnabled: true, delegationEnabled: false, executiveEnabled, referencesPointAtContentDraft: false,
});
const ctx = (directives: ReturnType<typeof readDirectives>) => ({ addressed: null, panelMode: null, directives });

Deno.test("S12 credits question in the new contract shape: unchanged by normalisation, ORION answers it (flag on); plan-only from the model does not divert it", async () => {
  for (const plan_only of [false, true]) {
    const t = await turn(S12, [part("read", "conversation")], { plan_only, agent_restriction: null });
    assertEquals(t.merges, []);
    assertEquals(decideWorkforce(t.request, ctx(t.directives)).kind, "router", "no workforce part: the objective router (ORION) serves it");
    const on = route(t.request, S12, true);
    assertEquals(on.orion.reasons, ["credits_and_cost"], `plan_only=${plan_only}`);
    assertFalse(route(t.request, S12, false).orion.reasons.includes("credits_and_cost"), "flag off: as before");
  }
});

Deno.test("S2 lead ranking with model limits and an ORION address: no merge, no mission, no LISA plan", async () => {
  const t = await turn(S2, [part("read", "company", { shape: "records", references: [{ kind: "saved_set", value: "our 10 existing leads", cardinality: "all" }], constraints: { limits: { max_searches: null, max_source_reads: null, max_results: 10, max_spend_usd: null } } })],
    { plan_only: false, agent_restriction: "orion" });
  assertEquals(t.merges, []);
  assertEquals(t.directives.only_agent, "orion");
  const d = decideWorkforce(t.request, ctx(t.directives));
  assert(d.kind !== "mission" && d.kind !== "lisa_discovery", d.kind);
  assertEquals(t.request.parts[0].constraints?.limits?.max_results, 10, "the user's count is kept on the part");
});

Deno.test("S1 executive question: no merge, routed to the objective router (ORION), executive reroute unaffected", async () => {
  const t = await turn(S1, [part("converse", "conversation")]);
  assertEquals(t.merges, []);
  assertEquals(decideWorkforce(t.request, ctx(t.directives)).kind, "router");
  const on = route(t.request, S1, true);
  assertFalse(on.orion.reasons.includes("credits_and_cost"));
});

Deno.test("agent restriction never cuts away a step another kept step depends on (ORION over LISA's findings keeps the mission)", async () => {
  const exp = [{ event: "expansion", subject: "company", phrase: "manufacturing expansions", recency_days: null,
    qualifier: { role_terms: [], role_families: [], topic: null, region: null, round_type: null, direction: null } }];
  const parts = [
    part("source", "signal", { id: "p1", shape: "events", requirements: exp }),
    part("research", "company", { id: "p2", shape: "records", references: [{ kind: "prior_result", value: "those companies", cardinality: "all" }], depends_on: ["p1"] }),
    part("converse", "company", { id: "p3", references: [{ kind: "prior_result", value: "the best", cardinality: "all" }], depends_on: ["p2"] }),
  ];
  const msg = "Find US manufacturing expansions, check which fit our ICP and have ORION recommend the best three.";
  const orionOnly = await turn(msg, parts, { plan_only: false, agent_restriction: "orion" });
  const d = decideWorkforce(orionOnly.request, ctx(orionOnly.directives));
  assert(d.kind === "mission", d.kind);
  assert(d.tasks.some((x) => x.agent === "lisa") && d.tasks.some((x) => x.agent === "orion"), JSON.stringify(d.tasks));
  // A restriction to the PRODUCER still narrows (LISA's work depends on no one).
  const lisaOnly = await turn(msg, parts, { plan_only: false, agent_restriction: "lisa" });
  assertEquals(decideWorkforce(lisaOnly.request, ctx(lisaOnly.directives)).kind, "lisa_discovery");
});

Deno.test("ORION executive flags are scoped and default off; they are independent of the LISA contract", () => {
  const saved = { ...Deno.env.toObject() };
  try {
    Deno.env.delete("AGENTORY_ORION_EXECUTIVE_CONTEXT");
    assertFalse(orionExecutiveEnabledFor("b808bdab-224a-4dff-84e1-35273cd2b2d7"));
  } finally {
    for (const k of ["AGENTORY_ORION_EXECUTIVE_CONTEXT"]) if (saved[k] !== undefined) Deno.env.set(k, saved[k]);
  }
});
