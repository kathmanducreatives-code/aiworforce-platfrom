// PILOT CHAT NEVER PICKS A BLOCKED COMPANY, through the real handler with only `fetch` replaced.
// "Top 2" means the top 2 that may be contacted, in the saved outreach order. The gate's own rules are
// tested on real Postgres in tests/db-contract/companyGate.contract.test.ts. Fictional companies.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../_helpers/pilotTurn.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

const COMPANIES = [["Alpha Freight", "qualified"], ["Bravo Freight", "qualified"], ["Casino Group", "qualified"], ["Delta Freight", null], ["Echo Freight", "qualified"]] as const;
const domain = (n: string) => `${n.toLowerCase().replace(/ /g, "")}.example`;
function tables(o: { contact: boolean; rejected: string[] }): Record<string, Row[]> {
  return {
    conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1" }], messages: [],
    workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-01T09:00:00Z", profile: { schema_version: 2, company: { name: "DockFlow", description: "Dock scheduling software" },
      target_customer: { industries: ["Logistics"], geography: ["United States"], disqualifiers: { industries: ["Gambling"] } }, buyer_personas: ["VP Operations"] } }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    brain_decision_events: o.rejected.map((n, k) => ({ id: `d${k}`, workspace_id: WORKSPACE, subject_kind: "recommendation", subject_ref: domain(n), outcome: "rejected", decided_at: "2026-12-20T10:00:00Z" })),
    lead_candidates: COMPANIES.map(([name, verdict], k) => ({ id: `00000000-0000-4000-8000-00000000000${k}`, workspace_id: WORKSPACE, conversation_id: CONVERSATION, account_id: `a${k}`, contact_id: o.contact ? `c${k}` : null,
      status: "new", fit_score: 90 - k, reason: "stored", created_at: "2026-12-10T09:00:00Z", atlas_verdict: verdict, atlas_verified_at: verdict ? new Date(Date.now() - 86_400_000).toISOString() : null,
      accounts: { id: `a${k}`, name, domain: domain(name), industry: name.startsWith("Casino") ? "Gambling Facilities and Casinos" : "Logistics", location: "Columbus, Ohio", employee_count: "120", linkedin_url: null },
      contacts: o.contact ? { id: `c${k}`, full_name: `Person ${k}`, title: "VP Operations", linkedin_url: null } : null })),
    accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [], content_item: [], lisa_scan_runs: [], monitoring_subjects: [], monitoring_plans: [], signal_events: [],
    signal_event_evidence: [], signals: [], request_understanding_log: [], tasks: [], approvals: [], workspace_provider_connections: [], task_plans: [], activity_feed: [], company_web_evidence_cache: [],
  };
}
const READING = modelRequest([{ objective: "compose", entity: "person", references: [{ kind: "saved_set", value: "these leads", cardinality: "all" }] }]);
async function ask(message: string, o: { contact: boolean; rejected: string[]; broken?: boolean }) {
  const t = tables(o);
  if (o.broken) delete t.brain_decision_events;
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, functionReplies: { orchestrate: { plan_id: "p1", total_steps: 1, plan_summary: "Outreach", plan: { steps: [] }, agents: ["penn"] } },
    modelReplies: [{ when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: READING }, { when: () => true, content: "prose" }] });
  try {
    const out = await sendTurn(message, t, { action_source: "workflow_confirmation", metadata: { confirmed: true } });
    const sent = net.functionCalls.filter((c) => c.fn === "orchestrate").map((c) => JSON.stringify(c.body));
    return { out, sent };
  } finally { net.restore(); }
}

const ASKS = [
  { name: "draft outreach", message: "draft outreach to the top 2", contact: true },
  { name: "enrich and draft", message: "enrich and draft outreach to the top 2 of these leads", contact: true },
  { name: "enrich", message: "enrich the top 2", contact: true },
  { name: "find decision-makers", message: "find decision-makers at these companies", contact: false },
];
for (const a of ASKS) {
  Deno.test(`chat · ${a.name}: skips rejected and excluded companies, keeps the outreach order, and says who was left out`, async () => {
    const { out, sent } = await ask(a.message, { contact: a.contact, rejected: ["Alpha Freight"] });
    assertEquals(sent.length, 1, out.content);
    for (const no of ["Alpha", "alphafreight", "Casino", "00000000-0000-4000-8000-000000000000", "00000000-0000-4000-8000-000000000002"]) assert(!sent[0].includes(no), `${no} was sent: ${sent[0]}`);
    assert(sent[0].includes("bravofreight.example") || sent[0].includes("Bravo Freight"));
    assert(sent[0].includes("deltafreight.example") || sent[0].includes("Delta Freight"), "an unverified company is still allowed");
    assertStringIncludes(out.content, "I left out Alpha Freight (rejected by a person on your team on 2026-12-20); Casino Group (it may match your Company Brain exclusion \"industry Gambling\", but only a stored label or text says so: verify it with ATLAS first)");
  });
  Deno.test(`chat · ${a.name}: nobody left, or the check cannot run: nothing starts`, async () => {
    const none = await ask(a.message, { contact: a.contact, rejected: COMPANIES.map(([n]) => n) });
    assertEquals(none.sent, []);
    assertStringIncludes(none.out.content, "None of these companies can be contacted or enriched");
    const broken = await ask(a.message, { contact: a.contact, rejected: [], broken: true });
    assertEquals(broken.sent, []);
    assertStringIncludes(broken.out.content, "I couldn't check your exclusions and earlier rejections just now");
  });
}
