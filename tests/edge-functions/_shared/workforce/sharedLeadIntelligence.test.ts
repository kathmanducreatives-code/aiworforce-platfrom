// SHARED WORKFORCE INTELLIGENCE: existing companies are read from the workspace, resolved server-side
// to canonical selections, and never reported "unavailable" because a conversation does not hold them.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { leadBatches, renderLeadBatches, type LeadBatch } from "../../../../supabase/functions/_shared/workforceIntelligence.ts";
import { resolveLeadReference } from "../../../../supabase/functions/_shared/workforce/leadReferences.ts";
import type { RoutingTrace } from "../../../../supabase/functions/_shared/workforce/routingTrace.ts";
import { atlasPlanningPrompt } from "../../../../supabase/functions/_shared/specialistTurns.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const P1 = "11111111-aaaa-4aaa-8aaa-000000000001", P2 = "22222222-bbbb-4bbb-8bbb-000000000002";
const lead = (i: number, plan: string, at: string, extra: Record<string, unknown> = {}): Row => ({
  id: `lead-${plan.slice(0, 4)}-${i}`, workspace_id: WORKSPACE, lead_type: "lead_pipeline", plan_id: plan, account_id: `acct-${plan.slice(0, 4)}-${i}`,
  status: "new", created_at: at, raw: { agentory_pipeline: { plan_id: plan, statuses: { qualification: "pending" } } }, ...extra,
});
const batch = (plan: string, companies: number, at: string, pending = companies, account_ids: string[] = []): LeadBatch =>
  ({ plan_id: plan, companies, newest_at: at, verified: companies - pending, pending, rejected: 0, account_ids });

Deno.test("lead batches: grouped by discovery, newest first, verdicts counted, other workspaces and other lead types ignored", () => {
  const rows = [
    ...Array.from({ length: 10 }, (_, i) => lead(i, P1, `2026-12-02T09:0${i}:00Z`)),
    lead(0, P2, "2026-12-06T09:00:00Z", { raw: { agentory_pipeline: { plan_id: P2, company_verification: { verdict: "qualified" } } } }),
    lead(1, P2, "2026-12-06T09:01:00Z", { atlas_verdict: "rejected" }),
    { ...lead(9, P2, "2026-12-07T00:00:00Z"), workspace_id: "other-ws" },
    { ...lead(8, P2, "2026-12-07T00:00:00Z"), lead_type: "manual" },
  ];
  const b = leadBatches(rows, WORKSPACE);
  assertEquals(b.map((x) => [x.plan_id, x.companies, x.verified, x.pending, x.rejected]), [[P2, 2, 1, 0, 1], [P1, 10, 0, 10, 0]]);
  assertEquals(b[1].account_ids.length, 10);
  const text = renderLeadBatches(b)!;
  assertStringIncludes(text, "latest discovery");
  assertStringIncludes(text, "Never say they are unavailable");
  assertFalse(/acct-|lead-/.test(text), "no ids or names in the prompt block");
  assertEquals(renderLeadBatches(undefined), null, "not loaded → nothing rendered");
});

Deno.test("reference resolution: canonical selection, clarification only when several batches genuinely match", () => {
  const one = [batch(P1, 10, "2026-12-02")];
  const two = [batch(P2, 4, "2026-12-06"), batch(P1, 10, "2026-12-02")];
  const twoTens = [batch(P2, 10, "2026-12-06"), batch(P1, 10, "2026-12-02")];
  const r = (batches: LeadBatch[] | null, text: string, count: number | null = null, extra = {}) =>
    resolveLeadReference({ batches, origin: "leads", requestedCount: count, referenceText: text, ...extra });

  const a = r(one, "the ten companies from my previous discovery", 10);
  assert(a.kind === "batch"); assertEquals(a.selection, { plan_id: P1 }); assertEquals(a.note, null);
  const b = r(two, "the ten companies", 10);
  assert(b.kind === "batch" && b.basis === "count_match"); assertEquals(b.selection, { plan_id: P1 });
  const c = r(twoTens, "the ten companies", 10);
  assertEquals(c.kind, "ambiguous", "two batches of ten and nothing to tell them apart");
  const d = r(twoTens, "the ten companies from my previous discovery", 10);
  assert(d.kind === "batch" && d.basis === "latest"); assertEquals(d.selection, { plan_id: P2 });
  const e = r(two, "the companies we found earlier");
  assert(e.kind === "batch" && e.basis === "latest"); assertEquals(e.selection, { plan_id: P2 });
  const f = r(two, "those manufacturers");
  assertEquals(f.kind, "ambiguous");
  const g = r(two, "those manufacturers", null, { conversationPlanId: P1 });
  assert(g.kind === "batch" && g.basis === "conversation"); assertEquals(g.selection, { plan_id: P1 }, "the discovery this conversation showed");
  const h = r([batch(P2, 4, "2026-12-06", 0), batch(P1, 10, "2026-12-02", 10)], "my existing pending leads");
  assert(h.kind === "batch" && h.basis === "pending"); assertEquals(h.selection, { plan_id: P1 }, "the batch that still has pending companies");
  const i = r(one, "the ten companies", 12);
  assert(i.kind === "batch"); assertStringIncludes(i.note!, "You mentioned 12; that discovery has 10.");
  assertEquals(r([], "my previous discovery").kind, "none");
  const u = r(null, "my previous discovery");
  assert(u.kind === "none" && u.reason === "unreadable", "a failed read is never reported as 'no companies'");
});

Deno.test("reference resolution: 'the companies LISA identified' → LISA's canonical accounts, or an honest identity gap", () => {
  const batches = [batch(P1, 10, "2026-12-02", 10, ["acct-1", "acct-2", "acct-3"])];
  const held = resolveLeadReference({ batches, origin: "signals", requestedCount: null, referenceText: "the companies LISA identified", lisaAccountIds: ["acct-2", "acct-9"] });
  assert(held.kind === "batch" && held.basis === "lisa_accounts");
  assertEquals(held.selection, { account_ids: ["acct-2"] });
  const gap = resolveLeadReference({ batches, origin: "signals", requestedCount: null, referenceText: "the companies LISA identified", lisaAccountIds: [], lisaCompanyEvents: 3 });
  assert(gap.kind === "none" && gap.reason === "lisa_unresolved");
  assertStringIncludes(gap.message, "3 recorded events");
  assertStringIncludes(gap.message, "identity resolution");
});

Deno.test("ATLAS's planning prompt carries the recorded batches and forbids asking the user to list them", () => {
  const prompt = atlasPlanningPrompt({ contract: null, workspaceContext: null, focus: null, assessment: null, handoff: null, executionRequested: false,
    intel: { signals: [], scans: [], plans: [], has_fixtures: false, lead_batches: [batch(P1, 10, "2026-12-02")] } });
  assertStringIncludes(prompt, "<recorded_companies>");
  assertStringIncludes(prompt, "10 companies");
  assertStringIncludes(prompt, "never ask the user to list them");
  assertFalse(prompt.includes("No recorded signal names this company, so there is nothing recorded to qualify against"));
});

// ── through the real pilot-chat handler ──
function tables(extra: Record<string, Row[]> = {}): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [], company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [],
    lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: [], signal_event_evidence: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [], ...extra,
  };
}
const TEN = Array.from({ length: 10 }, (_, i) => lead(i, P1, `2026-12-02T09:0${i}:00Z`));
const VERIFY_READING = modelRequest([{ objective: "research", entity: "company",
  references: [{ kind: "prior_result", value: "the ten companies from my previous discovery", cardinality: "all" }], count: 10 }]);
async function turn(message: string, t: Record<string, Row[]>, reading: unknown) {
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "Grounded answer." }] });
  try { return { out: await sendTurn(message, t, undefined, {}), net }; } finally { net.restore(); }
}

Deno.test("T3 with verification switched off: the ten are found and named as such — disabled, not missing; no generic plan, nothing run", async () => {
  Deno.env.delete("LEAD_PIPELINE_VERIFY_ENABLED");
  const t = tables({ lead_candidates: [...TEN] });
  const { out, net } = await turn("@ATLAS Verify the ten companies from my previous discovery without finding new companies.", t, VERIFY_READING);
  assertEquals(out.status, 200, JSON.stringify(out.body));
  assertEquals(out.reply?.agent_slug, "atlas");
  assertEquals(out.metadata.type, "lead_verification_disabled");
  assertStringIncludes(out.content, "10 companies");
  assertStringIncludes(out.content, "LEAD_PIPELINE_VERIFY_ENABLED");
  assertFalse(/unavailable|paste|list them|provide the (company )?names/i.test(out.content), "never asks for data that exists");
  assertEquals((out.metadata.lead_reference as Record<string, unknown>).plan_id, P1);
  assertEquals(net.functionCalls.length, 0);
  assertEquals(net.modelCalls.filter((c) => !/REFERENCES/.test(c.system ?? "")).length, 0, "no generated planning text");
});

Deno.test("T3 with verification on and two batches of ten: one short clarification, nothing planned", async () => {
  Deno.env.set("LEAD_PIPELINE_VERIFY_ENABLED", "enabled");
  try {
    const t = tables({ lead_candidates: [...TEN, ...Array.from({ length: 10 }, (_, i) => lead(i, P2, `2026-12-05T09:0${i}:00Z`))] });
    const { out, net } = await turn("@ATLAS verify the ten companies", t,
      modelRequest([{ objective: "research", entity: "company", references: [{ kind: "saved_set", value: "the ten companies", cardinality: "all" }], count: 10 }]));
    assertEquals(out.metadata.type, "lead_verification_clarification");
    assertStringIncludes(out.content, "Which one should I verify");
    assertEquals(net.functionCalls.length, 0);
  } finally { Deno.env.delete("LEAD_PIPELINE_VERIFY_ENABLED"); }
});

Deno.test("routing trace: every stage of the turn is on the reply — structure only, no words, no values, no secrets", async () => {
  Deno.env.delete("LEAD_PIPELINE_VERIFY_ENABLED");
  const t = tables({ lead_candidates: [...TEN] });
  const { out } = await turn("@ATLAS Verify the ten companies from my previous discovery without finding new companies.", t, VERIFY_READING);
  const tr = out.metadata.routing_trace as RoutingTrace;
  assertEquals(tr.version, "routing-trace-1");
  assertEquals(tr.understanding.ok, true);
  assert(tr.request && tr.workforce);
  assertEquals(tr.addressed, "atlas");
  assertEquals(tr.request.parts[0].objective, "research");
  assertEquals(tr.request.parts[0].references, [{ kind: "prior_result", cardinality: "all" }]);
  assertEquals(tr.workforce.kind, "atlas_verify");
  assertEquals(tr.workforce.capability, "company_verification");
  assertEquals(tr.surface, "atlas_verification_disabled_reply");
  assertEquals(tr.flags.LEAD_PIPELINE_VERIFY_ENABLED, false);
  const text = JSON.stringify(tr);
  assertFalse(text.includes("previous discovery"), "the user's words are not stored in the trace");
  assertFalse(/sk-|Bearer|apikey/i.test(text));
});
