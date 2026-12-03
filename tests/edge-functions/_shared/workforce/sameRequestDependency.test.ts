// SAME-REQUEST DEPENDENCY ≠ PREVIOUS RESULT (hosted diagnostic, Brain TEST, 2026-12-03).
//
// The long ATLAS prompt came back from the model with part2 referring to
// `prior_result: "companies found in part1"`. A prior_result is resolved against
// EARLIER TURNS, so a fresh conversation hit `no_prior_results` and pilot-chat
// asked "which company do you mean?" (route referent_unresolved). The parser now
// turns a reference that names another part of the SAME request into
// `depends_on`; genuine back-references, the provider restriction and the spend
// gates are unchanged. Real parser → real reference policy → real router.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { understandRequest } from "../../../../supabase/functions/_shared/chatBrain.ts";
import { parseRequestStrict, namedSiblingPart } from "../../../../supabase/functions/_shared/requestV1Parser.ts";
import { routeRequest } from "../../../../supabase/functions/_shared/objectiveRouter.ts";
import { bindRoute } from "../../../../supabase/functions/_shared/chatBrainBinding.ts";
import { planTurnRouting } from "../../../../supabase/functions/_shared/orionReferencePolicy.ts";
import { providerOnlyCue } from "../../../../supabase/functions/_shared/missionContract/semanticClasses.ts";
import type { ReferentSource } from "../../../../supabase/functions/_shared/referentBinding.ts";

type Part = Record<string, unknown>;
const part = (id: string, objective: string, entity: string, o: { shape?: string; count?: number | null; refs?: unknown[]; deps?: string[] } = {}): Part => ({
  id, objective, subject: { entity, references: o.refs ?? [], filters: [] }, requirements: [],
  output: { shape: o.shape ?? "records", count: o.count ?? null, completeness: "sample", medium: "text" }, depends_on: o.deps ?? [],
});
const SAME = (v = "companies found in part1") => [{ kind: "prior_result", value: v, cardinality: "all" }];
const PRIOR = [{ kind: "prior_result", value: "these companies", cardinality: "all" }];
const PRIOR_SET: ReferentSource = { message_id: "m1", entities: [
  { label: "Hyperbound", domain: "hyperbound.ai" }, { label: "Laminar", domain: "laminar.run" }] };

async function understood(u: string, parts: Part[]) {
  const fetch = (_u: string, _i: RequestInit) => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify({
    choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ parts, ambiguity: [], confidence: 0.9 }) } }],
    usage: { prompt_tokens: 100, completion_tokens: 50 } })) });
  const r = await understandRequest(u, { conversation: [] }, { fetch, readEnv: (k) => (k === "OPENAI_API_KEY" ? "test-placeholder" : undefined) });
  if (!r.ok) throw new Error(`not understood: ${u}`);
  return r.request;
}

/** pilot-chat's order: understanding → reference policy (may ask) → router → binder. */
async function finalRoute(u: string, parts: Part[], source: ReferentSource | null = null) {
  const request = await understood(u, parts);
  const t = planTurnRouting({ request, message: u, source, evidenceEnabled: true, delegationEnabled: false });
  if (t.ask) return { label: "referent_unresolved", t, request, route: null };
  if (t.orion.draft) return { label: "orion_draft", t, request, route: null };
  const route = routeRequest(t.orion.request, { spendAllowed: true, confirmationRequired: true, bindings: t.resolution.bindings });
  const b = bindRoute(route);
  return { label: b.kind === "read" ? "read" : route.kind === "converse" ? "converse" : b.kind === "reply" ? "blocked" : route.kind, t, request, route };
}

const LONG = "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first.";
const LONG_LO = "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet.";

// Readings the model plausibly returns for the long prompt, each with the hosted part2 reference.
const HOSTED_READINGS: Record<string, Part[]> = {
  "source+research": [part("part1", "source", "company", { count: 5 }), part("part2", "research", "company", { refs: SAME() })],
  "source+compose": [part("part1", "source", "company", { count: 5 }), part("part2", "compose", "content", { shape: "artifact", refs: SAME() })],
  "source+source": [part("part1", "source", "company", { count: 5 }), part("part2", "source", "company", { count: 5, refs: SAME() })],
  "source+read": [part("part1", "source", "company", { count: 5 }), part("part2", "read", "company", { shape: "answer", refs: SAME() })],
};

Deno.test("THE HOSTED FAILURE: part2 → 'companies found in part1' is a dependency on part1, never a previous-result question", async () => {
  for (const [name, parts] of Object.entries(HOSTED_READINGS)) {
    const r = await finalRoute(LONG, parts);
    assert(r.label !== "referent_unresolved", `${name}: asked ${r.t.ask?.question} (${r.t.decision})`);
    assertFalse((r.t.resolution.failures ?? []).some((f) => f.reason === "no_prior_results"), `${name}: no no_prior_results`);
    const p2 = r.request.parts.find((p) => p.id === "part2")!;
    assertEquals(p2.depends_on, ["part1"], `${name}: part2 depends on part1`);
    assertEquals((p2.subject.references ?? []).filter((x) => x.kind === "prior_result").length, 0, `${name}: no prior_result left`);
    assertEquals(r.t.references.length, 0, `${name}: the policy sees no back-reference`);
  }
  // The sourcing readings reach the mission (the card), still behind confirmation.
  for (const name of ["source+research", "source+compose", "source+source"]) {
    const r = await finalRoute(LONG, HOSTED_READINGS[name]);
    assertEquals(r.label, "lead_mission", name);
    assertEquals(r.route!.may_spend, true, `${name}: may spend only after Start`);
  }
});

Deno.test("the same holds in a conversation that DOES have earlier results: part1's output is not replaced by the old set", async () => {
  const r = await finalRoute(LONG, HOSTED_READINGS["source+research"], PRIOR_SET);
  assertEquals(r.label, "lead_mission");
  assertEquals(r.t.resolution.bindings.length, 0, "nothing is bound to the earlier companies");
});

Deno.test("GENUINE HISTORY is unchanged: 'these companies' still binds to the earlier result, or asks when there is none", async () => {
  const u = "Research these companies for hiring activity.";
  const parts = [part("p1", "research", "company", { refs: PRIOR })];
  const none = await finalRoute(u, parts);
  assertEquals(none.label, "referent_unresolved");
  assertEquals(none.t.resolution.failures[0].reason, "no_prior_results");
  const bound = await finalRoute(u, parts, PRIOR_SET);
  assert(bound.label !== "referent_unresolved");
  assert(bound.t.resolution.bindings.length > 0, "bound to the displayed set");
  // A multi-part request whose history reference names no part keeps it as history.
  const mixed = await finalRoute("Find similar companies to these and research them.",
    [part("part1", "source", "company", { count: 5 }), part("part2", "research", "company", { refs: PRIOR })]);
  assertEquals(mixed.label, "referent_unresolved");
  assertEquals(mixed.request.parts[1].depends_on, []);
});

Deno.test("the provider restriction and the approval gate survive the rewrite", async () => {
  const r = await finalRoute(LONG_LO, HOSTED_READINGS["source+research"]);
  assert(r.label !== "referent_unresolved");
  assertEquals(providerOnlyCue(r.request.utterance)?.provider, "leadocean", "the restriction is read from the user's words, untouched");
  assertEquals(r.request.utterance, LONG_LO);
  assertEquals(r.request.authority.may_spend, false, "the parser never grants spend");
  assertEquals(r.request.authority.requires_confirmation, true);
});

Deno.test("parser: only an exact, identifier-like sibling id converts; self, ambiguous, plain-word and numeric look-alikes stay prior_result", () => {
  const ids = [{ id: "part1" }, { id: "part2" }, { id: "part10" }, { id: "companies" }];
  assertEquals(namedSiblingPart("companies found in part1", "part2", ids), "part1");
  assertEquals(namedSiblingPart("the results of part 1", "part2", ids), "part1");
  assertEquals(namedSiblingPart("output of PART_1", "part2", ids), "part1");
  assertEquals(namedSiblingPart("companies from part10", "part2", ids), "part10", "part10 is not part1");
  assertEquals(namedSiblingPart("companies found in part2", "part2", ids), null, "a part never depends on itself");
  assertEquals(namedSiblingPart("companies in part1 and part10", "part2", ids), null, "ambiguous → history (asks)");
  assertEquals(namedSiblingPart("those companies", "part2", ids), null, "a plain-word id never matches");
  assertEquals(namedSiblingPart("the counterpart1 list", "part2", ids), null, "inside a longer word is not a match");

  const parsed = parseRequestStrict({ parts: [
    part("p1", "source", "company", { count: 5 }),
    part("p2", "research", "company", { refs: [...SAME("the companies from p1"), ...PRIOR] }),
  ], ambiguity: [], confidence: 0.9 }, LONG);
  const p2 = parsed.request!.parts[1];
  assertEquals(p2.depends_on, ["p1"]);
  assertEquals(p2.subject.references.map((x) => x.value), ["these companies"], "a genuine back-reference on the same part is kept");
  assert(parsed.repairs.includes("same_request_reference_to_dependency:p2->p1"), "the rewrite is reported");
});

Deno.test("parser: a rewrite that would create a cycle is refused, never scheduled", () => {
  const parsed = parseRequestStrict({ parts: [
    part("p1", "source", "company", { count: 5, deps: ["p2"] }),
    part("p2", "research", "company", { refs: SAME("companies found in p1") }),
  ], ambiguity: [], confidence: 0.9 }, LONG);
  assertEquals(parsed.request, null);
  assertEquals(parsed.violations, ["cyclic_dependency"]);
});

Deno.test("research of what THIS request sources is a qualification stage: a discovery mission, not 'which company?' and not a named-entity investigation", async () => {
  const r = await finalRoute(LONG, HOSTED_READINGS["source+research"]);
  assertEquals(r.label, "lead_mission");
  assertEquals(r.route!.reason, "discovery");
  assertEquals((r.route as { lead: { proposal: { known_companies: unknown[] } } }).lead.proposal.known_companies.length, 0, "no company is invented");
});

Deno.test("the identity guard still holds: research with no name and no same-request source asks, it never buys discovery", async () => {
  const lone = await finalRoute("Research them for hiring activity.", [part("p1", "research", "company")]);
  assertEquals(lone.label, "blocked");
  assertEquals(lone.route!.reason, "lead_projection_refused:research_without_identity");
  // A dependency on a NON-source part (a read) gives no identity either.
  const onRead = await finalRoute("Show my saved accounts, then research the ones found in part1.",
    [part("part1", "read", "company", { shape: "answer" }), part("part2", "research", "company", { refs: SAME() })]);
  assertEquals(onRead.label, "blocked");
  assertEquals(onRead.route!.reason, "lead_projection_refused:research_without_identity");
});

// ── COMBINED ACCEPTANCE (with ATLAS f9ce0e3e): both previously failing hosted prompts, verbatim ──
const OWNER_LONG = "@ATLAS Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare a discovery plan using LeadOcean only. Do not execute it yet.";
const OWNER_SHORT = "Create a LeadOcean-only discovery plan for 5 US manufacturing companies with 10–200 employees. Planning only.";

Deno.test("both hosted prompts reach the ATLAS mission card in a NEW conversation: no previous-result question, the restriction intact, nothing approved", async () => {
  const readings: [string, Part[]][] = [
    [OWNER_LONG, HOSTED_READINGS["source+research"]],
    [OWNER_LONG, HOSTED_READINGS["source+compose"]],
    [OWNER_LONG, [part("part1", "source", "company", { count: 5 })]],
    [OWNER_SHORT, [part("part1", "source", "company", { count: 5 })]],
    [OWNER_SHORT, [part("part1", "source", "company", { count: 5 }), part("part2", "compose", "content", { shape: "artifact", refs: SAME() })]],
    [OWNER_SHORT, [part("p1", "compose", "content", { shape: "artifact" })]],
  ];
  for (const [u, parts] of readings) {
    const r = await finalRoute(u, parts);
    const tag = `${u.slice(0, 20)} / ${parts.map((p) => p.objective).join("+")}`;
    assertEquals(r.label, "lead_mission", `${tag}: ${r.t.ask?.question ?? r.route?.reason}`);
    assertFalse(r.t.resolution.failures.some((f) => f.reason === "no_prior_results"), tag);
    assertEquals(providerOnlyCue(u)?.provider, "leadocean", `${tag}: the restriction is read from the words`);
    assertEquals(r.request.authority.may_spend, false, tag);
  }
});

Deno.test("the plan-only exception widens ONLY for research of same-request results: other paid work under 'do not execute' is still ORION's answer", async () => {
  // Research of a NAMED company, "do not run it": held, never a plan.
  const named = await finalRoute("Prepare a plan to research Acme Robotics for hiring. Do not execute it yet.",
    [part("p1", "research", "company", { refs: [{ kind: "named", value: "Acme Robotics", cardinality: "one" }] })]);
  assertEquals([named.label, named.t.orion.reroute], ["converse", "held_records"]);
  // Research that names part1 but part1 is NOT a source: no exception.
  const onRead = await finalRoute("Prepare a plan: show my accounts, then research the ones found in part1. Do not execute it yet.",
    [part("part1", "read", "company", { shape: "answer" }), part("part2", "research", "company", { refs: SAME() })]);
  assertEquals(onRead.t.orion.reroute, "held_records");
  // Asking what is disabled stays ORION's explanation, whatever the reading.
  const limits = await finalRoute("Find 5 manufacturers and check them for hiring, but explain what is disabled first. Do not execute anything.",
    HOSTED_READINGS["source+research"]);
  assert(limits.t.orion.reroute !== null, `ORION explains: ${limits.label}`);
});
