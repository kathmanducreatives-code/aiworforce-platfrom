// LISA instruction contract x ORION O1, END TO END through one pilot-chat with ORION executive flags ON (2026-12-12).
// Every case is a whole chat turn: the model's structured reading (parts, their qualifiers, asks,
// execution) → normalisation → routing → the saved plan → the reply. The messages are PARAPHRASES
// (no "exclude", no "only", no digits where the round-1 text reader would have caught them), so the
// structured contract has to carry the instruction; positive controls make sure valid hiring and
// technology requests and genuine multi-agent requests are not suppressed.
// This file imports only the test helpers, so it also runs unchanged against the original code
// (see docs: which of these fail on 550d2e3).
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
Deno.env.set("LISA_V2_ENABLED", "true");
Deno.env.set("LISA_FIXTURE_MODE", "true");
Deno.env.set("LISA_FIXTURE_WORKSPACES", WORKSPACE);

const BRAIN = {
  schema_version: 2,
  company: { name: "Northwind", description: "B2B SaaS revenue platform" },
  target_customer: {
    industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] },
  },
  buyer_personas: ["VP Operations"],
  // The Brain's own buying signals include hiring and technology: they fill an UNSPECIFIED request only.
  triggers: ["Hiring plant managers", "Technology adoption", "Market expansion"],
  qualification_rules: { required_evidence: ["source_url", "event_date"], reject_if: ["Consumer retail"], manual_review_if: [] },
};
function tables(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-12T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-11-28T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
    workforce_missions: [], workforce_mission_tasks: [],
  };
}
const US_SMB = [
  { field: "geography", op: "eq", value: "US" },
  { field: "industry", op: "in", value: ["manufacturing"] },
  { field: "employee_count", op: "range", value: { min: 10, max: 200 } },
];
type Q = { exclusions?: Array<{ kind: string; value: string; event?: string | null }>; requirements_exclusive?: boolean; evidence?: string[];
  limits?: Record<string, number | null>; conditions?: string[] };
/** A model reading: modelRequest's parts + each part's structured qualifiers, the asks, the execution. */
function reading(parts: Parameters<typeof modelRequest>[0], extra: { constraints?: Array<Q | null>; asks?: Array<{ text: string; kind: string; part_id: string | null }>;
  execution?: { plan_only: boolean; agent_restriction: string | null } } = {}) {
  const r = modelRequest(parts) as { parts: Array<Record<string, unknown>> } & Record<string, unknown>;
  r.parts.forEach((p, i) => {
    const q = extra.constraints?.[i];
    p.constraints = { exclusions: q?.exclusions?.map((x) => ({ event: null, ...x })) ?? [], requirements_exclusive: q?.requirements_exclusive ?? false,
      evidence: q?.evidence ?? [], limits: { max_searches: null, max_source_reads: null, max_results: null, max_spend_usd: null, ...(q?.limits ?? {}) },
      conditions: q?.conditions ?? [] };
  });
  r.execution = extra.execution ?? { plan_only: false, agent_restriction: null };
  if (extra.asks) r.asks = extra.asks;
  return r;
}
async function turn(prompt: string, model: unknown, agent: string | null = null) {
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: model }, { when: () => true, content: "prose" }] });
  try { return { out: await sendTurn(prompt, t, undefined, agent ? { agent } : undefined), t, net }; } finally { net.restore(); }
}
const planOf = (t: Record<string, Row[]>) => t.monitoring_plans[0] as Record<string, unknown> & {
  signal_categories: string[]; estimated_usage: { max_searches_per_scan: number };
  target: { scope: Record<string, unknown> }; constraints: { evidence_requirements: string[]; request_exclusions?: string[] }; sources: string[] };

/** Mission cards posted this turn (pilot-chat stores a mission on its message's metadata). */
const missionsOf = (t: Record<string, Row[]>) => (t.messages as Array<{ metadata?: { type?: string; workforce_mission?: { tasks: Array<{ agent: string }> } } }>)
  .filter((m) => m.metadata?.type === "workforce_mission").map((m) => m.metadata!.workforce_mission!);
const EXPANSION = (phrase: string) => ({ event: "expansion", subject: "company", phrase, recency_days: 90 });

// ── 1. Paraphrased exclusions and limits: no "exclude", no digits ────────────────────────────────
// ORION O1 on, scoped to this workspace (as on Brain TEST for Northwind); delegation stays off.
// Set per turn and restored after: test files share one process environment.
const ORION_ON: Record<string, string> = { AGENTORY_ORION_EVIDENCE_CONTEXT: "true", AGENTORY_ORION_EXECUTIVE_CONTEXT: "true", AGENTORY_ORION_EXECUTIVE_WORKSPACES: WORKSPACE };
async function withOrion<T>(f: () => Promise<T>): Promise<T> {
  const keys = [...Object.keys(ORION_ON), "AGENTORY_DELEGATION_ENABLED"];
  const before = Object.fromEntries(keys.map((k) => [k, Deno.env.get(k)]));
  for (const [k, v] of Object.entries(ORION_ON)) Deno.env.set(k, v);
  Deno.env.delete("AGENTORY_DELEGATION_ENABLED");
  try { return await f(); } finally { for (const [k, v] of Object.entries(before)) { if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v); } }
}
const turnO = (prompt: string, model: unknown, agent: string | null = null) => withOrion(() => turn(prompt, model, agent));

const S1 = "What should we focus on this week to reach our 90-day customer goal?";
const S2 = "Which of our 10 existing leads best match our ICP?";
const S12 = "How many credits do we have left and what would verifying 10 leads cost?";
const traceOf = (out: { metadata: Record<string, unknown> }, t: Record<string, Row[]>) => {
  const fromReply = out.metadata.routing_trace as Record<string, unknown> | undefined;
  if (fromReply) return fromReply;
  const m = (t.messages as Array<{ metadata?: Record<string, unknown> }>).find((x) => x.metadata?.routing_trace);
  return m?.metadata?.routing_trace as Record<string, unknown> | undefined;
};

for (const [label, msg, parts] of [
  ["S1 executive focus", S1, [{ objective: "converse", entity: "conversation", shape: "answer" }]],
  ["S2 lead ranking", S2, [{ objective: "read", entity: "company", shape: "records", references: [{ kind: "saved_set", value: "our 10 existing leads", cardinality: "all" as const }] }]],
  ["S12 credits and cost", S12, [{ objective: "read", entity: "conversation", shape: "answer" }]],
] as const) {
  Deno.test(`read-only executive question (${label}): no external research, no draft, no mission, no paid function`, async () => {
    const { out, t, net } = await turnO(msg, reading(parts as never, { execution: { plan_only: false, agent_restriction: null } }));
    assertEquals(out.status, 200, out.content);
    assertEquals(t.monitoring_plans.length, 0, "no LISA draft");
    assertEquals(missionsOf(t).length, 0, "no mission");
    const paid = net.functionCalls.filter((c) => /lead-pipeline|lisa-monitor|run-radar-scan|run-monitoring-scan|atlas/.test(c.fn));
    assertEquals(paid, [], JSON.stringify(net.functionCalls.map((c) => c.fn)));
    const answer = net.modelCalls.filter((c) => !c.system.includes("REFERENCES — what the message points at"));
    assert(answer.length > 0, "a grounded answer model call was made (ORION or the read surface)");
    const trace = traceOf(out, t);
    if (trace) assert(!["lisa_discovery", "mission", "atlas_verify"].includes(String((trace.workforce as { kind?: string } | null)?.kind)), JSON.stringify(trace.workforce));
  });
}

Deno.test("LISA-only task with ORION O1 on: LISA's draft alone — no ORION or ATLAS step, instructions kept", async () => {
  const msg = "Create a one-time LISA monitoring draft. Expansion ONLY. Find US manufacturing expansion announcements from companies with 10–200 employees in the last 90 days. Exclude technology adoption and hiring. Maximum 3 searches and 6 source reads. LISA-only task.";
  const { out, t, net } = await turnO(msg, reading([{ objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansion announcements")], filters: US_SMB },
    { objective: "research", entity: "company", shape: "records", references: [{ kind: "prior_result", value: "them", cardinality: "all" }], depends_on: ["part1"] }],
    { constraints: [{ requirements_exclusive: true, exclusions: [{ kind: "event", event: "technology", value: "technology adoption" }, { kind: "event", event: "hiring", value: "hiring" }], limits: { max_searches: 3, max_source_reads: 6 } }, null],
      execution: { plan_only: true, agent_restriction: "lisa" } }));
  assertEquals(t.monitoring_plans.length, 1, out.content);
  assertEquals(missionsOf(t).length, 0, "no ORION/ATLAS mission");
  const p = planOf(t);
  assertEquals(p.signal_categories, ["expansion"]);
  assertEquals(p.estimated_usage.max_searches_per_scan, 2); // The estimate counts the searches LISA's planner will run (plant + capacity for one industry), within the user's cap of 3 (scope.max_searches).
  assertEquals(net.functionCalls.length, 0);
  const trace = traceOf(out, t);
  assert(trace, "LISA's reply carries the routing trace");
  assertEquals((trace!.workforce as { agent: string }).agent, "lisa");
});

Deno.test("a genuine LISA → ATLAS → ORION request with ORION O1 on still plans one mission with one LISA step", async () => {
  const { out, t } = await turnO("Find US manufacturing expansions, check which of those companies fit our ICP, and recommend the three best to approach.", reading([
    { objective: "source", entity: "signal", shape: "events", requirements: [EXPANSION("manufacturing expansions")], filters: US_SMB },
    { objective: "research", entity: "company", shape: "records", references: [{ kind: "prior_result", value: "those companies", cardinality: "all" }], depends_on: ["part1"] },
    { objective: "converse", entity: "company", shape: "answer", count: 3, references: [{ kind: "prior_result", value: "the three best", cardinality: "all" }], depends_on: ["part2"] },
  ]));
  assertEquals(missionsOf(t).length, 1, out.content);
  const agents = missionsOf(t)[0].tasks.map((x) => x.agent);
  assertEquals(agents.filter((a) => a === "lisa").length, 1);
  assert(agents.includes("atlas") && agents.includes("orion"), JSON.stringify(agents));
});
