// Company Brain · Strategic Intelligence — pure, unwired modules (2026-12-24).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { geoRelation, industryRelation, objectiveOf, placesIn, triggerTypesIn } from "../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { daysLeft, parseGoal, parseGoals } from "../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { businessUnderstanding, triggerPriorities } from "../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import { learnFromDecisions, LEARNING_THRESHOLDS, type BrainScope, type DecisionEvent } from "../../supabase/functions/_shared/brainStrategy/decisionLearning.ts";
import { commercialRelevance, DEFAULT_WEIGHTS, resolveWeights } from "../../supabase/functions/_shared/brainStrategy/commercialRelevance.ts";
import { compileAgentContext, lisaResearchIntents } from "../../supabase/functions/_shared/brainStrategy/agentContext.ts";
import { proposalError } from "../../supabase/functions/_shared/brainMemoryModel.ts";

const NOW = new Date("2026-12-24T12:00:00Z");

// Two deliberately NON-manufacturing businesses: vertical neutrality is the point.
const LOGISTICS_SAAS = {
  company_summary: { product_name: "DockFlow", description: "Dock scheduling software for warehouses", value_prop: "Cut truck wait times by half" },
  target_customer: { industries: ["Logistics", "Warehousing"], segments: ["3PLs"], geography: ["Midwest", "Texas"], business_models: [], company_size: { min: 50, max: 1000 }, categories: [], maturity_stage: [] },
  buyer_personas: { titles: ["VP Operations", "Warehouse Manager"], seniority: [], departments: [] },
  pain_points: ["Trucks waiting hours at the dock", "Manual appointment spreadsheets"],
  triggers: { declared: ["opening a new warehouse", "migrating to a new WMS"], hiring: ["Warehouse Manager"], funding: [], technology: [], competitor: [], workflow_pain: ["detention fees rising"] },
  jobs_to_watch: ["Dock Supervisor"],
  disqualifiers: { industries: ["Restaurants"], keywords: [], industries_explicit: [], industries_generic: [], company_types: [], titles: [], domains: [] },
  positioning: { promise: "", proof_themes: ["Used by 40 3PLs"], ctas: [], banned_claims: [] },
  normalized: { positioning: { promise: "", differentiators: ["Carrier self-scheduling"], use_cases: ["Dock appointments"], proof_points: [], offer: "", pricing: "", avoid_positioning: [] } },
  negative_examples: [],
};
const CU_CONSULTANCY = {
  company_summary: { description: "Compliance consulting for credit unions" },
  target_customer: { industries: ["Credit unions"], segments: [], geography: ["United States"], business_models: [], company_size: {}, categories: [], maturity_stage: [] },
  buyer_personas: { titles: ["Chief Risk Officer"], seniority: [], departments: [] },
  pain_points: ["New NCUA rules"],
  triggers: { declared: ["new regulation takes effect", "appoints a new CEO", "announces a merger"], hiring: [], funding: [], technology: [], competitor: [], workflow_pain: [] },
};

// ─────────────────────────────────────────────────────────────── concepts ──

Deno.test("concepts: places resolve through the hierarchy, unknown is not a negative", () => {
  assertEquals(geoRelation("Fort Scott, Kan.", "Midwest"), "within");
  assertEquals(geoRelation("Columbus, OH", "Midwest"), "within");
  assertEquals(geoRelation("Chicago", "United States"), "within");
  assertEquals(geoRelation("Oslo, Norway", "Nordics"), "within");
  assertEquals(geoRelation("Austin, Texas", "Midwest"), "outside");
  assertEquals(geoRelation("Atlantis", "Midwest"), "unknown");
  // A LARGER place is not evidence either way.
  assertEquals(geoRelation("United States", "Midwest"), "unknown");
  assert(!placesIn("Washington, D.C.").includes("washington"));
});

Deno.test("concepts: industries use the existing family taxonomy", () => {
  assertEquals(industryRelation("Software Development", "B2B SaaS"), "within");
  assertEquals(industryRelation("Restaurants", "B2B SaaS"), "outside");
  assertEquals(industryRelation("Widgets", "B2B SaaS"), "unknown");
  assertEquals(industryRelation("Credit Union", "Banking"), "within");
});

Deno.test("concepts: trigger types and objectives are recognised vertical-neutrally", () => {
  assertEquals(triggerTypesIn("opening a new warehouse"), ["expansion"]);
  assertEquals(triggerTypesIn("raised a Series B"), ["funding"]);
  assertEquals(triggerTypesIn("appoints a new CEO"), ["leadership_change"]);
  assertEquals(triggerTypesIn("migrating to a new WMS").includes("technology"), true);
  assertEquals(objectiveOf("Win 10 new logistics customers in the Midwest by Q2 2027"), "acquire_customers");
  assertEquals(objectiveOf("Track competitor pricing changes"), "monitor_competitors");
  assertEquals(objectiveOf("Enter the Nordic market"), "enter_market");
});

// ─────────────────────────────────────────────────────────────── goals ──

Deno.test("goal model: free text becomes objective, targets, metric and horizon", () => {
  const g = parseGoal({ text: "Win 10 new logistics customers in the Midwest with 50-500 employees by Q2 2027", source: "profile goals.gtm" }, NOW);
  assertEquals(g.objective, "acquire_customers");
  assertEquals(g.metric, { count: 10, unit: "customer" });
  assertEquals(g.horizon, { deadline: "2027-06-30", basis: "quarter", anchor: "load_time" });
  assertEquals(g.targets.places, ["midwest"]);
  assertEquals(g.targets.company_size, { min: 50, max: 500 });
  assert(g.targets.industries.some((i) => i.families.includes("logistics")));
  assertEquals(g.confidence, "high");
  assertEquals(daysLeft(g, NOW), 188);
});

Deno.test("goal model: nothing is invented for a vague goal; duplicates kept once", () => {
  const g = parseGoal({ text: "Be more awesome", source: "x" }, NOW);
  assertEquals(g.objective, "unknown");
  assertEquals(g.confidence, "low");
  assertEquals(g.targets, { industries: [], places: [], company_size: null, named_companies: [] });
  assertEquals(g.horizon, null);
  const gs = parseGoals([{ text: "Enter the Nordic market", source: "a" }, { text: "enter the  nordic market", source: "b" }], NOW);
  assertEquals(gs.length, 1);
  assertEquals(gs[0].source, "a");
  assertEquals(gs[0].targets.places, ["nordics"]);
});

Deno.test("goal model: relative horizons and named companies", () => {
  const g = parseGoal({ text: "Book 20 demos in 90 days with accounts like Acme Freight and Globex", source: "x" }, NOW);
  assertEquals(g.horizon?.basis, "relative");
  assertEquals(g.horizon?.deadline, "2027-03-24");
  assertEquals(g.metric, { count: 20, unit: "demo" });
  assertEquals(g.targets.named_companies, ["Acme Freight", "Globex"]);
});

// ─────────────────────────────────────────────────────── business model ──

Deno.test("business understanding: triggers are typed with provenance and collection status", () => {
  const u = businessUnderstanding(LOGISTICS_SAAS);
  assertEquals(u.level, "working");
  assert(u.buying_triggers.some((t) => t.type === "expansion" && t.source === "triggers.declared" && t.collected));
  assert(u.buying_triggers.some((t) => t.type === "technology"));
  assert(u.buying_triggers.some((t) => t.type === "hiring" && t.phrase === "Warehouse Manager"));
  assertEquals(u.untyped_triggers, [{ phrase: "detention fees rising", source: "triggers.workflow_pain" }]);
  assertEquals(u.offer.products, ["DockFlow"]);
  assertEquals(u.offer.summary, "Cut truck wait times by half");
  assert(u.offer.differentiators.includes("Carrier self-scheduling"));
  assertEquals(u.watch_roles.sort(), ["Dock Supervisor", "Warehouse Manager"]);
  assertEquals(triggerPriorities(u)[0].type, "expansion");
});

Deno.test("business understanding: uncollected triggers and empty Brains are reported as gaps, never invented", () => {
  const cu = businessUnderstanding(CU_CONSULTANCY);
  assert(cu.buying_triggers.some((t) => t.type === "regulatory" && !t.collected));
  assert(cu.buying_triggers.some((t) => t.type === "leadership_change" && t.collected));
  const empty = businessUnderstanding({});
  assertEquals(empty.level, "none");
  assertEquals(empty.buying_triggers, []);
  assert(empty.gaps.some((g) => g.section === "buying triggers"));
  assert(empty.gaps.some((g) => g.section.startsWith("offer")));
});

// ─────────────────────────────────────────────────────── decision learning ──

const SCOPE: BrainScope = { industries: ["Logistics", "Software"], excluded_industries: ["Restaurants"], geography: ["United States"], size: { min: 50, max: 1000 }, personas: ["VP Operations"] };
let seq = 0;
const ev = (outcome: "accepted" | "rejected", features: DecisionEvent["features"], extra: Partial<DecisionEvent> = {}): DecisionEvent => ({
  id: `d${++seq}`, subject_kind: "account", subject_ref: `acct-${seq}`, outcome, decided_at: "2026-12-01T10:00:00Z", decided_by: "u1", features, ...extra,
});

Deno.test("decision learning: a consistent pattern becomes a valid, approval-gated ranking proposal", () => {
  const events = [1, 2, 3, 4, 5].map(() => ev("rejected", { industry: "Software Development", location: "Austin, Texas" }));
  const r = learnFromDecisions(events, SCOPE, { now: NOW });
  const p = r.proposals.find((x) => x.value.feature === "industry_family" && x.value.key === "software");
  assert(p, JSON.stringify(r));
  assertEquals(p!.value.direction, "deprioritize");
  assertEquals(p!.kind, "preference");
  assertEquals(p!.category, "learned_ranking");
  assert(p!.rationale.includes("ordering only"));
  // The exact shape the existing submit path validates.
  assertEquals(proposalError(p!, "orion"), null);
  // Never an exclusion: behaviour cannot create a hard policy.
  assert(r.proposals.every((x) => x.category !== ("exclusions" as string)));
});

Deno.test("decision learning: below threshold, mixed, or record-level reasons → no proposal", () => {
  const few = [1, 2, 3].map(() => ev("rejected", { industry: "Logistics" }));
  assertEquals(learnFromDecisions(few, SCOPE, { now: NOW }).proposals.length, 0);
  const mixed = [...[1, 2, 3, 4].map(() => ev("rejected", { industry: "Logistics" })), ...[1, 2].map(() => ev("accepted", { industry: "Logistics" }))];
  const m = learnFromDecisions(mixed, SCOPE, { now: NOW });
  assertEquals(m.proposals.length, 0);
  assert(m.held.some((h) => h.reason.startsWith("mixed")));
  const dup = [1, 2, 3, 4, 5].map(() => ev("rejected", { industry: "Logistics" }, { reason_code: "duplicate" }));
  const d = learnFromDecisions(dup, SCOPE, { now: NOW });
  assertEquals(d.proposals.length, 0);
  assertEquals(d.ignored_record_reasons, 5);
  // Same record decided repeatedly counts once (latest wins).
  const same = [1, 2, 3, 4, 5].map((i) => ev("rejected", { industry: "Logistics" }, { subject_ref: "acct-same", decided_at: `2026-12-0${i}T10:00:00Z` }));
  assertEquals(learnFromDecisions(same, SCOPE, { now: NOW }).proposals.length, 0);
  // Outside the window → ignored.
  const old = [1, 2, 3, 4, 5].map(() => ev("rejected", { industry: "Logistics" }, { decided_at: "2026-01-01T00:00:00Z" }));
  assertEquals(learnFromDecisions(old, SCOPE, { now: NOW }).proposals.length, 0);
  assertEquals(LEARNING_THRESHOLDS.MIN_DECISIONS, 4);
});

Deno.test("decision learning: positive patterns outside the Brain's scope become questions, never proposals (no broadening)", () => {
  const outside = [1, 2, 3, 4, 5].map(() => ev("accepted", { industry: "Restaurants", location: "Oslo, Norway", employee_count: 5000 }));
  const r = learnFromDecisions(outside, SCOPE, { now: NOW });
  assertEquals(r.proposals.filter((p) => p.value.direction === "prefer").length, 0);
  const keys = r.scope_questions.map((q) => `${q.feature}:${q.key}`).sort();
  assertEquals(keys, ["industry_family:hospitality", "place:norway", "size_band:1001+"]);
  assert(r.scope_questions[0].question.includes("outside your Company Brain"));
});

Deno.test("decision learning: already stated or previously rejected patterns are not re-proposed", () => {
  const ops = [1, 2, 3, 4].map(() => ev("accepted", { persona: "VP of Operations", industry: "Logistics" }));
  const r = learnFromDecisions(ops, SCOPE, { now: NOW });
  assert(r.held.some((h) => h.key === "operations" && h.reason.includes("already stated")));
  const tex = [1, 2, 3, 4].map(() => ev("accepted", { location: "Dallas" }));
  const first = learnFromDecisions(tex, SCOPE, { now: NOW });
  const p = first.proposals.find((x) => x.value.key === "texas")!;
  assert(p);
  const again = learnFromDecisions(tex, SCOPE, { now: NOW, rejected_dedupe_keys: new Set([p.dedupe_key]) });
  assertEquals(again.proposals.find((x) => x.value.key === "texas"), undefined);
});

// ─────────────────────────────────────────────────────── relevance ──

Deno.test("commercial relevance: goals and declared triggers drive the score; every point is explained", () => {
  const goals = parseGoals([{ text: "Win 10 new logistics customers in the Midwest by Q2 2027", source: "profile goals.gtm" }], NOW);
  const u = businessUnderstanding(LOGISTICS_SAAS);
  const hot = commercialRelevance({ ref: "a", industry: "Truck transportation and logistics", location: "Fort Scott, Kan.", triggers: ["expansion"], trigger_age_days: 10, personas_found: ["VP Operations"] }, { goals, understanding: u });
  const cold = commercialRelevance({ ref: "b", industry: "Logistics", location: "Austin, Texas" }, { goals, understanding: u });
  assert(hot.score > 80, JSON.stringify(hot));
  assert(cold.score < 20, JSON.stringify(cold));
  assertEquals(hot.goals_served.length, 1);
  assertEquals(cold.goals_served.length, 0); // Texas refutes the Midwest goal
  assert(hot.factors.every((f) => f.why && f.source));
  const sum = hot.factors.reduce((a, f) => a + f.max, 0);
  assertEquals(Math.round(sum), 100);
});

Deno.test("commercial relevance: unknown is never a penalty; learned preferences move ranking within bounds", () => {
  const goals = parseGoals([{ text: "Win logistics customers in the Midwest", source: "g" }], NOW);
  const u = businessUnderstanding(LOGISTICS_SAAS);
  const unknownLoc = commercialRelevance({ ref: "x", industry: "Logistics", location: null }, { goals, understanding: u });
  assert(unknownLoc.goals_served.length === 1 && unknownLoc.unknowns.some((s) => s.startsWith("place")));
  const learned = [{ memory_id: "m1", feature: "industry_family", key: "logistics", direction: "deprioritize" as const, label: "logistics" }];
  const down = commercialRelevance({ ref: "x", industry: "Logistics" }, { goals, understanding: u, learned });
  const neutral = commercialRelevance({ ref: "x", industry: "Logistics" }, { goals, understanding: u });
  assert(down.score < neutral.score);
  assert(down.score >= 0);
});

Deno.test("commercial relevance: weights are per workspace and normalised; junk falls back", () => {
  assertEquals(resolveWeights(null), { ...DEFAULT_WEIGHTS });
  const w = resolveWeights({ goal: 10, trigger: 10, freshness: 0, learned: 0, persona: 0 });
  assertEquals(w, { goal: 50, trigger: 50, freshness: 0, learned: 0, persona: 0 });
  assertEquals(resolveWeights({ goal: -5, trigger: "lots" }), { ...DEFAULT_WEIGHTS });
  assertEquals(resolveWeights({ goal: 0, trigger: 0, freshness: 0, learned: 0, persona: 0 }), { ...DEFAULT_WEIGHTS });
});

// ─────────────────────────────────────────────────────── agent context ──

Deno.test("agent context: task-scoped priority, provenance on every line, hard budget, deterministic id", () => {
  const goals = parseGoals([{ text: "Win 10 new logistics customers in the Midwest by Q2 2027", source: "profile goals.gtm" }], NOW);
  const u = businessUnderstanding(LOGISTICS_SAAS);
  const lisa = compileAgentContext("lisa.monitoring", { goals, understanding: u, now: NOW });
  const lyra = compileAgentContext("lyra.draft", { goals, understanding: u, now: NOW });
  assertEquals(lisa.lines[0].section, "triggers");
  assertEquals(lyra.lines[0].section, "offer");
  assert(lisa.text.includes("Watch for expansion"));
  assert(lisa.lines.every((l) => lisa.text.includes(`[${l.source}]`)));
  const tight = compileAgentContext("orion.brief", { goals, understanding: u, now: NOW, maxChars: 300 });
  assert(tight.text.length <= 300 && tight.dropped > 0 && tight.text.includes("omitted for length"));
  assertEquals(compileAgentContext("orion.brief", { goals, understanding: u, now: NOW }).context_id,
    compileAgentContext("orion.brief", { goals, understanding: u, now: NOW }).context_id);
});

Deno.test("LISA research intents: goal-driven, vertical-neutral, never wider than the Brain, empty when nothing is known", () => {
  const goals = parseGoals([{ text: "Win logistics customers in Ohio by March", source: "g" }], NOW);
  const u = businessUnderstanding(LOGISTICS_SAAS);
  const intents = lisaResearchIntents(goals, u, NOW);
  assert(intents.length > 0 && intents.length <= 12);
  assertEquals(intents[0].place, "ohio");
  assert(intents.every((i) => ["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology"].includes(i.trigger)));
  const places = new Set(intents.map((i) => i.place));
  for (const p of places) assert(p === "ohio" || u.buyers.geography.includes(p!), `unexpected place ${p}`);
  // Credit-union consultancy: leadership change is collected; regulatory is declared but not collected → not an intent.
  const cu = lisaResearchIntents([], businessUnderstanding(CU_CONSULTANCY), NOW);
  assert(cu.some((i) => i.trigger === "leadership_change" && i.industry === "Credit unions"));
  assert(cu.every((i) => i.trigger !== "regulatory"));
  assertEquals(lisaResearchIntents([], businessUnderstanding({}), NOW), []);
});
