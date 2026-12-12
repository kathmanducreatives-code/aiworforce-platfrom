// MONITOR TARGET vs EXCLUSIONS — Brain TEST hosted acceptance, 2026-11-29 (fixture workspace
// 88def1a7…). The owner's exact prompt produced "Draft monitoring plan saved — nothing is running.
// Watch Consumer retail": the Company Brain's EXCLUDED industry became a named-company TARGET.
// The Brain below is the Brain TEST fixture configuration (BRAIN_TEST_RUNBOOK A5/A7 + the
// approved Cryptocurrency memory exclusion). Each model reading is one the reader can plausibly
// return for this sentence; every one must give the SAME ICP-wide plan.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";
import { buildMonitoringPlan, planTargetProblem, renderMonitoringPlan, termsOverlap } from "../../../../supabase/functions/_shared/monitoringPlan.ts";
import type { RequestV1 } from "../../../../supabase/functions/_shared/requestV1.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const PROMPT = "Create a monitoring plan to identify US manufacturing and distribution companies with 10–200 employees that are expanding or hiring Account Executives. Follow our Company Brain qualification rules and exclusions. Do not execute it yet.";
const BRAIN_TEST_FIXTURE = {
  schema_version: 2,
  company: { name: "LISA Fixture Lab", description: "B2B SaaS revenue platform" },
  target_customer: {
    industries: ["Manufacturing", "Distribution"], geography: ["United States"],
    company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Sales", "Head of Revenue"],
  triggers: ["Hiring Account Executives", "Market expansion"],
  qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: ["Consumer retail"], manual_review_if: [] },
};
const memBase = { scope: "workspace", scope_ref: null, version: 1, source_type: "agent_suggestion", source_ref: null, source_url: null,
  verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent",
  observed_at: "2026-11-28T10:00:00Z", review_at: null, expires_at: null, updated_at: "2026-11-28T10:00:00Z", redacted_at: null, reason: null,
  created_by_kind: "agent", created_by_agent: "orion", approval_status: "approved", approved_by: "user-1", proposal_id: "p-1" };
const CRYPTO = { ...memBase, id: "mem-crypto", workspace_id: WORKSPACE, kind: "preference", category: "exclusions",
  fact_key: "exclusion.industry:cryptocurrency", value_type: "object", value: { type: "industry", value: "Cryptocurrency" } };

function tablesFor(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-11-29T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-11-28T09:00:00Z", profile: BRAIN_TEST_FIXTURE }],
    company_brain_memory: [CRYPTO], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
  };
}
const REQS = [{ event: "expansion", subject: "company", phrase: "expanding" },
  { event: "hiring", subject: "company", phrase: "hiring Account Executives", qualifier: { role_terms: ["Account Executive"] } }];
const POSITIVE = [
  { field: "industry", op: "in", value: ["manufacturing", "distribution"] },
  { field: "geography", op: "eq", value: "US" },
  { field: "employee_count", op: "range", value: { min: 10, max: 200 } },
];
const READINGS: Array<[string, unknown]> = [
  ["exclusion read as a named company", modelRequest([{ objective: "monitor", entity: "company", requirements: REQS,
    references: [{ kind: "named", value: "Consumer retail" }] }])],
  ["exclusion as a named company + positive filters", modelRequest([{ objective: "monitor", entity: "company", requirements: REQS,
    references: [{ kind: "named", value: "Consumer retail" }], filters: POSITIVE }])],
  ["market with positive filters and a NOT filter", modelRequest([{ objective: "monitor", entity: "market", requirements: REQS,
    filters: [...POSITIVE, { field: "industry", op: "not", value: ["Consumer retail"] }] }])],
  ["industries as named references", modelRequest([{ objective: "monitor", entity: "company", requirements: REQS,
    references: [{ kind: "named", value: "manufacturing" }, { kind: "named", value: "distribution" }] }])],
  ["company_name filter holding the exclusion", modelRequest([{ objective: "monitor", entity: "company", requirements: REQS,
    filters: [{ field: "company_name", op: "eq", value: ["Consumer retail"] }, ...POSITIVE] }])],
];

async function turn(reading: unknown, action?: { action_source: string; metadata: Record<string, unknown> }) {
  const tables = tablesFor();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "prose" }] });
  try { return { out: await sendTurn(PROMPT, tables, action), tables, net }; } finally { net.restore(); }
}

for (const [label, reading] of READINGS) {
  for (const via of ["chat", "LISA Watch"] as const) {
    Deno.test(`Exact prompt (${label}, via ${via}): ONE ICP-wide plan for Manufacturing + Distribution; Consumer retail stays an exclusion`, async () => {
      const { out, tables, net } = await turn(reading, via === "LISA Watch"
        ? { action_source: "signals_lisa", metadata: { department: "lisa", lisa_mode: "watch" } } : undefined);
      assertEquals(out.status, 200);
      assertStringIncludes(out.content, "Draft monitoring plan saved — nothing is running");
      assertFalse(/Watch\s+\**Consumer retail/i.test(out.content), out.content);
      assertEquals(tables.monitoring_plans.length, 1);
      const plan = tables.monitoring_plans[0] as Record<string, unknown>;
      const target = plan.target as Record<string, unknown>;
      assertEquals(plan.kind, "icp", "several industries are one ICP-wide plan, never a named-company watch");
      assertEquals((target.industries as string[]).map((x) => x.toLowerCase()).sort(), ["distribution", "manufacturing"]);
      assertFalse(JSON.stringify([plan.title, target.label, target.industries, target.identifier ?? null]).toLowerCase().includes("retail"),
        "the excluded industry is nowhere in the POSITIVE target");
      const excluded = (plan.constraints as { respects_exclusions: string[] }).respects_exclusions;
      assert(excluded.some((x) => /consumer retail/i.test(x)), "Consumer retail is an exclusion");
      assert(excluded.some((x) => /crypto/i.test(x)), "the approved memory exclusion is kept");
      assertEquals(target.company_size, { min: 10, max: 200 });
      assertEquals(planTargetProblem(plan as never), null, "the stored plan is consistent");
      assertEquals(tables.monitoring_subjects.length, 0, "nothing activated");
      assertEquals(net.functionCalls.length, 0, "nothing executed");
    });
  }
}

Deno.test("The stored bad draft ('Watch Consumer retail') is recognised as contradicting its own exclusions", () => {
  const bad = { kind: "company", target: { label: "Consumer retail", identifier: "Consumer retail" },
    constraints: { respects_exclusions: ["Consumer retail", "Cryptocurrency"] } };
  assertEquals(planTargetProblem(bad)?.code, "target_excluded");
  assertEquals(planTargetProblem({ kind: "company", target: { label: "Acme", identifier: "Acme" }, constraints: {} })?.code, "target_not_a_company");
  assertEquals(planTargetProblem({ kind: "company", target: { label: "Acme", identifier: "acme-fixture.example" }, constraints: {} }), null);
  assertEquals(planTargetProblem({ kind: "icp", target: { industries: ["Retail"], excluded_industries: ["Consumer retail"] } })?.code, "target_excluded");
  assert(termsOverlap("Consumer retail", "consumer retail") && termsOverlap("retail", "Consumer Retail") && !termsOverlap("Manufacturing", "Consumer retail"));
});

const req = (parts: unknown[]) => ({ version: "request-v1", utterance: PROMPT, objective: "monitor", ambiguity: [], provenance: {}, confidence: 0.9,
  authority: { mode: "none" }, parts } as unknown as RequestV1);
const TARGETING = { industries: ["Manufacturing", "Distribution"], locations: ["United States"], company_size: { min: 10, max: 200 },
  business_models: ["B2B"], buyer_personas: [], buying_signals: [], job_titles: [], qualification: { required_evidence: [], reject_if: [], manual_review_if: [] },
  excluded_industries: ["Consumer retail", "Cryptocurrency"], evidence_requirements: ["source_url", "event_date"] };
const R = { lisa: true, jobs: false, fixture_mode: true };

Deno.test("A target that IS an exclusion is refused; an unidentifiable 'company' is refused; a real domain is a company plan", () => {
  const part = (refs: unknown[], filters: unknown[] = []) => ({ id: "p1", objective: "monitor", subject: { entity: "company", references: refs, filters }, output: {} });
  const onlyRetail = buildMonitoringPlan({ request: req([part([], [{ field: "industry", op: "in", value: ["Consumer retail"] }])]),
    message: "Monitor consumer retail companies", targeting: TARGETING, readiness: R });
  assertEquals(onlyRetail.ok ? "ok" : onlyRetail.refusal, "target_excluded");
  const acme = buildMonitoringPlan({ request: req([part([{ kind: "named", value: "Acme" }])]), message: "Watch Acme",
    company: { label: "Acme", identifier: "Acme" }, targeting: TARGETING, readiness: R });
  assertEquals(acme.ok ? "ok" : acme.refusal, "unresolved_company");
  const real = buildMonitoringPlan({ request: req([part([{ kind: "named", value: "acme-fixture.example" }])]), message: "Watch acme-fixture.example",
    company: { label: "acme-fixture.example", identifier: "acme-fixture.example" }, targeting: TARGETING, readiness: R });
  assert(real.ok && real.plan.kind === "company");
});

Deno.test("Fixture mode: the reply says 0 credits are charged; a one-time plan points to Run once, not recurring activation", () => {
  const p = buildMonitoringPlan({ request: req([{ id: "p1", objective: "monitor", subject: { entity: "market", references: [], filters: [] }, requirements: REQS, output: {} }]),
    message: PROMPT, targeting: TARGETING, readiness: R });
  assert(p.ok);
  assertEquals(p.plan.frequency, "once");
  const text = renderMonitoringPlan(p.plan);
  assertStringIncludes(text, "0 credits here");
  assertStringIncludes(text, "Run once");
  assertStringIncludes(text, "Recurring monitoring is not needed");
  assertFalse(/then activate it/i.test(text));
  const real = buildMonitoringPlan({ request: req([{ id: "p1", objective: "monitor", subject: { entity: "market", references: [], filters: [] }, requirements: REQS, output: {} }]),
    message: PROMPT + " weekly", targeting: TARGETING, readiness: { ...R, fixture_mode: false } });
  assert(real.ok);
  assertStringIncludes(renderMonitoringPlan(real.plan), "credits) per scan");
});

// ── 2026-12-01: case-insensitive exclusions; one-time plans never talk about activation ─────────
import { uniqueTerms } from "../../../../supabase/functions/_shared/monitorTargetGuard.ts";
Deno.test("Exclusions are de-duplicated case- and spacing-insensitively (first spelling kept)", () => {
  assertEquals(uniqueTerms(["Consumer retail", "consumer retail", "Consumer  Retail", "Cryptocurrency", "cryptocurrency"]), ["Consumer retail", "Cryptocurrency"]);
  const p = buildMonitoringPlan({ request: req([{ id: "p1", objective: "monitor", subject: { entity: "market", references: [],
    filters: [{ field: "industry", op: "not", value: ["consumer retail", "CRYPTOCURRENCY"] }] }, requirements: REQS, output: {} }]),
    message: PROMPT, targeting: TARGETING, readiness: R });
  assert(p.ok);
  assertEquals(p.plan.constraints.respects_exclusions, ["Consumer retail", "Cryptocurrency"]);
});
Deno.test("A one-time plan's stored and rendered text never asks for recurring activation", () => {
  const p = buildMonitoringPlan({ request: req([{ id: "p1", objective: "monitor", subject: { entity: "market", references: [], filters: [] }, requirements: REQS, output: {} }]),
    message: PROMPT, targeting: TARGETING, readiness: { ...R, jobs: false } });
  assert(p.ok);
  assertEquals(p.plan.frequency, "once");
  const text = `${renderMonitoringPlan(p.plan)}\n${p.plan.constraints.execution}`;
  assertFalse(/activat/i.test(text), text);
  assertStringIncludes(p.plan.constraints.execution, "Run once");
});
