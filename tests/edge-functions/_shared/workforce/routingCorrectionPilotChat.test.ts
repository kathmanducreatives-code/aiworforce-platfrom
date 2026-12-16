// S2 END TO END (2026-12-16): the reading that produced the hosted failure, through pilot-chat, with no
// provider connected. "Which of our 10 existing leads best match our ICP? …" read as research → converse
// must reach ORION's answer from the 10 stored leads: no mission card, no verification step, no function
// call, no provider host. The same message with an explicit verification ask still plans ATLAS's check.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const BRAIN = {
  schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["VP Operations"], triggers: ["New plant"],
};
const LEADS: Row[] = Array.from({ length: 10 }, (_, i) => ({ id: `lead-${i + 1}`, workspace_id: WORKSPACE, company_name: `Lead ${i + 1} Manufacturing`,
  status: "pending", fit_score: 50 + i, reason: null, created_at: "2026-12-01T09:00:00Z" }));
function tables(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: LEADS.map((l) => ({ ...l })), accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [],
    lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: [], signal_event_evidence: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [],
  };
}
const S2 = "Which of our 10 existing leads best match our ICP? Rank them and explain what evidence is missing for each.";
const PARTS = [
  { objective: "research", entity: "company", references: [{ kind: "saved_set", value: "our 10 existing leads", cardinality: "all" as const }], count: 10 },
  { objective: "converse", entity: "company", shape: "answer", depends_on: ["part1"] },
];
const PROVIDERS = /firecrawl|apify|leadocean/i;

async function turn(reading: unknown) {
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "Ranked from the stored leads." }] });
  try { return { out: await sendTurn(S2, t, undefined, {}), t, net }; } finally { net.restore(); }
}
const trace = (t: Record<string, Row[]>) => (t.messages.find((m) => m.role === "assistant" && (m.metadata as Record<string, unknown>)?.routing_trace)?.metadata as
  { routing_trace?: { part_rewrites?: unknown[]; workforce?: { kind: string } | null } } | undefined)?.routing_trace;

Deno.test("S2 e2e: the failed first-attempt reading (research → converse, analytical asks) is answered from held leads — no mission, no verification, no provider", async () => {
  for (let run = 0; run < 3; run++) {
    const { out, t, net } = await turn({ ...modelRequest(PARTS), asks: [
      { text: "which best match our ICP", kind: "assess_fit", part_id: "part1" },
      { text: "rank them", kind: "evaluate_recommend", part_id: "part2" },
      { text: "explain what evidence is missing", kind: "opinion", part_id: "part2" }] });
    assertEquals(out.status, 200, JSON.stringify(out.body));
    assertFalse(t.messages.some((m) => (m.metadata as Record<string, unknown> | null)?.type === "workforce_mission"), "no mission card");
    assertFalse(/verification|\$0\.25/i.test(out.content) && /approve/i.test(out.content), out.content);
    assertEquals(net.functionCalls.length, 0, "no function (lead-pipeline, lisa-monitor) was called");
    assert(net.modelCalls.every((c) => !PROVIDERS.test(c.host)), "no provider host");
    assertEquals(t.lead_candidates.length, 10, "the stored leads are untouched");
    const tr = trace(t);
    if (tr) {
      assertEquals(tr.part_rewrites, [{ part: "part1", from: "research", to: "read", why: "analysis_of_held_records" }]);
      assert(tr.workforce?.kind !== "mission");
    }
  }
});

Deno.test("S2 e2e control: an explicit verification ask over the same leads still plans ATLAS's check (approval-bound, nothing run)", async () => {
  const { out, t, net } = await turn({ ...modelRequest(PARTS), asks: [
    { text: "verify our 10 existing leads", kind: "qualify", part_id: "part1" },
    { text: "rank them", kind: "evaluate_recommend", part_id: "part2" }] });
  assertEquals(out.status, 200, JSON.stringify(out.body));
  const mission = t.messages.find((m) => (m.metadata as Record<string, unknown> | null)?.type === "workforce_mission");
  assert(mission, "verification was asked for: ATLAS → ORION mission");
  assertEquals(net.functionCalls.length, 0, "planned, never executed");
  assert(net.modelCalls.every((c) => !PROVIDERS.test(c.host)));
});
