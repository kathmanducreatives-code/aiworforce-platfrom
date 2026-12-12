// LISA P0 round 2 — the instruction CONTRACT, unit by unit (2026-12-12):
//   • the structured understanding carries each part's qualifiers (parser);
//   • normalizeParts: qualifier fragments fold into the part they qualify, fact extraction stays with
//     its discovery, equivalent event discoveries become one scan — and different objectives stay apart;
//   • mergeInstructions: structured qualifiers first, the text reader only narrows;
//   • mixed-use facilities: eligible only when production is explicitly stated; the event's identity
//     (facility class, instance and legacy keys) is unchanged;
//   • planInstructionProblem: an older (unstamped) or self-contradicting plan never runs;
//   • the Signals panel states the same instructions as the chat reply.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { parseRequestStrict } from "../../../../supabase/functions/_shared/requestV1Parser.ts";
import { normalizeParts } from "../../../../supabase/functions/_shared/workforce/normalizeParts.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { decideCategories, mergeInstructions, PLAN_INSTRUCTIONS_VERSION, planInstructionProblem, readMonitoringInstructions } from "../../../../supabase/functions/_shared/monitoringInstructions.ts";
import { buildMonitoringPlan, renderMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { extract, facilityUse } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { eventInstance, legacyDedupeKey } from "../../../../supabase/functions/_shared/lisa/verify.ts";
import { facilityInScope } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { assess } from "../../../../supabase/functions/_shared/lisa/assessment.ts";
import { timingFor } from "../../../../supabase/functions/_shared/lisa/window.ts";
import { planInstructionLines } from "../../../../src/lib/monitoringPlanView.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import type { WatchSubject } from "../../../../supabase/functions/_shared/lisa/types.ts";

// ── helpers ──────────────────────────────────────────────────────────────────────────────────────
type P = Record<string, unknown>;
const part = (id: string, objective: string, entity: string, extra: P = {}) =>
  ({ id, objective, subject: { entity, references: [], filters: [] }, requirements: [], output: { shape: entity === "company" ? "records" : "events", count: null }, depends_on: [], ...extra });
const req = (parts: unknown[], extra: P = {}) => ({ version: "request-v1", utterance: "", objective: "source", ambiguity: [], provenance: {}, confidence: 1,
  authority: { may_spend: false, max_cost_units: null, requires_confirmation: true }, parts, ...extra } as unknown as RequestV1);
const EXP = { requirements: [{ event: "expansion", subject: "company", phrase: "manufacturing expansions" }] };
const ctx = { addressed: null, panelMode: null, directives: readDirectives("") };
const tasksOf = (r: RequestV1) => { const d = decideWorkforce(r, ctx); return d.kind === "mission" ? d.tasks.map((t) => `${t.agent}:${t.capability}`) : [`${d.kind}`]; };

// ── parser: qualifiers and execution survive, and malformed ones are dropped, not fatal ──────────
Deno.test("parser: part constraints and execution are read; unknown kinds degrade, limits are bounded", () => {
  const raw = {
    parts: [{ ...part("part1", "source", "signal", { requirements: [{ event: "expansion", subject: "company", phrase: "plant openings", recency_days: 90,
      qualifier: { role_terms: [], role_families: [], topic: null, region: null, round_type: null, direction: null } }] }),
      output: { shape: "events", count: null, completeness: "sample" },
      constraints: { exclusions: [{ kind: "event", event: "hiring", value: "recruiting" }, { kind: "weird", value: "x" }, { kind: "facility", value: "pure warehouses", event: null }],
        requirements_exclusive: true, evidence: ["investment amount"], limits: { max_searches: 3, max_source_reads: 6, max_results: null, max_spend_usd: -5 }, conditions: ["mixed-use only if production is stated"] } }],
    ambiguity: [], confidence: 0.9, execution: { plan_only: true, agent_restriction: "lisa" },
  };
  const parsed = parseRequestStrict(raw, "Track plant openings…");
  assert(parsed.request, JSON.stringify(parsed.violations));
  const c = parsed.request!.parts[0].constraints!;
  assertEquals(c.exclusions!.map((x) => x.kind), ["event", "facility"], "an unknown kind is dropped, never guessed");
  assertEquals(c.exclusions![0].event, "hiring");
  assertEquals(c.requirements_exclusive, true);
  assertEquals(c.evidence, ["investment amount"]);
  assertEquals([c.limits!.max_searches, c.limits!.max_source_reads], [3, 6]);
  assertEquals(c.limits!.max_spend_usd ?? null, null, "a negative limit is not a limit");
  assertEquals(parsed.request!.execution, { plan_only: true, agent_restriction: "lisa" });
});

// ── normalizeParts ──────────────────────────────────────────────────────────────────────────────
Deno.test("normalize: discovery + fact extraction on its events is ONE LISA part (no ATLAS step)", () => {
  const r = req([part("a", "source", "signal", { ...EXP, constraints: { evidence: ["investment amount"] } }),
    part("b", "research", "signal", { subject: { entity: "signal", references: [{ kind: "prior_result", value: "them", cardinality: "all" }], filters: [] }, depends_on: ["a"], constraints: { evidence: ["jobs"] } })]);
  const n = normalizeParts(r, null);
  assertEquals(n.request.parts.map((p) => p.id), ["a"]);
  assertEquals(n.merges, [{ into: "a", from: "b", why: "fact_extraction" }]);
  assertEquals(n.request.parts[0].constraints!.evidence, ["investment amount", "jobs"], "the evidence asked on either part stays with the scan");
  assertEquals(tasksOf(n.request), ["lisa_discovery"]);
});
Deno.test("normalize: a scope fragment no work ask points at folds into the discovery it qualifies (its exclusions kept)", () => {
  const r = req([part("a", "source", "signal", EXP),
    part("b", "source", "signal", { requirements: [{ event: "expansion", subject: "company", phrase: "warehouse-only expansions" }],
      constraints: { exclusions: [{ kind: "facility", value: "warehouse-only expansions" }] } })]);
  const n = normalizeParts(r, [{ kind: "discover_new", part_id: "a" }, { kind: "instruction", part_id: "b" }]);
  assertEquals(n.request.parts.length, 1);
  assertEquals(n.merges[0].why, "scope_fragment");
  assertEquals(n.request.parts[0].constraints!.exclusions!.map((x) => x.value), ["warehouse-only expansions"]);
});
Deno.test("normalize: equivalent event discoveries merge; the tighter limit wins; dependants are re-pointed", () => {
  const r = req([part("a", "source", "signal", { ...EXP, constraints: { limits: { max_searches: 6 } } }),
    part("b", "source", "signal", { ...EXP, constraints: { limits: { max_searches: 3 } } }),
    part("c", "converse", "signal", { subject: { entity: "signal", references: [{ kind: "prior_result", value: "them", cardinality: "all" }], filters: [] }, depends_on: ["b"], output: { shape: "answer", count: null } })]);
  // a and b carry different limits → incompatible as written; equal-limit duplicates do merge:
  const same = req([part("a", "source", "signal", EXP), part("b", "source", "signal", EXP), (r.parts[2] as unknown)]);
  const n = normalizeParts(same, null);
  assertEquals(n.request.parts.map((p) => p.id), ["a", "c"]);
  assertEquals(n.request.parts[1].depends_on, ["a"]);
  const bare = req([part("a", "source", "signal", EXP), part("b", "source", "signal", { ...EXP, constraints: { limits: { max_searches: 3 } } })]);
  assertEquals(normalizeParts(bare, null).request.parts[0].constraints!.limits!.max_searches, 3);
  assertEquals(normalizeParts(r, null).request.parts.length, 3, "two differently-limited scans stay two objectives");
});
Deno.test("normalize: different objectives stay apart (Ohio expansions vs Texas funding; company discovery vs event discovery; ATLAS research; ORION)", () => {
  const ohio = part("a", "source", "signal", { ...EXP, subject: { entity: "signal", references: [], filters: [{ field: "geography", op: "eq", value: "Ohio" }] } });
  const texas = part("b", "source", "signal", { requirements: [{ event: "funding", subject: "company", phrase: "funding rounds" }], subject: { entity: "signal", references: [], filters: [{ field: "geography", op: "eq", value: "Texas" }] } });
  assertEquals(normalizeParts(req([ohio, texas]), null).request.parts.length, 2);
  const mixed = req([part("a", "source", "signal", EXP), part("b", "source", "company", { output: { shape: "records", count: 20 } })]);
  assertEquals(normalizeParts(mixed, [{ kind: "discover_new", part_id: "a" }, { kind: "discover_new", part_id: "b" }]).request.parts.length, 2);
  const genuine = req([part("a", "source", "signal", EXP),
    part("b", "research", "company", { subject: { entity: "company", references: [{ kind: "prior_result", value: "those companies", cardinality: "all" }], filters: [] }, depends_on: ["a"] }),
    part("c", "converse", "company", { subject: { entity: "company", references: [{ kind: "prior_result", value: "best", cardinality: "all" }], filters: [] }, depends_on: ["b"], output: { shape: "answer", count: 3 } })]);
  const n = normalizeParts(genuine, [{ kind: "discover_new", part_id: "a" }, { kind: "qualify", part_id: "b" }, { kind: "evaluate_recommend", part_id: "c" }]);
  assertEquals(n.merges, []);
  const tasks = tasksOf(n.request);
  for (const t of ["lisa:market_event_discovery", "atlas:company_verification", "orion:opportunity_evaluation"]) assert(tasks.includes(t), JSON.stringify(tasks));
  assertEquals(tasks.filter((t) => t.startsWith("lisa:")).length, 1);
});

// ── mergeInstructions: structured first, text only narrows ───────────────────────────────────────
Deno.test("merge: structured exclusions, only-list and limits apply even when the words don't; the text can still narrow", () => {
  const text = readMonitoringInstructions("Track plant openings; leave recruiting aside; three lookups at most.");
  assertEquals(text.excluded_categories, [], "the text reader cannot read this paraphrase");
  const m = mergeInstructions(text, { exclusions: [{ kind: "event", event: "hiring", value: "recruiting" }], limits: { max_searches: 3 } }, [{ event: "expansion", phrase: "plant openings" }]);
  assertEquals(m.excluded_categories, ["hiring"]);
  assertEquals(m.max_searches, 3);
  const both = mergeInstructions(readMonitoringInstructions("Maximum 2 searches."), { limits: { max_searches: 5 } }, []);
  assertEquals(both.max_searches, 2, "the lower limit wins");
  const only = mergeInstructions(readMonitoringInstructions("x"), { requirements_exclusive: true }, [{ event: "expansion", phrase: "plants" }]);
  assertEquals(only.only_categories, ["expansion"]);
  assertEquals(mergeInstructions(readMonitoringInstructions("x"), { requirements_exclusive: true }, []).only_categories, null, "an only-flag without requirements restricts nothing");
  const cats = decideCategories({ message: "Funding is interesting but cover plant expansions and nothing more", requirements: [{ event: "expansion", phrase: "plant expansions" }, { event: "funding", phrase: "Funding" }],
    declared: ["hiring", "technology"], ready: () => true, instructions: only });
  assertEquals(cats.categories, ["expansion"]);
  assertEquals(cats.left_out, [{ category: "funding", reason: "not_in_only_list" }]);
});
Deno.test("plan: requested evidence is kept with the baseline; Brain evidence only fills an unspecified request; limits never raise the deployment cap", () => {
  const r = (constraints?: P) => req([{ ...part("p", "monitor", "market", EXP), ...(constraints ? { constraints } : {}) }]);
  const base = { message: "Find US manufacturing expansions", targeting: { industries: ["Manufacturing"], locations: ["United States"], excluded_industries: [], evidence_requirements: ["source_url", "event_date", "employee_count"] } as never,
    readiness: { lisa: true, jobs: false, fixture_mode: false, source_reading: true } };
  const asked = buildMonitoringPlan({ ...base, request: r({ evidence: ["investment amount"], limits: { max_searches: 50 } }) });
  assert(asked.ok);
  assertEquals(asked.plan.constraints.evidence_requirements, ["source_url", "event_date", "investment amount"]);
  assertEquals(asked.plan.constraints.evidence_basis, "request");
  assert(asked.plan.estimated_usage.max_searches_per_scan <= 3, "a high user limit never raises the per-category cap");
  const unspecified = buildMonitoringPlan({ ...base, request: r() });
  assert(unspecified.ok);
  assertEquals(unspecified.plan.constraints.evidence_requirements, ["source_url", "event_date", "employee_count"]);
  assertEquals(unspecified.plan.constraints.evidence_basis, "company_brain");
  assertEquals(unspecified.plan.scope!.instructions_version, PLAN_INSTRUCTIONS_VERSION);
  const text = renderMonitoringPlan(asked.plan);
  assertFalse(/independently verified/i.test(text), text);
});

// ── mixed-use facilities ────────────────────────────────────────────────────────────────────────
Deno.test("facility use: production must be STATED; the bare word 'manufacturing' is not proof", () => {
  const cases: Array<[string, string, string]> = [
    ["Acme opens new manufacturing plant in Ohio", "plant", "manufacturing"],
    ["Acme opens 200,000 sq ft warehouse in Ohio", "distribution_center", "distribution"],
    ["Acme, a manufacturing company, opens a distribution center in Ohio", "distribution_center", "distribution"],
    ["Acme opens Ohio site combining a warehouse with new production lines", "distribution_center", "mixed_confirmed"],
    ["Acme opens mixed-use facility in Ohio", "site", "unresolved"],
    ["Acme opens manufacturing and distribution facility in Ohio", "plant", "unresolved"],
    ["Acme opens new facility in Ohio", "site", "unresolved"],
  ];
  for (const [text, facility, want] of cases) assertEquals(facilityUse([text], facility), want, text);
});
const subject: WatchSubject = { kind: "market", domain: null, name: "ICP", origin: "icp", categories: ["expansion"], cadence_minutes: 10080,
  scope: { industries: ["Manufacturing"], geographies: ["United States"] } };
const hit = (title: string, description: string) => ({ url: `https://news.example/${encodeURIComponent(title).slice(0, 30)}`, title, description, published_at: "2026-11-25", kind: "news" as const });
Deno.test("mixed-use: scope eligibility follows stated production; the event identity (facility class, instance and legacy keys) is unchanged", () => {
  const plantOnly = { facility_types: ["plant"], excluded_facility_types: ["distribution_center"] };
  const obs = (t: string, d: string) => extract(hit(t, d), subject, "expansion").observations[0];
  const mixed = obs("Acme Foods Opens New Facility in Columbus, Ohio", "The site combines a warehouse with new production lines for its sauces.");
  const pure = obs("Acme Foods Opens New Warehouse in Columbus, Ohio", "The 200,000 square foot warehouse will serve the Midwest.");
  const unclear = obs("Acme Foods Opens Mixed-Use Distribution Center in Columbus, Ohio", "The mixed-use site opens in March.");
  assert(mixed && pure && unclear, "the extractor found all three");
  assertEquals(mixed.attributes.facility_use, "mixed_confirmed");
  assertEquals(pure.attributes.facility_use, "distribution");
  assertEquals(unclear.attributes.facility_use, "unresolved");
  assertEquals([facilityInScope(mixed, plantOnly), facilityInScope(pure, plantOnly), facilityInScope(unclear, plantOnly)], [true, false, true],
    "mixed with production: eligible; warehouse-only: excluded; unclear: kept for reading");
  // Identity: the new attribute never enters the keys.
  for (const o of [mixed, pure, unclear]) {
    const without = { ...o, attributes: { ...o.attributes } }; delete (without.attributes as P).facility_use;
    assertEquals(eventInstance(o, "2026-12-01T00:00:00Z"), eventInstance(without, "2026-12-01T00:00:00Z"));
    assertEquals(legacyDedupeKey(o, "company", "facility_expansion", "2026-12-01T00:00:00Z"), legacyDedupeKey(without, "company", "facility_expansion", "2026-12-01T00:00:00Z"));
  }
  assertEquals(mixed.attributes.facility, "distribution_center", "the facility CLASS is unchanged (so historical events keep merging)");
  // Older observations (no facility_use) are judged exactly as before.
  const legacy = { ...pure, attributes: { facility: "distribution_center" } };
  assertEquals(facilityInScope(legacy, plantOnly), false);
  assertEquals(facilityInScope({ ...legacy, attributes: { facility: "plant" } }, plantOnly), true);
});
Deno.test("mixed-use assessment: confirmed → no mismatch; warehouse-only → mismatch; unclear → an open gap, not a pass", () => {
  const base = { company: "Acme", verification: { level: "single_source" as const, independent_sources: 1 }, facts: null,
    timing: timingFor({ window: null, date: "2026-11-25", precision: "day", source: "snippet" }),
    target: { size: null, geographies: [], facility_types: ["plant"], excluded_facility_types: ["distribution_center"] } };
  const a = (facility: string, facility_use: string | null) => assess({ ...base, facility, facility_use } as never).icp_fit;
  assertEquals(a("distribution_center", "mixed_confirmed").status, "pending");
  assert(a("distribution_center", "mixed_confirmed").confirmed.some((x) => /production there/.test(x)));
  assertEquals(a("distribution_center", "distribution").status, "mismatch");
  assertEquals(a("distribution_center", null).status, "mismatch", "older observations: as before");
  const unclear = a("distribution_center", "unresolved");
  assertEquals(unclear.status, "pending");
  assert(unclear.gaps.some((g) => /not established/.test(g)), JSON.stringify(unclear));
});

// ── the run guard and the UI ────────────────────────────────────────────────────────────────────
Deno.test("run guard: unstamped drafts and self-contradicting scopes are refused; a stamped coherent plan passes", () => {
  const stamped = { instructions_version: PLAN_INSTRUCTIONS_VERSION };
  assertEquals(planInstructionProblem({ signal_categories: ["expansion"], target: {} })?.code, "plan_predates_instruction_contract");
  assertEquals(planInstructionProblem({ signal_categories: ["expansion", "hiring"], target: { scope: { ...stamped, excluded_categories: ["hiring"] } } })?.code, "excluded_category_watched");
  assertEquals(planInstructionProblem({ signal_categories: ["expansion"], target: { scope: { ...stamped, facility_types: ["plant", "distribution_center"], excluded_facility_types: ["distribution_center"] } } })?.code, "excluded_facility_in_scope");
  assertEquals(planInstructionProblem({ signal_categories: ["expansion"], target: { scope: { ...stamped, max_searches: -1 } } })?.code, "limit_invalid");
  assertEquals(planInstructionProblem({ signal_categories: ["expansion"], target: { scope: { ...stamped, excluded_categories: ["hiring"], facility_types: ["plant"], max_searches: 3 } } }), null);
});
Deno.test("Signals panel lines state the plan's explicit instructions (same stored fields as the chat reply)", () => {
  const lines = planInstructionLines({
    target: { scope: { window_days: 90, facility_types: ["plant"], excluded_facility_types: ["distribution_center"], mixed_use_requires_manufacturing: true,
      left_out: [{ category: "hiring", reason: "excluded_by_user" }], max_searches: 3, max_source_reads: 6 } },
    constraints: { request_exclusions: ["Exclude technology adoption and hiring"], evidence_requirements: ["source_url", "event_date", "investment amount"], evidence_basis: "request" },
  });
  assertEquals(lines, [
    "Excluded by the request: Exclude technology adoption and hiring",
    "Not watched: Hiring (you excluded it)",
    "Time window: last 90 days",
    "Facilities: manufacturing plants; not warehouse / distribution sites",
    "Mixed-use sites: only when the source confirms manufacturing there",
    "Your limits: 3 searches, 6 source reads per scan",
    "Evidence required: source_url, event_date, investment amount",
  ]);
  assertEquals(planInstructionLines({ target: {}, constraints: null }), []);
});
