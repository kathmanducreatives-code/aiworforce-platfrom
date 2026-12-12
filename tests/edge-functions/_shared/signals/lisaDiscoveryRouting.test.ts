// LISA DISCOVERY vs HISTORY — Brain TEST, 2026-12-07. The owner's exact request for a NEW one-time scan
// was answered as an analysis of the (empty) recorded signals: no plan, no approval card, nothing
// discovered. The old rule reached the monitoring plan only for "monitor/watch … plan", and
// "explain" made it `analyze`. Now: finding new events → the existing reviewable DRAFT plan
// (approval and Run once stay separate; nothing is spent here); asking about recorded results →
// history; both → the plan first, the analysis after the run.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";
import { lisaModeForMessage } from "../../../../supabase/functions/_shared/lisaConverse.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const EXACT = "@LISA Prepare a one-time scan of US manufacturing companies for new plants and facilities, capacity expansion, funding rounds and hiring announcements in the last 90 days. Prioritize companies relevant to our Company Brain. Provide supporting sources and explain why each event could represent a buying opportunity. Run it once only.";

// FALLBACK ONLY (2026-12-07): this wording rule is used when understanding itself fails. The primary path is
// the meaning (workforce/route.ts), tested below and in workforce/workforceRouting.test.ts.
Deno.test("fallback classification: requests to find NEW events are discovery (watch); requests about recorded results are history", () => {
  for (const m of [EXACT, "Find new market signals.", "Scan for manufacturing expansions.", "Prepare a one-time monitoring plan.",
    "Discover recent funding announcements.", "Monitor companies for hiring activity.", "Look for new plant openings in Ohio",
    "Search the news for capacity expansions this month"]) {
    assertEquals(lisaModeForMessage(m), "watch", m);
  }
  for (const [m, mode] of [["Summarize my existing signals.", "analyze"], ["Analyse previous scan results.", "analyze"],
    ["Explain the signals we found.", "analyze"], ["What did the last scan find about funding?", "ask"],
    ["Brief me on our recorded signals", "brief"], ["Which buying signals should we prioritize, and why?", "ask"]] as const) {
    assertEquals(lisaModeForMessage(m), mode, m);
  }
  // A Signals-page chip: Watch is always kept; discovery wording overrides Brief/Ask/Analyze; history keeps the chip.
  assertEquals(lisaModeForMessage("Summarize my existing signals.", "watch"), "watch");
  assertEquals(lisaModeForMessage("Scan for manufacturing expansions.", "ask"), "watch");
  assertEquals(lisaModeForMessage("Summarize my existing signals.", "brief"), "brief");
});

const BRAIN = {
  schema_version: 2, company: { name: "Northwind", description: "Industrial software for manufacturers" },
  target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"],
    disqualifiers: { industries: ["Consumer retail"], company_types: [], domains: [], keywords: [], titles: [] } },
  buyer_personas: ["VP Operations"], triggers: ["New plant", "Capacity expansion"],
};
function tablesFor(): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-07T09:00:00Z" }],
    messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: BRAIN }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    // The previous (empty) real scan: exactly what LISA wrongly summarized.
    lisa_scan_runs: [{ id: "run-1", workspace_id: WORKSPACE, status: "completed", provider_calls: 5, started_at: "2026-12-03T10:00:00Z", counts: { events: 0 } }],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signal_event_evidence: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
  };
}
// What Chat Brain understands the owner's request to mean: a scan for new events (expansion, funding, hiring),
// and an explanation of what it finds, which depends on the scan.
const DISCOVERY_AND_EXPLAIN = modelRequest([
  { objective: "source", entity: "signal", shape: "events", requirements: [{ event: "expansion" }, { event: "funding" }, { event: "hiring" }],
    filters: [{ field: "industry", op: "in", value: ["Manufacturing"] }, { field: "geography", op: "in", value: ["United States"] }] },
  { objective: "read", entity: "signal", shape: "answer", depends_on: ["part1"] },
]);
const READINGS: Array<[string, unknown]> = [["discovery, then analysis", DISCOVERY_AND_EXPLAIN]];

Deno.test("the same words understood as a question about RECORDED signals are answered from the record (meaning decides, not keywords)", async () => {
  const tables = tablesFor();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: modelRequest([{ objective: "read", entity: "signal", shape: "answer", references: [{ kind: "saved_set", value: "my previous signals", cardinality: "all" }] }]) },
      { when: () => true, content: "No recorded signals are available to analyse." }] });
  try {
    const out = await sendTurn("@LISA explain my previous signals", tables);
    assertEquals(out.status, 200, JSON.stringify(out.body));
    assertStringIncludes(out.content, "No recorded signals are available");
    assertEquals(tables.monitoring_plans.length, 0, "no plan for a question about the past");
    assertEquals(net.functionCalls.length, 0);
  } finally { net.restore(); }
});

for (const [label, reading] of READINGS) {
  for (const via of ["chat (@LISA)", "Signals panel, Ask chip"] as const) {
    Deno.test(`exact prompt (${label}, via ${via}): a DRAFT one-time plan with expansion, funding and hiring — no scan, no provider, analysis deferred`, async () => {
      const tables = tablesFor();
      const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
        modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: reading }, { when: () => true, content: "No recorded signals are available to analyse." }] });
      try {
        const out = await sendTurn(EXACT, tables, via === "chat (@LISA)" ? undefined
          : { action_source: "signals_lisa", metadata: { department: "lisa", lisa_mode: "ask" } });
        assertEquals(out.status, 200, JSON.stringify(out.body));
        assertStringIncludes(out.content, "Draft monitoring plan saved — nothing is running");
        assertFalse(out.content.includes("No recorded signals are available"), "not an analysis of the old scan");
        assertStringIncludes(out.content, "once you approve this plan and press **Run once**");
        assertEquals(tables.monitoring_plans.length, 1);
        const plan = tables.monitoring_plans[0] as Record<string, unknown>;
        assertEquals(plan.status, "draft", "approval stays a separate step");
        assertEquals(plan.frequency, "once");
        const cats = plan.signal_categories as string[];
        for (const c of ["expansion", "funding", "hiring"]) assert(cats.includes(c), `${c} in ${cats}`);
        assertEquals(tables.lisa_scan_runs.length, 1, "no scan was started");
        assertEquals(net.functionCalls.length, 0, "lisa-monitor (or any function) was not called");
        assert(net.modelCalls.every((c) => !/firecrawl|apify|leadocean/i.test(c.host)), "no provider host");
      } finally { net.restore(); }
    });
  }
}
