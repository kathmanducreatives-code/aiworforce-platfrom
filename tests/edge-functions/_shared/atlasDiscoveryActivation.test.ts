// ATLAS DISCOVERY WITHOUT ORION DELEGATION (Brain TEST, 2026-12-01).
//
// Hosted, an ATLAS sourcing request answered "Starting agent work … isn't switched on in this
// release": the preview card's Start sent the confirmed request to orchestrate, which the release
// guard (AGENTORY_DELEGATION_ENABLED=false) refuses. The approval-gated path is the card's embedded
// discovery plan (lead-pipeline), which the frontend uses whenever discovery is on and which
// withdraws that Start. These tests pin the chat side: with delegation OFF, an explicitly addressed
// ATLAS sourcing request is answered by ATLAS with a reviewable mission card, PLANNING ONLY, and
// nothing is delegated, started or spent. Delegation stays off throughout.

import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { sendTurn, modelRequest, SUPABASE_URL, WORKSPACE, CONVERSATION } from "../_helpers/pilotTurn.ts";
import { isLeadMissionV1 } from "../../../supabase/functions/_shared/leadMission.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const ASK = "Find 5 US manufacturing companies matching our Company Brain, with 10–200 employees, preferably showing expansion or hiring activity. Prepare the discovery plan first.";
const seed = (): Record<string, Row[]> => ({
  conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1" }],
  messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
  company_brain: [{ id: "cb", workspace_id: WORKSPACE, status: "active", onboarding_completed: true,
    profile: { schema_version: 2, target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200 } } } }],
  lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], monitoring_subjects: [], signal_events: [],
  request_understanding_log: [], tasks: [], approvals: [],
});
const isBrain = (s: string) => s.includes("REFERENCES — what the message points at");
const reading = modelRequest([{ objective: "source", entity: "company", count: 5,
  filters: [{ field: "industry", op: "eq", value: "manufacturing" }, { field: "location", op: "eq", value: "United States" }] }]);

async function turn(withDelegation: string | undefined) {
  const prev = Deno.env.get("AGENTORY_DELEGATION_ENABLED");
  if (withDelegation === undefined) Deno.env.delete("AGENTORY_DELEGATION_ENABLED"); else Deno.env.set("AGENTORY_DELEGATION_ENABLED", withDelegation);
  const tables = seed();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
    modelReplies: [{ when: (_u, s) => isBrain(s), content: reading }, { when: (_u, s) => !isBrain(s), content: "prose" }],
    functionReplies: {} });
  try {
    const r = await sendTurn(ASK, tables, undefined, { agent: "atlas" });
    return { r, net };
  } finally {
    net.restore();
    if (prev === undefined) Deno.env.delete("AGENTORY_DELEGATION_ENABLED"); else Deno.env.set("AGENTORY_DELEGATION_ENABLED", prev);
  }
}

Deno.test("delegation OFF: @ATLAS sourcing gets ATLAS's own reviewable mission card — planning only, nothing delegated or started", async () => {
  const { r, net } = await turn("false");
  assertEquals(r.status, 200);
  assertFalse(r.content.includes("isn't switched on"), `no release-guard refusal: ${r.content.slice(0, 160)}`);
  assertEquals(r.reply?.agent_slug, "atlas", "the plan is shown under ATLAS's identity");
  const card = r.metadata.workflow_confirmation as Record<string, unknown> | undefined;
  assert(card && isLeadMissionV1(card.lead_mission), "a reviewable mission card carries the compiled mission");
  assertEquals(r.metadata.specialist, { agent: "atlas", route: "lead_mission", mode: "planning", executed: false });
  assertEquals(net.functionCalls.length, 0, "nothing is delegated to orchestrate or any agent");
});

Deno.test("delegation OFF: a forged Start still cannot reach orchestrate (the release guard answers; nothing runs)", async () => {
  Deno.env.set("AGENTORY_DELEGATION_ENABLED", "false");
  const tables = seed();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
    modelReplies: [{ when: (_u, s) => isBrain(s), content: reading }, { when: (_u, s) => !isBrain(s), content: "prose" }], functionReplies: {} });
  try {
    const preview = await sendTurn(ASK, tables, undefined, { agent: "atlas" });
    const mission = (preview.metadata.workflow_confirmation as Record<string, unknown>).lead_mission;
    const started = await sendTurn(ASK, tables, { action_source: "lead_intake_card", metadata: { confirmed: true, lead_mission: mission } }, { agent: "atlas" });
    assert(started.content.includes("isn't switched on"), "a Start outside the discovery plan is refused");
    assertEquals(net.functionCalls.length, 0);
  } finally { net.restore(); Deno.env.delete("AGENTORY_DELEGATION_ENABLED"); }
});
