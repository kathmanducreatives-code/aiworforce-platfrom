// ONE WORKFORCE through pilot-chat (the real handler, fake network). The acceptance scenario:
// a cross-agent request becomes a mission (LISA → ATLAS → ORION), LISA's step is a DRAFT plan,
// ATLAS is honestly blocked without Apify, ORION evaluates on resume, nothing is paid for or published.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";
import type { MissionTask, WorkforceMission } from "../../../../supabase/functions/_shared/workforce/mission.ts";

/** The assistant-message metadata these tests read (pilot-chat writes it). */
type Meta = { type?: string; workforce_mission: WorkforceMission; lisa?: { mode?: string }; lead_verification: { selection: unknown } };

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const BRAIN = {
  schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["VP Operations"], triggers: ["New plant", "Capacity expansion"],
};
function tables(extra: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [],
    lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: [], signal_event_evidence: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [], ...extra,
  };
}
const WORKFLOW = "Find US manufacturers that recently announced expansion plans, determine which match our ICP, and recommend the best opportunities.";
const WORKFLOW_READING = modelRequest([
  { objective: "source", entity: "company", requirements: [{ event: "expansion" }],
    filters: [{ field: "industry", op: "in", value: ["Manufacturing"] }, { field: "geography", op: "in", value: ["United States"] }] },
  { objective: "research", entity: "company", references: [{ kind: "prior_result", value: "which", cardinality: "all" }], depends_on: ["part1"] },
  { objective: "converse", entity: "company", shape: "answer", depends_on: ["part2"] },
]);
const PROVIDERS = /firecrawl|apify|leadocean/i;

async function turn(message: string, t: Record<string, Row[]>, reading: unknown, o: { agent?: string; functionReplies?: Record<string, unknown> } = {}) {
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, functionReplies: o.functionReplies,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "Grounded answer." }] });
  try {
    const out = await sendTurn(message, t, undefined, { agent: o.agent });
    return { out, net };
  } finally { net.restore(); }
}

Deno.test("acceptance 1: the cross-agent request becomes a mission card + LISA's DRAFT plan; no scan, no provider, nothing approved", async () => {
  const t = tables();
  const { out, net } = await turn(WORKFLOW, t, WORKFLOW_READING);
  assertEquals(out.status, 200, JSON.stringify(out.body));
  const assistant = t.messages.filter((m) => m.role === "assistant");
  const missionMsg = assistant.find((m) => (m.metadata as Record<string, unknown>)?.type === "workforce_mission")!;
  assert(missionMsg, "the mission card was posted");
  const mission = (missionMsg.metadata as Meta).workforce_mission;
  assertEquals(mission.tasks.map((x: MissionTask) => `${x.agent}:${x.capability}`), [
    "lisa:market_event_discovery", "atlas:identity_resolution", "atlas:company_verification", "orion:opportunity_evaluation", "orion:opportunity_prioritisation"]);
  assertEquals(mission.workspace_id, WORKSPACE);
  assertStringIncludes(String(missionMsg.content), "I understood: source company (expansion)");
  // LISA's step: the existing monitoring DRAFT, attributed to LISA, after the mission card.
  assertEquals(out.reply?.agent_slug, "lisa");
  assertStringIncludes(out.content, "Draft monitoring plan saved — nothing is running");
  assertEquals(t.monitoring_plans.length, 1);
  assertEquals((t.monitoring_plans[0] as Row).status, "draft");
  assertEquals((t.monitoring_plans[0] as Row).source_ref, `conversation:${CONVERSATION}`);
  assertEquals(net.functionCalls.length, 0, "no function (lisa-monitor, lead-pipeline) was called");
  assert(net.modelCalls.every((c) => !PROVIDERS.test(c.host)), "no provider host");
  assertEquals(t.lead_candidates.length, 0, "no qualification invented");
});

Deno.test("acceptance 2: resume after LISA's scan with ATLAS blocked (no Apify) — LISA not repeated, ATLAS blocked, ORION evaluates", async () => {
  const t = tables();
  await turn(WORKFLOW, t, WORKFLOW_READING);
  const mission = (t.messages.find((m) => (m.metadata as Meta | null)?.type === "workforce_mission")!.metadata as Meta).workforce_mission;
  // The owner approved and pressed Run once on the Signals page; LISA stored one corroborated event.
  const plan = t.monitoring_plans[0] as Row;
  plan.status = "approved";
  t.lisa_scan_runs.push({ id: "run-1", workspace_id: WORKSPACE, run_key: `plan:${plan.id}:r1`, status: "ok", credits: 20, model_usd: 0.004, provider_calls: 5, started_at: "2099-01-01T00:00:00Z", counts: {} });
  const S1 = "11111111-1111-4111-8111-111111111111";
  t.signal_events.push({ id: S1, workspace_id: WORKSPACE, signal_type: "expansion", signal_category: "expansion", origin: "lisa", subject_type: "company",
    subject_key: "harbor-fabrication", account_id: null, occurred_at: "2026-12-05", observed_at: "2099-01-01T00:00:00Z", verification_status: "corroborated", confidence: "high",
    provider: "firecrawl", source_url: "https://news.example.com/harbor", lifecycle_status: "active", dedupe_key: "harbor:expansion", created_at: "2099-01-01T00:00:00Z",
    normalized_value: { company_name: "Harbor Fabrication", title: "Harbor Fabrication opens a new plant in Ohio", is_fixture: false } });
  t.workspace_provider_connections.push({ workspace_id: WORKSPACE, provider: "apify", status: "not_connected" });

  const { out, net } = await turn("Resume the previous incomplete mission.", t, modelRequest([{ objective: "converse", entity: "conversation", shape: "answer" }]),
    { functionReplies: { "daily-brief": { brief: { recommendations: [{ id: "R-atlas-verify" }, { id: "R-lyra-x" }] } } } });
  assertEquals(out.status, 200, JSON.stringify(out.body));
  const resumed = (out.metadata as Meta).workforce_mission;
  assertEquals(resumed.mission_id, mission.mission_id, "the same mission");
  const by = Object.fromEntries(resumed.tasks.map((x: MissionTask) => [x.capability, x]));
  assertEquals(by.market_event_discovery.status, "completed");
  assertEquals(t.monitoring_plans.length, 1, "discovery not repeated");
  assertEquals(by.identity_resolution.status, "blocked");
  assertStringIncludes(by.identity_resolution.blocker ?? "", "Apify is not connected");
  assertEquals(by.company_verification.status, "blocked");
  assertEquals(by.opportunity_evaluation.status, "completed");
  assertStringIncludes(by.opportunity_evaluation.next, "unverified evidence");
  assertEquals(by.opportunity_evaluation.handoff.signal_ids, [S1], "LISA's reference travels to ORION");
  assertEquals(resumed.status, "blocked");
  assertEquals(net.functionCalls.map((c) => c.fn), ["daily-brief"], "only ORION's brief engine; no lisa-monitor, no lead-pipeline run");
  assert(net.modelCalls.every((c) => !PROVIDERS.test(c.host)));
});

Deno.test("acceptance 3: plan controls never run or change anything from chat", async () => {
  const t = tables({ monitoring_plans: [{ id: "plan-9", workspace_id: WORKSPACE, kind: "icp", status: "approved", title: "US manufacturing expansions", frequency: "once", created_at: "2026-12-06T09:00:00Z" }] });
  const run = await turn("Run this approved scan once.", t, modelRequest([{ objective: "source", entity: "signal", shape: "events", requirements: [{ event: "expansion" }] }]));
  assertStringIncludes(run.out.content, "Press **Run once** on the Signals page");
  assertEquals(run.net.functionCalls.length, 0);
  const stop = await turn("Stop the monitoring plan.", t, modelRequest([{ objective: "monitor", entity: "market" }]));
  assertStringIncludes(stop.out.content, "press **Pause**");
  assertEquals((t.monitoring_plans[0] as Row).status, "approved", "unchanged");
  assertEquals(t.monitoring_plans.length, 1, "no new plan");
});

Deno.test("acceptance 4: @ATLAS verify the ten previous companies → the verification card for the latest discovery; no search, no purchase", async () => {
  Deno.env.set("LEAD_PIPELINE_VERIFY_ENABLED", "enabled");
  try {
    const leads = Array.from({ length: 10 }, (_, i) => ({ id: `lead-${i}`, workspace_id: WORKSPACE, lead_type: "lead_pipeline", plan_id: "plan-b7", account_id: `acct-${i}`, raw: { agentory_pipeline: { plan_id: "plan-b7" } }, created_at: `2026-12-0${(i % 5) + 1}T09:00:00Z` }));
    const t = tables({ lead_candidates: leads });
    const { out, net } = await turn("@ATLAS verify the ten previous companies", t,
      modelRequest([{ objective: "research", entity: "company", references: [{ kind: "prior_result", value: "the ten previous companies", cardinality: "all" }], count: 10 }]));
    assertEquals(out.status, 200, JSON.stringify(out.body));
    assertEquals(out.reply?.agent_slug, "atlas");
    assertEquals(out.metadata.type, "lead_verification");
    assertEquals((out.metadata as Meta).lead_verification.selection, { plan_id: "plan-b7" });
    assertStringIncludes(out.content, "I will not search for new companies");
    assertEquals(net.functionCalls.length, 0, "the plan is requested by the card, not here");
    assertEquals(t.lead_candidates.length, 10);
  } finally { Deno.env.delete("LEAD_PIPELINE_VERIFY_ENABLED"); }
});

Deno.test("acceptance 5: an @mention is a hint — '@LISA' with a compose meaning is not forced into a LISA analysis", async () => {
  const t = tables();
  const { out, net } = await turn("@LISA draft a LinkedIn post about our new plant partnership", t, modelRequest([{ objective: "compose", entity: "content", shape: "artifact" }]),
    { functionReplies: { orchestrate: { ok: true } } });
  assertEquals(out.status, 200, JSON.stringify(out.body));
  assertFalse(t.messages.some((m) => (m.metadata as Meta | null)?.lisa?.mode), "not LISA's analysis turn");
  assertEquals(net.functionCalls.map((c) => c.fn), ["orchestrate"], "the existing compose route (a draft), exactly as without the mention");
  assertEquals(t.monitoring_plans.length, 0);
});
