// P0 — LISA explicit instructions (Brain TEST, LISA V2.2 at 550d2e3, 2026-12-12). Two hosted planning
// tests saved plans that contradicted the user's own instructions:
//   Test 1  "US manufacturing expansion announcements, 10–200 employees, last 90 days, excluding
//           warehouse-only and distribution-only expansions" → a multi-agent mission, duplicate LISA
//           discovery steps, an unrequested Technology adoption category, 6 searches instead of 3.
//   Test 2  "Expansion ONLY … Exclude technology adoption and hiring … Maximum 3 searches and 6 source
//           reads … LISA-only task" → Expansion + Hiring + Technology adoption, 9 searches.
// Root cause (traced, not assumed): buildMonitoringPlan took its categories from category WORDS
// anywhere in the raw message (and every model requirement, grounded or not), so the words of an
// exclusion became inclusions; facilityTypesFrom did the same with "excluding warehouse-only". The
// user's caps were never read. The run executes exactly the saved categories, so it inherited all of it.
// Each model reading below is one the understanding layer can plausibly return; every one must give
// the SAME plan: the user's explicit instructions win.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";
import { buildMonitoringPlan, renderMonitoringPlan } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import { decideCategories, readMonitoringInstructions } from "../../../../supabase/functions/_shared/monitoringInstructions.ts";
import { watchFromPlan } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext, readingCandidates } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { applyExecution, readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
Deno.env.set("LISA_V2_ENABLED", "true");
Deno.env.set("LISA_FIXTURE_MODE", "true");
Deno.env.set("LISA_FIXTURE_WORKSPACES", WORKSPACE);

const TEST1 = "Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days, excluding warehouse-only and distribution-only expansions.";
const TEST2 = "Create a one-time LISA monitoring draft. Expansion ONLY. Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days. Exclude technology adoption and hiring. Exclude warehouse-only and distribution-only expansions. Include mixed-use facilities only if manufacturing activity is explicitly confirmed. Maximum 3 searches and 6 source reads. LISA-only task. One-time draft without execution.";

const BRAIN = {
  schema_version: 2,
  company: { name: "Northwind", description: "B2B SaaS revenue platform" },
  target_customer: {
    industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Operations"],
  // The Brain's own buying signals include hiring and technology: they must not leak into an explicit request.
  triggers: ["Hiring plant managers", "Technology adoption", "Market expansion"],
  qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: ["Consumer retail"], manual_review_if: [] },
};
const memBase = { scope: "workspace", scope_ref: null, version: 1, source_type: "agent_suggestion", source_ref: null, source_url: null,
  verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent",
  observed_at: "2026-11-28T10:00:00Z", review_at: null, expires_at: null, updated_at: "2026-11-28T10:00:00Z", redacted_at: null, reason: null,
  created_by_kind: "agent", created_by_agent: "orion", approval_status: "approved", approved_by: "user-1", proposal_id: "p-1" };
const CRYPTO = { ...memBase, id: "mem-crypto", workspace_id: WORKSPACE, kind: "preference", category: "exclusions",
  fact_key: "exclusion.industry:cryptocurrency", value_type: "object", value: { type: "industry", value: "Cryptocurrency" } };
function tables(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-12T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-11-28T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [CRYPTO], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
    workforce_missions: [], workforce_mission_tasks: [],
  };
}
const SCOPE = [
  { field: "geography", op: "eq", value: "US" },
  { field: "industry", op: "in", value: ["manufacturing"] },
  { field: "employee_count", op: "range", value: { min: 10, max: 200 } },
];
const EXP = { event: "expansion", subject: "company", phrase: "manufacturing expansion announcements", recency_days: 90 };
const READINGS: Array<[string, unknown]> = [
  ["one correct part", modelRequest([{ objective: "source", entity: "signal", shape: "events", requirements: [EXP], filters: SCOPE }])],
  ["the model echoes the EXCLUDED events as requirements", modelRequest([{ objective: "source", entity: "signal", shape: "events", filters: SCOPE,
    requirements: [EXP, { event: "technology", subject: "company", phrase: "technology adoption" }, { event: "hiring", subject: "company", phrase: "hiring" }] }])],
  ["scope clauses split into duplicate LISA parts", modelRequest([
    { objective: "source", entity: "signal", shape: "events", requirements: [EXP], filters: SCOPE },
    { objective: "source", entity: "signal", shape: "events", requirements: [{ event: "technology", subject: "company", phrase: "technology adoption" }] },
    { objective: "source", entity: "signal", shape: "events", requirements: [{ event: "expansion", subject: "company", phrase: "warehouse-only and distribution-only expansions" }] }])],
  ["a monitor part plus an ungrounded technology requirement", modelRequest([{ objective: "monitor", entity: "market", filters: SCOPE,
    requirements: [EXP, { event: "technology", subject: "company", phrase: "automation investments" }] }])],
];

async function turn(prompt: string, reading: unknown) {
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "prose" }] });
  try { return { out: await sendTurn(prompt, t, undefined, { agent: "lisa" }), t, net }; } finally { net.restore(); }
}

for (const [label, reading] of READINGS) {
  Deno.test(`Test 2 (${label}): Expansion only, 3 searches, exclusions kept, LISA-only, nothing executed`, async () => {
    const { out, t, net } = await turn(TEST2, reading);
    assertEquals(out.status, 200);
    assertEquals(t.monitoring_plans.length, 1, out.content);
    const plan = t.monitoring_plans[0] as Record<string, unknown>;
    const scope = (plan.target as { scope: Record<string, unknown> }).scope;
    assertEquals(plan.signal_categories, ["expansion"]);
    assertEquals((plan.estimated_usage as { max_searches_per_scan: number }).max_searches_per_scan, 2); // The estimate counts the searches LISA's planner will run (plant + capacity for one industry), within the user's cap of 3 (scope.max_searches).
    assertEquals(plan.frequency, "once");
    assertEquals(scope.window_days, 90);
    assertEquals((plan.target as { company_size: unknown }).company_size, { min: 10, max: 200 });
    assertEquals(scope.facility_types, ["plant"], "warehouses are not in scope because the user excluded them");
    assertEquals(scope.excluded_facility_types, ["distribution_center"]);
    assertEquals((scope.excluded_categories as string[]).sort(), ["hiring", "technology"]);
    assertEquals(scope.mixed_use_requires_manufacturing, true);
    assertEquals(scope.max_searches, 3);
    const c = plan.constraints as { respects_exclusions: string[]; request_exclusions: string[] };
    assert(c.request_exclusions.some((x) => /technology adoption and hiring/i.test(x)), JSON.stringify(c));
    assert(c.request_exclusions.some((x) => /warehouse-only/i.test(x)));
    assert(c.respects_exclusions.some((x) => /consumer retail/i.test(x)), "the Brain's exclusions are still there");
    assertFalse(/Watching for: [^\n]*(Hiring|Technology)/.test(out.content), out.content);
    assertStringIncludes(out.content, "Excluded by your request");
    assertFalse(/planned it as a mission/i.test(out.content), "LISA-only: no mission");
    assertEquals(t.monitoring_subjects.length, 0);
    assertEquals(net.functionCalls.length, 0, "nothing executed");
  });
  Deno.test(`Test 1 (${label}): Expansion only, 3 searches, warehouses excluded, no duplicate LISA step`, async () => {
    const { out, t } = await turn(TEST1, reading);
    assertEquals(t.monitoring_plans.length, 1, out.content);
    const plan = t.monitoring_plans[0] as Record<string, unknown>;
    const scope = (plan.target as { scope: Record<string, unknown> }).scope;
    assertEquals(plan.signal_categories, ["expansion"]);
    assertEquals((plan.estimated_usage as { max_searches_per_scan: number }).max_searches_per_scan, 2); // The estimate counts the searches LISA's planner will run (plant + capacity for one industry), within the user's cap of 3 (scope.max_searches).
    assertEquals(scope.facility_types, ["plant"]);
    assertEquals(scope.excluded_facility_types, ["distribution_center"]);
    assertFalse(/planned it as a mission/i.test(out.content), out.content);
  });
}

Deno.test("Instructions: an exclusion's words never include; 'X-only' facilities are a site exclusion, not the category", () => {
  const i2 = readMonitoringInstructions(TEST2);
  assertEquals(i2.only_categories, ["expansion"]);
  assertEquals(i2.excluded_categories.sort(), ["hiring", "technology"]);
  assertEquals(i2.excluded_facility_types, ["distribution_center"]);
  assertEquals([i2.max_searches, i2.max_source_reads], [3, 6]);
  assert(i2.mixed_use_requires_manufacturing);
  const i1 = readMonitoringInstructions(TEST1);
  assertEquals(i1.excluded_categories, [], "excluding warehouse-only expansions does not exclude expansion");
  assertEquals(i1.only_categories, null);
  assertEquals(i1.excluded_facility_types, ["distribution_center"]);
  assertEquals([i1.max_searches, i1.max_source_reads], [null, null]);
  // Not restrictions: an agent, a kind of site, a condition.
  assertEquals(readMonitoringInstructions("LISA-only task. Warehouse-only sites are fine. Include them only if hiring is confirmed.").only_categories, null);
  assertEquals(readMonitoringInstructions("Watch funding rounds, not hiring, and no more than 2 searches").excluded_categories, ["hiring"]);
  assertEquals(readMonitoringInstructions("Watch funding rounds, not hiring, and no more than 2 searches").max_searches, 2);
  // Ordinary requests are unchanged: both asked, nothing excluded.
  const both = readMonitoringInstructions("companies that are expanding or hiring Account Executives. Do not execute it yet.");
  assertEquals(both.excluded_categories, []);
});

Deno.test("Precedence: exclusion > only > asked (grounded) > Brain > default; unconfigured sources never fill a default", () => {
  const ready = (c: string) => c !== "hiring";
  // Not asked at all: the Brain's hiring + technology; hiring has no source → left out, said so.
  const d = decideCategories({ message: "Monitor our ICP", requirements: [], declared: ["hiring", "technology"], ready });
  assertEquals(d.categories, ["technology"]);
  assertEquals(d.left_out, [{ category: "hiring", reason: "source_not_configured" }]);
  // Excluded beats the Brain, and the default.
  const e = decideCategories({ message: "Monitor our ICP, exclude technology and hiring", requirements: [], declared: ["hiring", "technology"], ready });
  assertEquals(e.categories, ["expansion"]);
  // An explicitly asked category stays even without a source (the plan shows it as not available).
  assertEquals(decideCategories({ message: "Watch hiring", requirements: [], declared: [], ready }).categories, ["hiring"]);
  // A model requirement not grounded in the user's words is left out.
  const g = decideCategories({ message: "Watch expansions", requirements: [{ event: "technology", phrase: "digital transformation" }], declared: [], ready });
  assertEquals(g.categories, ["expansion"]);
  assertEquals(g.left_out[0], { category: "technology", reason: "not_grounded_in_request" });
  // Everything excluded: nothing to watch (the plan is refused, never widened).
  const plan = buildMonitoringPlan({ request: { version: "request-v1", utterance: "x", objective: "monitor", ambiguity: [], provenance: {}, confidence: 1,
    authority: { may_spend: false, max_cost_units: null, requires_confirmation: true },
    parts: [{ id: "p1", objective: "monitor", subject: { entity: "market", references: [], filters: [] }, output: { shape: "events", count: null } }] } as RequestV1,
    message: "Monitor the market. Exclude hiring and expansion.", targeting: { industries: ["Manufacturing"], locations: [], excluded_industries: [],
      buying_signals: ["hiring", "expansion"] } as never, readiness: { lisa: true, jobs: true, fixture_mode: false } });
  assertEquals(plan.ok ? "ok" : plan.refusal, "nothing_to_watch");
});

Deno.test("Plan: the user's caps narrow searches and source reads; the reply states exclusions and what is not watched", () => {
  const p = buildMonitoringPlan({ request: { version: "request-v1", utterance: TEST2, objective: "monitor", ambiguity: [], provenance: {}, confidence: 1,
    authority: { may_spend: false, max_cost_units: null, requires_confirmation: true },
    parts: [{ id: "p1", objective: "monitor", subject: { entity: "market", references: [], filters: SCOPE as never },
      requirements: [EXP as never, { event: "hiring", subject: "company", phrase: "hiring" } as never], output: { shape: "events", count: null } }] } as RequestV1,
    message: TEST2.replace("Maximum 3 searches and 6 source reads", "Maximum 2 searches and 4 source reads"),
    targeting: { industries: ["Manufacturing"], locations: ["United States"], excluded_industries: ["Consumer retail"], buying_signals: [] } as never,
    readiness: { lisa: true, jobs: false, fixture_mode: false, source_reading: true } });
  assert(p.ok);
  assertEquals(p.plan.estimated_usage.max_searches_per_scan, 2);
  assertEquals(p.plan.estimated_usage.max_source_reads_per_scan, 4);
  const text = renderMonitoringPlan(p.plan);
  assertStringIncludes(text, "up to 2 searches and 4 source reads");
  assertStringIncludes(text, "Not watched: Hiring (you excluded it)");
  assertStringIncludes(text, "Mixed-use facilities: only when the source explicitly confirms manufacturing");
});

Deno.test("Run time: excluded categories never run; the plan's search cap truncates queries; excluded sites are not read", () => {
  const w = watchFromPlan({ id: "p", workspace_id: WORKSPACE, kind: "icp", status: "approved", title: "t",
    signal_categories: ["expansion", "hiring", "technology"],
    target: { industries: ["Manufacturing"], locations: ["United States"], company_size: { min: 10, max: 200 },
      scope: { window_days: 90, facility_types: ["plant"], excluded_facility_types: ["distribution_center"], excluded_categories: ["hiring", "technology"], max_searches: 2, max_source_reads: 4 } } });
  assert(w.ok);
  assertEquals(w.watch.categories, ["expansion"], "an older or edited plan still cannot run an excluded category");
  assertEquals(w.watch.limits, { max_searches: 2, max_source_reads: 4 });
  const now = new Date("2026-12-12T00:00:00Z");
  assert(planQueries(w.watch, collectContext(null, now, w.watch)).length <= 2);
  // An older plan with no limits: unchanged (up to 3 expansion queries).
  const old = watchFromPlan({ id: "p", workspace_id: WORKSPACE, kind: "icp", status: "approved", title: "t", signal_categories: ["expansion"],
    target: { industries: ["Manufacturing"], locations: ["United States"] } });
  assert(old.ok && old.watch.limits === undefined);
  const obs = (facility: string) => ({ category: "expansion", company_name: "Acme", company_domain: "acme.com", title: `Acme opens ${facility}`, description: "",
    attributes: { facility, location: "Ohio" }, event_date: "2026-12-01", date_precision: "day", source_url: `https://news.example/${facility}`, source_domain: "news.example",
    source_type: "news", excerpt: "", negation: null }) as never;
  const target = { window: null, size: null, geographies: [], facility_types: null, excluded_facility_types: ["distribution_center"] };
  const c = readingCandidates(w.watch, [obs("distribution_center"), obs("plant")], target, now);
  assertEquals(c.map((x) => [x.obs[0].attributes.facility, x.in_scope]).sort(), [["distribution_center", false], ["plant", true]]);
});

Deno.test("Routing: 'LISA-only' keeps only LISA's work; several LISA discovery parts are ONE step", () => {
  const part = (id: string, objective: string, entity: string, extra: Record<string, unknown> = {}) =>
    ({ id, objective, subject: { entity, references: [], filters: [] }, requirements: [], output: { shape: "events", count: null }, depends_on: [], ...extra });
  const exp = { requirements: [{ event: "expansion", subject: "company", phrase: "expansion" }] };
  const req = (parts: unknown[]) => ({ version: "request-v1", utterance: "", objective: "source", ambiguity: [], provenance: {}, confidence: 1,
    authority: { may_spend: false, max_cost_units: null, requires_confirmation: true }, parts } as unknown as RequestV1);
  const mixed = req([part("a", "source", "signal", exp), part("b", "source", "company", { output: { shape: "records", count: null } })]);
  const base = { addressed: null, panelMode: null };
  assertEquals(decideWorkforce(mixed, { ...base, directives: readDirectives("Find them") }).kind, "mission");
  // The agent restriction is the understanding's structured execution field, never a keyword.
  const lisaOnly = decideWorkforce(mixed, { ...base, directives: applyExecution(readDirectives("LISA-only task"), { plan_only: false, agent_restriction: "lisa" }) });
  assertEquals(lisaOnly.kind, "lisa_discovery");
  assertEquals(readDirectives("Only LISA please").only_agent, null, "no keyword reading of agent restrictions");
  assertEquals(applyExecution(readDirectives("x"), { plan_only: true, agent_restriction: null }).plan_only, true);
  assertEquals(applyExecution({ ...readDirectives("x"), plan_only: true }, { plan_only: false, agent_restriction: null }).plan_only, true, "plan-only only tightens");
  // A genuine mission that also has duplicate LISA discovery parts: one LISA step carrying both parts.
  const dup = req([part("a", "source", "signal", exp), part("b", "source", "signal", exp), part("c", "research", "company",
    { subject: { entity: "company", references: [{ kind: "prior_result", value: "them", cardinality: "all" }], filters: [] }, depends_on: ["a"], output: { shape: "records", count: null } })]);
  const m = decideWorkforce(dup, { ...base, directives: readDirectives("find and verify") });
  assert(m.kind === "mission");
  const lisa = m.tasks.filter((t) => t.capability === "market_event_discovery");
  assertEquals(lisa.length, 1);
  assertEquals(lisa[0].part_ids, ["a", "b"]);
});
