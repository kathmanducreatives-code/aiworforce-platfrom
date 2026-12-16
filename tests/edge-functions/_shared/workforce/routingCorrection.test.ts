// ROUTING AND MISSION-CONSTRUCTION CORRECTION (2026-12-16) — hosted acceptance of e5853e8e on Brain TEST.
//
//   S2      "Which of our 10 existing leads best match our ICP? Rank them and explain what evidence is
//           missing for each." — once an ATLAS verification mission (research → converse), once a direct
//           ORION answer (read). Analysis of held records is never acquisition of new evidence.
//   Test 6  "Find US manufacturing companies expanding … verify the companies and identify relevant
//           decision-makers … ORION recommend …" — 7 steps: identity resolution and verification twice
//           ($0.25 → $0.50), no decision-maker step, ORION hard-dependent on one verification branch.
//   Test 5  LISA hiring: requested roles not persisted or searched; job postings unavailable while the
//           estimate counted a per-category allowance.
// Every reading below is a Chat Brain reading written compactly; no model, network or provider is used.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideWorkforce, type RouteContext, type TaskSpec } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { normalizeParts, type AskLike } from "../../../../supabase/functions/_shared/workforce/normalizeParts.ts";
import { createMission, deriveMission, EMPTY_FACTS, type MissionFacts } from "../../../../supabase/functions/_shared/workforce/mission.ts";
import { checkCompleteness } from "../../../../supabase/functions/_shared/understandingCompleteness.ts";
import { buildMonitoringPlan, renderMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { planJobSearch, planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";
import { reading, type P } from "../../_helpers/workforceReading.ts";

const MFG: Array<[string, unknown]> = [["industry", ["Manufacturing"]], ["geography", ["United States"]]];
const PERSONAS = ["VP Operations", "Plant Manager"];

function route(msg: string, parts: P[], asks: AskLike[] | null = null, extra: Partial<RouteContext> = {}) {
  const r0 = reading(msg, parts);
  const norm = normalizeParts(r0, asks);
  const ctx: RouteContext = { addressed: null, panelMode: null, directives: readDirectives(msg), buyerPersonas: PERSONAS, ...extra };
  return { request: norm.request, rewrites: norm.rewrites, d: decideWorkforce(norm.request, ctx) };
}
const caps = (ts: TaskSpec[]) => ts.map((t) => `${t.agent}:${t.capability}`);
function mission(request: RequestV1, tasks: TaskSpec[], facts: MissionFacts = EMPTY_FACTS) {
  const m = createMission({ mission_id: "m", workspace_id: "w", conversation_id: "c", created_at: "2026-12-16T00:00:00Z",
    request, tasks, addressed: null, directives: readDirectives(request.utterance) });
  return deriveMission(m, facts);
}
const verificationAllowance = (m: ReturnType<typeof mission>) =>
  m.tasks.filter((t) => t.capability === "company_verification").reduce((s, t) => s + (t.spend.estimated_usd ?? 0), 0);

// ══ Test 6: the three reproduced readings of the failed mission ════════════════════════════════
const T6 = "Find US manufacturing companies expanding their production facilities using LISA, then use ATLAS to verify the companies and identify relevant decision-makers. Finally, have ORION recommend which opportunities deserve our attention. Prepare the complete workforce mission for approval without executing it.";
const DISC: P = { objective: "source", entity: "signal", events: ["expansion"], filters: MFG };
const VERIFY: P = { objective: "research", entity: "company", refs: [["prior_result", "the companies", "all"]], deps: ["p1"] };
const ORION: P = { objective: "converse", entity: "company", shape: "answer", deps: ["p2", "p3"] };
const DM = (o: Partial<P>): P => ({ objective: "research", entity: "person", filters: [["role", ["decision-makers"]]], refs: [["prior_result", "the companies", "all"]], deps: ["p1"], ...o });
const T6_READINGS: Record<string, P[]> = {
  "A (decision-makers: person research after discovery)": [DISC, VERIFY, DM({}), ORION],
  "B (decision-makers: person research after verification)": [DISC, VERIFY, DM({ deps: ["p2"] }), ORION],
  "C (decision-makers: company research with a role filter)": [DISC, VERIFY, DM({ entity: "company" }), ORION],
};
for (const [name, parts] of Object.entries(T6_READINGS)) {
  Deno.test(`Test 6 reading ${name}: one identity resolution, one verification ($0.25 once), an explicit decision-maker step, one ORION step`, () => {
    for (let run = 0; run < 5; run++) { // repeated runs: the same reading always builds the same mission
      const { request, d } = route(T6, parts);
      assert(d.kind === "mission");
      assertEquals(caps(d.tasks), ["lisa:market_event_discovery", "atlas:identity_resolution", "atlas:company_verification",
        "atlas:decision_maker_discovery", "orion:opportunity_evaluation"]);
      const [lisa, identity, verify, dm, orion] = d.tasks;
      assertEquals(identity.depends_on, [lisa.id]);
      assertEquals(identity.part_ids.sort(), ["p2", "p3"], "both ATLAS asks share the population's identity resolution");
      assertEquals(verify.depends_on, [identity.id]);
      assert(dm.depends_on.includes(identity.id), "people need a company identity first");
      assertEquals(orion.depends_on, [lisa.id], "ORION needs the discovery (hard)…");
      assertEquals(orion.soft_depends_on.sort(), [verify.id, dm.id].sort(), "…and uses ATLAS's evidence when it exists (soft)");
      assertEquals(dm.inputs?.roles, { values: PERSONAS, basis: "company_brain", editable: true }, "generic 'decision-makers' → the Brain's personas as editable defaults");
      const m = mission(request, d.tasks);
      assertEquals(verificationAllowance(m), 0.25, "the verification allowance is counted once");
      assertEquals(m.tasks[3].status, "blocked");
      assertEquals(m.tasks[3].spend.estimated_usd, null, "no fabricated price");
    }
  });
}
Deno.test("Test 6 reading B: decision-makers ordered after verification depend on it (hard); in A/C they do not", () => {
  const b = route(T6, T6_READINGS["B (decision-makers: person research after verification)"]).d;
  assert(b.kind === "mission");
  assert(b.tasks[3].depends_on.includes(b.tasks[2].id));
  const a = route(T6, T6_READINGS["A (decision-makers: person research after discovery)"]).d;
  assert(a.kind === "mission");
  assertFalse(a.tasks[3].depends_on.includes(a.tasks[2].id), "ICP verification is not a universal gate on decision-maker research");
  assert(a.tasks[3].soft_depends_on.includes(a.tasks[2].id));
});

// ══ S2: analysis of held records is not acquisition ═════════════════════════════════════════════
const S2 = "Which of our 10 existing leads best match our ICP? Rank them and explain what evidence is missing for each.";
const LEADS: Array<[string, string, ("one" | "all")?]> = [["saved_set", "our 10 existing leads", "all"]];
const S2_READINGS: Array<{ name: string; parts: P[]; asks: AskLike[] }> = [
  { name: "research → converse (the failed first attempt), fit + ranking asks",
    parts: [{ objective: "research", entity: "company", refs: LEADS, count: 10 }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    asks: [{ kind: "assess_fit", part_id: "p1" }, { kind: "evaluate_recommend", part_id: "p2" }, { kind: "opinion", part_id: "p2" }] },
  { name: "research → converse, read as use_existing",
    parts: [{ objective: "research", entity: "company", refs: LEADS }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    asks: [{ kind: "use_existing", part_id: "p1" }, { kind: "evaluate_recommend", part_id: "p2" }] },
  { name: "one research part (rank and explain merged)",
    parts: [{ objective: "research", entity: "company", refs: LEADS, shape: "answer" }],
    asks: [{ kind: "assess_fit", part_id: "p1" }, { kind: "opinion", part_id: "p1" }] },
  { name: "read → converse (the successful retry)",
    parts: [{ objective: "read", entity: "company", refs: LEADS }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    asks: [{ kind: "use_existing", part_id: "p1" }, { kind: "evaluate_recommend", part_id: "p2" }] },
];
const S2_PARAPHRASES = [S2, "Rank my saved leads by ICP fit and tell me what's missing on each.", "Compare our existing leads against the ICP — which are strongest, and what evidence do we lack?",
  "Of the leads we already have, which fit best? Point out the gaps in evidence.", "@ORION which of our leads match the ICP best and what should we verify next?"];
for (const r of S2_READINGS) {
  Deno.test(`S2 (${r.name}): every paraphrase, every run → ORION answers from held records; no mission, no verification, no spend`, () => {
    for (const msg of S2_PARAPHRASES) for (let run = 0; run < 3; run++) {
      const { request, d } = route(msg, r.parts, r.asks);
      assertEquals(d.kind, "router", `${msg}: ${JSON.stringify(d)}`);
      assertEquals(d.agent, "orion");
      assertFalse(request.parts.some((p) => p.objective === "research"), "no research part survives");
      assertFalse(request.parts.some((p) => ["research", "source", "monitor"].includes(p.objective)), "nothing in the reading may spend");
    }
  });
}
Deno.test("S2: the correction is recorded in the trace (part rewrite), and the dominant objective follows", () => {
  const { request, rewrites } = route(S2, S2_READINGS[2].parts, S2_READINGS[2].asks);
  assertEquals(rewrites, [{ part: "p1", from: "research", to: "read", why: "analysis_of_held_records" }]);
  assertEquals(request.objective, "read");
});
Deno.test("missing evidence and recommended verification do not authorise verification", () => {
  const msg = "What evidence is missing on our leads? Recommend which ones we should verify.";
  const { d } = route(msg, [{ objective: "research", entity: "company", refs: LEADS }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    [{ kind: "assess_fit", part_id: "p1" }, { kind: "evaluate_recommend", part_id: "p2" }]);
  assertEquals(d.kind, "router");
});

// ══ Explicit verification is preserved ══════════════════════════════════════════════════════════
Deno.test("explicit verification of held leads stays verification (single ask and with a ranking)", () => {
  const one = route("Verify our 10 existing leads.", [{ objective: "research", entity: "company", refs: LEADS, count: 10 }], [{ kind: "qualify", part_id: "p1" }]).d;
  assertEquals([one.kind, one.capability], ["atlas_verify", "company_verification"]);
  const two = route("Verify our existing leads, then rank which match the ICP best.",
    [{ objective: "research", entity: "company", refs: LEADS }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }],
    [{ kind: "qualify", part_id: "p1" }, { kind: "evaluate_recommend", part_id: "p2" }]).d;
  assert(two.kind === "mission");
  assertEquals(caps(two.tasks), ["atlas:company_verification", "orion:opportunity_evaluation"]);
  assertEquals(two.tasks[1].depends_on, [], "analysis of held records needs no new discovery");
  assertEquals(two.tasks[1].soft_depends_on, [two.tasks[0].id]);
});
Deno.test("a reading without an ask inventory is routed exactly as before (nothing to judge from)", () => {
  const d = route("Verify our 10 existing leads.", [{ objective: "research", entity: "company", refs: LEADS }], null).d;
  assertEquals(d.kind, "atlas_verify");
});
Deno.test("completeness: judging the fit of companies this message will find is still a check of them (research)", () => {
  const r = reading("Find manufacturers expanding and tell me which fit our ICP", [{ objective: "source", entity: "company", events: ["expansion"] }, { objective: "read", entity: "company", deps: ["p1"] }]);
  const c = checkCompleteness(r, [{ text: "find", kind: "discover_new", part_id: "p1" }, { text: "which fit", kind: "assess_fit", part_id: "p2" }]);
  assert(c.violations.some((v) => v.includes("research on company")), JSON.stringify(c));
  const held = reading(S2, [{ objective: "read", entity: "company", refs: LEADS }, { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] }]);
  assertEquals(checkCompleteness(held, [{ text: "which fit", kind: "assess_fit", part_id: "p1" }, { text: "rank", kind: "evaluate_recommend", part_id: "p2" }]).violations, []);
});

// ══ Populations and research scope ══════════════════════════════════════════════════════════════
Deno.test("separate company populations keep separate identity and verification steps", () => {
  const { request, d } = route("Find US manufacturers announcing expansions and German software companies that raised funding; verify both groups.", [
    { objective: "source", entity: "signal", events: ["expansion"], filters: MFG },
    { objective: "source", entity: "company", events: ["funding"], filters: [["industry", ["Software"]], ["geography", ["Germany"]]] },
    { objective: "research", entity: "company", refs: [["prior_result", "the manufacturers", "all"]], deps: ["p1"] },
    { objective: "research", entity: "company", refs: [["prior_result", "the software companies", "all"]], deps: ["p2"] },
  ]);
  assert(d.kind === "mission");
  assertEquals(d.tasks.filter((t) => t.capability === "company_verification").length, 2);
  assertEquals(verificationAllowance(mission(request, d.tasks)), 0.5, "two genuinely different populations: two caps");
});
Deno.test("same population, different evidence or freshness → separate verifications; same scope → one", () => {
  const fresher = decideWorkforce(reading("x", [DISC, VERIFY, { ...VERIFY, events: ["expansion"] }]), { addressed: null, panelMode: null, directives: readDirectives("x") });
  assert(fresher.kind === "mission");
  assertEquals(caps(fresher.tasks).filter((c) => c === "atlas:company_verification").length, 2, "a freshness requirement the first check lacks is a different check");
  const withEvidence = reading("x", [DISC, VERIFY, VERIFY]);
  withEvidence.parts[2].constraints = { evidence: ["investment amount"] };
  const d2 = decideWorkforce(withEvidence, { addressed: null, panelMode: null, directives: readDirectives("x") });
  assert(d2.kind === "mission");
  assertEquals(caps(d2.tasks).filter((c) => c === "atlas:company_verification").length, 2);
  assertEquals(caps(d2.tasks).filter((c) => c === "atlas:identity_resolution").length, 1, "one population: one identity resolution");
  const same = decideWorkforce(reading("x", [DISC, VERIFY, VERIFY]), { addressed: null, panelMode: null, directives: readDirectives("x") });
  assert(same.kind === "mission");
  assertEquals(caps(same.tasks).filter((c) => c === "atlas:company_verification").length, 1, "an equivalent check is built once");
  assertEquals(same.tasks.find((t) => t.capability === "company_verification")!.part_ids, ["p2", "p3"]);
});

// ══ Decision-makers and contacts ════════════════════════════════════════════════════════════════
Deno.test("decision-maker-only request on held leads: one ATLAS step, Brain personas as editable defaults, blocked honestly, no question asked", () => {
  const msg = "Find the decision-makers at our 10 existing leads.";
  const r = reading(msg, [{ objective: "research", entity: "person", refs: LEADS }]);
  r.ambiguity = [{ part_id: "p1", field: "role", question: "Which roles should I look for?", blocking: false }];
  const d = decideWorkforce(r, { addressed: null, panelMode: null, directives: readDirectives(msg), buyerPersonas: PERSONAS });
  assert(d.kind === "mission");
  assertEquals(caps(d.tasks), ["atlas:decision_maker_discovery"]);
  const m = mission(r, d.tasks);
  assertEquals(m.tasks[0].status, "blocked");
  assertStringIncludes(m.tasks[0].next, "VP Operations, Plant Manager (from your Company Brain buyer personas — edit before approval)");
  assertStringIncludes(m.tasks[0].blocker!, "not deployed");
  assertEquals(m.tasks[0].spend.estimated_usd, null);
  assertEquals(m.unknowns, [], "no unnecessary role clarification");
});
Deno.test("explicit roles win over the Brain's personas", () => {
  const d = route("Find operations managers at our leads", [{ objective: "research", entity: "person", refs: LEADS, filters: [["role", ["operations managers", "production managers"]]] }]).d;
  assert(d.kind === "mission");
  assertEquals(d.tasks[0].inputs?.roles, { values: ["operations managers", "production managers"], basis: "request", editable: true });
});
Deno.test("contact verification only when asked, after the decision-makers it checks", () => {
  const d = route("Find decision-makers at the expanding manufacturers and verify their contact details", [
    DISC, { objective: "research", entity: "person", refs: [["prior_result", "the companies", "all"]], deps: ["p1"] },
    { objective: "research", entity: "person", refs: [["prior_result", "their contacts", "all"]], deps: ["p2"] }]).d;
  assert(d.kind === "mission");
  assertEquals(caps(d.tasks), ["lisa:market_event_discovery", "atlas:identity_resolution", "atlas:decision_maker_discovery", "atlas:contact_verification"]);
  assertEquals(d.tasks[3].depends_on, [d.tasks[2].id]);
  assertFalse(caps(route(T6, T6_READINGS["A (decision-makers: person research after discovery)"]).d.kind === "mission"
    ? (route(T6, T6_READINGS["A (decision-makers: person research after discovery)"]).d as { tasks: TaskSpec[] }).tasks : []).includes("atlas:contact_verification"), "never added unasked");
});
Deno.test("unavailable vs available people capability: blocked with no price, or waiting for its own approval", () => {
  const { request, d } = route(T6, T6_READINGS["A (decision-makers: person research after discovery)"]);
  assert(d.kind === "mission");
  const blocked = mission(request, d.tasks);
  assertEquals(blocked.tasks[3].handoff.provider_requirements[0].status, "not_deployed");
  const scanned: MissionFacts = { ...EMPTY_FACTS, monitoringPlan: { id: "p", status: "approved", estimated_usd: 0.1, title: null },
    scan: { status: "ok", credits: 5, model_usd: 0, provider_calls: 2 }, signals: [{ id: "s1", company: "Harbor", account_id: "a1", level: "corroborated", useful: true }],
    apify: "available", peopleCapability: "available" };
  const live = mission(request, d.tasks, scanned);
  assertEquals(live.tasks[3].status, "awaiting_approval");
  assertEquals(live.tasks[3].handoff.approval, "required", "available still needs its own approval");
});

// ══ Required vs optional dependencies ═══════════════════════════════════════════════════════════
Deno.test("analysis proceeds on unverified evidence (labelled); an outcome that demands verified evidence is blocked, never bypassed or stuck", () => {
  const scannedNoApify: MissionFacts = { ...EMPTY_FACTS, monitoringPlan: { id: "p", status: "approved", estimated_usd: 0.1, title: null },
    scan: { status: "ok", credits: 5, model_usd: 0, provider_calls: 2 }, signals: [{ id: "s1", company: "Ridge", account_id: null, level: "single_source", useful: true }], apify: "not_connected" };
  const soft = route("x", [DISC, VERIFY, { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] }]);
  assert(soft.d.kind === "mission");
  const sm = mission(soft.request, soft.d.tasks, scannedNoApify);
  assertEquals(sm.tasks.map((t) => t.status), ["completed", "blocked", "blocked", "ready"]);
  assertStringIncludes(sm.tasks[3].next, "unverified");

  const strict = reading("x", [DISC, VERIFY, { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] }]);
  strict.parts[2].constraints = { conditions: ["only verified companies"] };
  const sd = decideWorkforce(strict, { addressed: null, panelMode: null, directives: readDirectives("x") });
  assert(sd.kind === "mission");
  assert(sd.tasks[3].depends_on.includes(sd.tasks[2].id), "verified evidence is required: hard");
  const st = mission(strict, sd.tasks, scannedNoApify);
  assertEquals(st.tasks[3].status, "blocked", "blocked visibly, not waiting forever and not skipped");
  assertStringIncludes(st.tasks[3].next, "step 3");
});
Deno.test("hard ORION dependency on a blocked verification no longer deadlocks the reproduced mission", () => {
  const { request, d } = route(T6, T6_READINGS["A (decision-makers: person research after discovery)"]);
  assert(d.kind === "mission");
  const m = mission(request, d.tasks, { ...EMPTY_FACTS, monitoringPlan: { id: "p", status: "approved", estimated_usd: 0.1, title: null },
    scan: { status: "ok", credits: 5, model_usd: 0, provider_calls: 2 }, signals: [{ id: "s1", company: "Ridge", account_id: null, level: "single_source", useful: true }], apify: "not_connected" });
  assertEquals(m.tasks.map((t) => t.status), ["completed", "blocked", "blocked", "blocked", "ready"]);
});

// ══ ORION: one logical outcome = one step; explicitly separate asks stay separate ═══════════════
Deno.test("evaluate and prioritise as two explicit asks → two ORION steps", () => {
  const d = route("Find expanding manufacturers, evaluate each opportunity, then separately prioritise them", [
    { objective: "source", entity: "company", events: ["expansion"], filters: MFG },
    { objective: "converse", entity: "company", shape: "answer", deps: ["p1"] },
    { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] }]).d;
  assert(d.kind === "mission");
  assertEquals(caps(d.tasks), ["lisa:market_event_discovery", "orion:opportunity_evaluation", "orion:opportunity_prioritisation"]);
  assertEquals(d.tasks[2].depends_on, [d.tasks[1].id, d.tasks[0].id]);
});

// ══ LISA hiring: roles, sources, estimate ═══════════════════════════════════════════════════════
const HIRE = "Watch US manufacturers hiring operations managers and production managers in the last 30 days.";
function hiringPlan(roles: string[] | null, ready = { lisa: true, jobs: false, fixture_mode: false, source_reading: true }) {
  const r = reading(HIRE, [{ objective: "monitor", entity: "company", events: ["hiring"], filters: MFG }]);
  r.parts[0].requirements = [{ event: "hiring" as never, subject: "company" as never, phrase: "hiring", recency_days: 30,
    ...(roles ? { qualifier: { role_terms: roles } as never } : {}) }];
  return buildMonitoringPlan({ request: r, message: HIRE, targeting: { industries: ["Manufacturing"], locations: ["United States"], excluded_industries: [], job_titles: ["Maintenance technician"] } as never, readiness: ready });
}
Deno.test("hiring plan: requested roles persist, drive the searches and the job titles; sources and estimate are what can run", () => {
  const p = hiringPlan(["operations managers", "production managers"]);
  assert(p.ok);
  assertEquals(p.plan.signal_categories, ["hiring"]);
  assertEquals(p.plan.scope!.roles, ["operations managers", "production managers"]);
  assertEquals((p.plan.target as { job_titles: string[] }).job_titles, ["operations managers", "production managers"], "requested roles replace the Brain's titles");
  assertEquals(p.plan.scope!.window_days, 30);
  assertEquals(p.plan.sources.map((s) => [s.source.split(" (")[0], s.ready]), [["Hiring announcements in news, press and company pages", true], ["Job postings", false]]);
  assertEquals(p.plan.estimated_usage.max_searches_per_scan, 2, "one search per requested role");
  assertEquals(p.plan.estimated_usage.max_source_reads_per_scan, 6);
  assertEquals(p.plan.estimated_usage.max_credits_per_scan, 8);
  const text = renderMonitoringPlan(p.plan);
  assertStringIncludes(text, "Roles: operations managers, production managers");
  assertStringIncludes(text, "Job postings (dedicated job-posting provider) (not available");
  assertFalse(/would not collect/i.test(text), "hiring announcements still run without a job-posting provider");

  // The run uses the same plan: the persisted scope reaches LISA's queries and job plan.
  const row = { id: "x", kind: p.plan.kind, title: p.plan.title, signal_categories: p.plan.signal_categories, target: { ...p.plan.target, scope: p.plan.scope } } as never;
  const w = watchFromPlan(row);
  assert(w.ok);
  assertEquals(w.watch.roles, ["operations managers", "production managers"]);
  const ctx = collectContext(null, new Date("2026-12-16T00:00:00Z"), w.watch);
  const queries = planQueries(w.watch, ctx).map((q) => q.query);
  assertEquals(queries.length, p.plan.estimated_usage.max_searches_per_scan, "the estimate equals what LISA will run");
  assert(queries.some((q) => q.includes("operations managers")) && queries.some((q) => q.includes("production managers")), JSON.stringify(queries));
  assertEquals(planJobSearch(w.watch, ctx)?.keywords, ["operations managers", "production managers"]);
});
Deno.test("hiring plan without roles: the industry's hiring announcements; generic words are not roles", () => {
  const p = hiringPlan(null);
  assert(p.ok);
  assertEquals(p.plan.scope!.roles, undefined);
  assertEquals(p.plan.estimated_usage.max_searches_per_scan, 1);
  const g = hiringPlan(["people"]);
  assert(g.ok);
  assertEquals(g.plan.scope!.roles, undefined);
});
Deno.test("nothing can search (LISA's provider not configured): the estimate is zero, not a per-category allowance", () => {
  const p = hiringPlan(["operations managers"], { lisa: false, jobs: false, fixture_mode: false, source_reading: false });
  assert(p.ok);
  assertEquals([p.plan.estimated_usage.max_searches_per_scan, p.plan.estimated_usage.max_credits_per_scan], [0, 0]);
  assertStringIncludes(renderMonitoringPlan(p.plan), "Hiring: no source is configured yet");
});
