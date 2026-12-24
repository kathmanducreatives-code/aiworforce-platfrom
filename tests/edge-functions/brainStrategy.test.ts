// Company Brain · Strategic Intelligence — pure, unwired modules (2026-12-24).
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { geoRelation, industryRelation, objectiveOf, placesIn, triggerTypesIn } from "../../supabase/functions/_shared/brainStrategy/concepts.ts";
import { daysLeft, parseGoal, parseGoals } from "../../supabase/functions/_shared/brainStrategy/goalModel.ts";
import { businessUnderstanding, triggerPriorities } from "../../supabase/functions/_shared/brainStrategy/businessModel.ts";
import {
  ALL_REASONS, FEEDBACK_REASONS, learnFromDecisions, LEARNING_THRESHOLDS, RECORD_REASONS, reasonFitsOutcome, reasonForAnswer, reviewLearned, type BrainScope, type DecisionEvent,
} from "../../supabase/functions/_shared/brainStrategy/decisionLearning.ts";
import { brainCorrectionsIn, REASON_PHRASES, suggestReasons } from "../../supabase/functions/_shared/brainStrategy/feedbackLexicon.ts";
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
  // Software rejected in five different places, while other companies were accepted: software stands out.
  const events = [
    ...["Austin, Texas", "Columbus, Ohio", "Denver, Colorado", "Seattle, Washington", "Boston, Massachusetts"].map((location) => ev("rejected", { industry: "Software Development", location })),
    ...["Wichita, Kansas", "Atlanta, Georgia", "Portland, Oregon"].map((location) => ev("accepted", { industry: "Logistics", location })),
  ];
  const r = learnFromDecisions(events, SCOPE, { now: NOW });
  const p = r.proposals.find((x) => x.value.feature === "industry_family" && x.value.key === "software");
  assert(p, JSON.stringify(r));
  assertEquals(p!.value.direction, "deprioritize");
  assertEquals(p!.value.basis, "inferred");
  assert(p!.rationale.startsWith("We noticed"));
  assert(p!.rationale.includes("Based only on records Agentory showed you"));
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
  const tex = [...[1, 2, 3, 4].map(() => ev("accepted", { location: "Dallas" })), ...[1, 2, 3].map(() => ev("rejected", { location: "Wichita, Kansas" }))];
  const first = learnFromDecisions(tex, SCOPE, { now: NOW });
  const p = first.proposals.find((x) => x.value.key === "texas")!;
  assert(p);
  const again = learnFromDecisions(tex, SCOPE, { now: NOW, rejected_dedupe_keys: new Set([p.dedupe_key]) });
  assertEquals(again.proposals.find((x) => x.value.key === "texas"), undefined);
});

// ─────────────────────────────────────── F1: evidence-aware decision learning ──

const SOFT_AUSTIN = { industry: "Software Development", location: "Austin, Texas", employee_count: 40 };
const accepted4 = () => [["Wichita, Kansas", 120], ["Atlanta, Georgia", 300], ["Portland, Oregon", 700], ["Boise, Idaho", 2000]]
  .map(([location, employee_count]) => ev("accepted", { industry: "Logistics", location: location as string, employee_count: employee_count as number }));

Deno.test("F1: five rejected Software / Austin / 40-employee companies → ONE question, not three proposals", () => {
  const rej = [1, 2, 3, 4, 5].map(() => ev("rejected", SOFT_AUSTIN));
  const r = learnFromDecisions([...rej, ...accepted4()], SCOPE, { now: NOW });
  assertEquals(r.proposals, [], JSON.stringify(r.proposals));
  assertEquals(r.questions.length, 1);
  const q = r.questions[0];
  assertEquals(q.options.map((o) => `${o.feature}:${o.key}`), ["industry_family:software", "place:texas", "size_band:11-50"]);
  assertEquals(q.direction, "deprioritize");
  assertEquals(q.decisions, 5);
  assertEquals(q.decision_ids, rej.map((e) => e.id).sort());
  assert(q.question.includes("Which of these mattered?"));
  assert(r.held.filter((h) => h.reason.startsWith("ambiguous")).length === 3);
});

Deno.test("F1: a stated reason teaches exactly that feature; explained decisions are not counted for others", () => {
  const rej = [1, 2, 3, 4, 5].map((i) => ev("rejected", SOFT_AUSTIN, i <= 3 ? { reasons: ["too_small"] } : {}));
  const r = learnFromDecisions([...rej, ...accepted4()], SCOPE, { now: NOW });
  assertEquals(r.proposals.map((p) => `${p.value.feature}:${p.value.key}:${p.value.direction}:${p.value.basis}`), ["size_band:11-50:deprioritize:stated"]);
  const p = r.proposals[0];
  assert(p.rationale.startsWith("You told us on 3 decisions (\"too small\")"), p.rationale);
  assert(p.rationale.includes("All of these decisions came from one person"));
  assertEquals(p.confidence, "medium");
  assertEquals(proposalError(p, "orion"), null);
  assertEquals([r.explained, r.unexplained, r.explanations.too_small], [3, 6, 3]);
  // The two unexplained Austin rejections are far below any inference threshold: no industry or place.
  assertEquals(r.questions, []);
  // Two people saying it → high confidence.
  const two = [1, 2, 3].map((i) => ev("rejected", SOFT_AUSTIN, { reasons: ["too_small"], decided_by: i === 1 ? "u2" : "u1" }));
  assertEquals(learnFromDecisions([...two, ...accepted4()], SCOPE, { now: NOW }).proposals[0].confidence, "high");
});

Deno.test("F1: product fit, timing and 'other' explain a decision but teach no ranking feature", () => {
  const rs = ["poor_product_fit", "not_now", "other", "no_trigger", "poor_product_fit"];
  const r = learnFromDecisions([...rs.map((x) => ev("rejected", SOFT_AUSTIN, { reasons: [x] })), ...accepted4()], SCOPE, { now: NOW });
  assertEquals(r.proposals, []); assertEquals(r.questions, []);
  assertEquals(r.explained, 5);
  assertEquals(r.explanations.poor_product_fit, 2);
  // A reason that cannot explain this outcome ("right industry" on a rejection) teaches nothing either.
  const bad = learnFromDecisions([1, 2, 3, 4].map(() => ev("rejected", SOFT_AUSTIN, { reasons: ["right_industry"] })), SCOPE, { now: NOW });
  assertEquals(bad.proposals, []);
  assertEquals(reasonFitsOutcome("right_industry", "rejected"), false);
  assertEquals(reasonFitsOutcome("duplicate", "accepted"), true);
});

Deno.test("F1: a team that rejects nearly everything teaches nothing feature-specific", () => {
  const places = ["Austin, Texas", "Columbus, Ohio", "Denver, Colorado", "Seattle, Washington", "Boston, Massachusetts", "Miami, Florida", "Chicago, Illinois", "Reno, Nevada"];
  const r = learnFromDecisions([...places.map((location) => ev("rejected", { industry: "Software Development", location })),
    ev("accepted", { industry: "Logistics", location: "Wichita, Kansas" }), ev("accepted", { industry: "Logistics", location: "Atlanta, Georgia" })], SCOPE, { now: NOW });
  assertEquals(r.baseline_rejection_rate, 0.8);
  assertEquals(r.proposals, []);
  assert(r.held.some((h) => h.key === "software" && h.reason.startsWith("not different from usual")), JSON.stringify(r.held));
  // No contrast at all (every decision a rejection) → nothing stands out either.
  const none = learnFromDecisions(places.slice(0, 5).map((location) => ev("rejected", { industry: "Software Development", location })), SCOPE, { now: NOW });
  assertEquals(none.proposals, []);
  assert(none.held.some((h) => h.key === "software" && h.reason.startsWith("no contrast")));
});

Deno.test("F1: isolation — software holds outside Texas and Texas does not hold outside software, so only software is proposed", () => {
  const others = ["Wichita, Kansas", "Atlanta, Georgia", "Portland, Oregon", "Des Moines, Iowa", "Provo, Utah", "Portland, Maine", "Boise, Idaho", "Reno, Nevada", "Mobile, Alabama", "Burlington, Vermont"];
  const events = [
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(() => ev("rejected", { industry: "Software Development", location: "Austin, Texas" })),
    ...[1, 2].map(() => ev("rejected", { industry: "Software Development", location: "Columbus, Ohio" })),
    ...[1, 2].map(() => ev("accepted", { industry: "Logistics", location: "Dallas, Texas" })),
    ...others.map((location) => ev("accepted", { industry: "Logistics", location })),
  ];
  const r = learnFromDecisions(events, SCOPE, { now: NOW });
  assertEquals(r.questions, [], JSON.stringify(r.questions));
  assertEquals(r.proposals.map((p) => `${p.value.feature}:${p.value.key}:${p.value.basis}`), ["industry_family:software:inferred"]);
  assert(r.proposals[0].rationale.includes("Ruled out: not texas: texas records without software were accepted 2 of 2 times"), r.proposals[0].rationale);
  assertEquals(r.proposals[0].confidence, "medium", "an inference is never high confidence");
  assert(r.held.some((h) => h.key === "texas" && h.reason === "explained by software"));
});

Deno.test("F1: a stated reason suppresses the opposite inference, and contradicting decisions hold a stated one", () => {
  const events = [
    ...[1, 2, 3].map(() => ev("accepted", { location: "Dallas, Texas" }, { reasons: ["right_location"] })),
    ...[1, 2, 3, 4, 5].map(() => ev("rejected", { location: "Austin, Texas" })),
    ...["Wichita, Kansas", "Atlanta, Georgia", "Boise, Idaho"].map((location) => ev("accepted", { location })),
  ];
  const r = learnFromDecisions(events, SCOPE, { now: NOW });
  assertEquals(r.proposals.filter((p) => p.value.key === "texas"), []);
  assert(r.held.some((h) => h.key === "texas" && h.reason.startsWith("suppressed")), JSON.stringify(r.held));
  assert(r.held.some((h) => h.key === "texas" && h.reason.startsWith("your decisions disagree")));
});

Deno.test("F1: answers and reasons — the closed list, outcomes and the question answer mapping", () => {
  assertEquals(reasonForAnswer("industry_family", "deprioritize"), "wrong_industry");
  assertEquals(reasonForAnswer("size_band", "prefer"), "right_size");
  for (const [k, r] of Object.entries(FEEDBACK_REASONS)) {
    if (r.feature) assertEquals(reasonForAnswer(r.feature, r.direction!) in FEEDBACK_REASONS, true, k);
    assert(/^[a-z][a-z0-9_]{1,40}$/.test(k));
  }
  assertEquals(ALL_REASONS.length, Object.keys(FEEDBACK_REASONS).length + RECORD_REASONS.length);
});

Deno.test("F1: approved learned rankings are flagged when newer decisions disagree, and when they are due a look", () => {
  const items = [
    { memory_id: "m1", feature: "industry_family", key: "software", direction: "deprioritize" as const, label: "software", approved_at: "2026-11-01T00:00:00Z" },
    { memory_id: "m2", feature: "place", key: "ohio", direction: "prefer" as const, label: "ohio", approved_at: "2026-08-01T00:00:00Z" },
    { memory_id: "m3", feature: "place", key: "kansas", direction: "prefer" as const, label: "kansas", approved_at: "2026-12-01T00:00:00Z" },
  ];
  const events = [
    ...[1, 2, 3, 4].map(() => ev("accepted", { industry: "Software Development" }, { decided_at: "2026-12-10T00:00:00Z" })),
    ev("rejected", { industry: "Software Development" }, { decided_at: "2026-10-01T00:00:00Z" }), // before approval: not counted
  ];
  const r = reviewLearned(items, events, NOW);
  assertEquals(r.map((x) => `${x.memory_id}:${x.status}`), ["m1:disagrees", "m2:due_for_review"]);
  assert(r[0].why.includes("0 of 4"));
});

Deno.test("F1 lexicon: words only SUGGEST chips; Brain corrections are offered, never applied", () => {
  assertEquals(suggestReasons("Too small for us, under 20 people", "rejected"), ["too_small"]);
  assertEquals(suggestReasons("Too small for us", "accepted"), [], "a rejection reason is never offered for an acceptance");
  assertEquals(suggestReasons("not now, maybe next quarter", "rejected"), ["not_now"]);
  assertEquals(suggestReasons("they just closed a funding round", "accepted"), [], "no false 'bad data'");
  assertEquals(suggestReasons("already a customer", "rejected"), ["already_customer"]);
  assertEquals(suggestReasons("", "rejected"), []);
  assertEquals(brainCorrectionsIn("We never sell to hospitals."), [{ add_kind: "exclude_industry", value: "Hospitals", label: "Never target hospitals" }]);
  assertEquals(brainCorrectionsIn("our target is 50-500 employees"), [{ add_kind: "company_size", value: "50-500", label: "Target companies with 50–500 employees" }]);
  assertEquals(brainCorrectionsIn("We don't sell to them because of price"), []);
  assertEquals(brainCorrectionsIn("not a fit"), []);
  // Every phrase maps to a reason in the closed list, with an outcome that reason can explain.
  for (const p of REASON_PHRASES) {
    assert(ALL_REASONS.includes(p.reason), p.reason);
    if (p.outcome === "either") assert((RECORD_REASONS as readonly string[]).includes(p.reason) || p.reason === "other", p.reason);
    else assert(reasonFitsOutcome(p.reason, p.outcome), p.reason);
  }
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
