// DASHBOARD → ATLAS DISCOVERY FROM A WORKSPACE WITH NO CONVERSATIONS (ATLAS V5 integration).
//
// Manual testing (2026-11-29), Northwind and a brand-new "LISA Fixture Lab" workspace: the dashboard's
// "Find ICP-matching accounts" failed with "Action could not continue because conversation context
// was missing", and its form was prefilled "Industry: B2B, Company size: 1–50" although the Company
// Brain targets Manufacturing / Distribution, 10–200. Causes:
//   1. the launchers sent `action_source` with no conversation and no `entry: "page"`, so pilot-chat
//      refused them as a card action that had lost its thread;
//   2. the prefill read the SELLER's legacy `company.industry` / `company.category` and fell back to
//      hard-coded guesses, never the canonical `target_customer`;
//   3. they also sent `confirmed: true`, which — once (1) was fixed — would have skipped the costed
//      Start card and delegated paid discovery straight from a form.
// These tests drive the REAL pilot-chat handler (fake network; no provider, no paid call).
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../_helpers/fakeNetwork.ts";
import { modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../_helpers/pilotTurn.ts";
import { WORKFLOWS } from "../../../src/lib/workflows/registry.ts";
import { workflowLaunchCommand } from "../../../src/lib/workflows/launch.ts";
import { brainTargetingDefaults, workflowBrainValues } from "../../../src/lib/workflows/brainTargetingDefaults.ts";
import { compileCompanyBrainContext } from "../../../supabase/functions/_shared/companyBrainCompiler.ts";
import { radarTargeting } from "../../../supabase/functions/_shared/radarScanPlanner.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");

// The seller is a SaaS company; its TARGET is manufacturing/distribution, 10–200.
const NORTHWIND = {
  schema_version: 2,
  company: { name: "Northwind (fictional)", description: "B2B SaaS revenue platform", industry: "Software", category: "B2B SaaS", location: "Canada" },
  target_customer: { industries: ["Manufacturing", "Distribution"], geography: ["United States"],
    company_size: { min: 10, max: 200, label: "10-200" }, business_models: ["B2B"] },
  buyer_personas: ["Operations Manager", "Owner"],
};
const LEGACY_ONLY = { company: { industry: "Software", category: "SaaS" },
  icp: { industries: ["Logistics"], geographies: ["Ohio"], company_size: "50-500", buyer_roles: ["COO"] } };
const ICP = WORKFLOWS.find((w) => w.id === "find_icp_accounts")!;
const HIRING = WORKFLOWS.find((w) => w.id === "find_hiring_signal_accounts")!;

/** The form's values exactly as WorkflowConfigPanel builds them (field defaults, then the Brain). */
function formValues(wf: typeof ICP, profile: unknown) {
  const brain = workflowBrainValues(wf.id, profile);
  const v: Record<string, string | number | string[]> = {};
  for (const f of wf.fields) v[f.id] = brain[f.id] ?? f.defaultValue ?? "";
  return v;
}

function newWorkspace(profile: unknown): Record<string, Row[]> {
  return {
    conversations: [], // NO previous conversation — a brand-new workspace
    messages: [],
    workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
    company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-11-29T09:00:00Z", profile }],
    company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
    lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
    monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [],
    request_understanding_log: [], tasks: [], approvals: [],
  };
}
const isBrain = (s: string) => s.includes("REFERENCES — what the message points at");
const sourcing = modelRequest([{ objective: "source", entity: "company", count: 5 }]);

// ── the form inherits the CANONICAL target ─────────────────────────────────────────────────
Deno.test("ICP workflow prefill = the Brain's target market (Manufacturing/Distribution, 10–200), never the seller's B2B/SaaS or 1–50", () => {
  const v = formValues(ICP, NORTHWIND);
  assertEquals(v.industry, "Manufacturing, Distribution");
  assertEquals(v.size, "10–200");
  assertEquals(v.location, "United States");
  assertEquals(v.persona, "Operations Manager, Owner");
  assertEquals(v.category, "Manufacturing or Distribution");
  const text = ICP.buildPrompt(v);
  for (const wrong of ["B2B", "1–50", "Software", "SaaS", "Canada"]) assertFalse(text.includes(wrong), `prompt must not say ${wrong}: ${text}`);
  assertStringIncludes(text, "industry: Manufacturing, Distribution");
  assertStringIncludes(text, "size: 10–200");
});

Deno.test("Prefill matches the server's canonical targeting (radarTargeting) — v2 and legacy-only Brains", () => {
  for (const profile of [NORTHWIND, LEGACY_ONLY]) {
    const ui = brainTargetingDefaults(profile);
    const server = radarTargeting(compileCompanyBrainContext({ workspace_id: WORKSPACE, profile: profile as Record<string, unknown> }));
    assertEquals(ui.industries, server.industries);
    assertEquals(ui.locations, server.locations);
    assertEquals([ui.size.min, ui.size.max], [server.company_size.min, server.company_size.max]);
    assertEquals(ui.personas, server.buyer_personas);
  }
});

Deno.test("Empty Brain (new workspace): no guessed targeting — fields stay empty and the prompt defers to the Company Brain", () => {
  const v = formValues(ICP, {});
  for (const k of ["industry", "size", "location", "persona", "category"]) assertEquals(v[k], "", k);
  const text = ICP.buildPrompt({ ...v, category: "Logistics" });
  assertFalse(/B2B|1–50|USA/.test(text), text);
  assertStringIncludes(text, "Use our Company Brain targeting");
  const h = formValues(HIRING, NORTHWIND);
  assertEquals([h.industry, h.location, h.stage], ["Manufacturing, Distribution", "United States", "growth 51–250"]);
});

// ── the launch is a PAGE ENTRY and never an approval ───────────────────────────────────────
Deno.test("The ICP workflow prompt contains no negation a reader could take as a requirement", () => {
  const text = ICP.buildPrompt(formValues(ICP, NORTHWIND));
  assertFalse(/\bnot\b|\bno\b|\bwithout\b/i.test(text), text);
});

Deno.test("A workflow launch is a page entry with no conversation and never claims approval", () => {
  const cmd = workflowLaunchCommand(ICP, formValues(ICP, NORTHWIND), "workflow_center", "run_1");
  assertEquals(cmd.entry, "page");
  assertFalse("confirmed" in cmd.metadata);
  assertEquals(cmd.metadata.workflow_id, "find_icp_accounts");
  assertEquals(cmd.metadata.force_source, "icp_company_search");
  const forged = workflowLaunchCommand({ ...ICP, buildMetadata: () => ({ confirmed: true }) }, {}, "first_run_helper", "run_2");
  assertFalse("confirmed" in forged.metadata, "a definition cannot smuggle an approval");
});

Deno.test("No direct page caller sends an action_source to pilot-chat without a conversation or entry: 'page'", async () => {
  for (const f of ["src/pages/Workflows.tsx", "src/components/dashboard/FirstRunHelper.tsx", "src/components/help/AskPilotAboutPage.tsx"]) {
    const src = await Deno.readTextFile(new URL(`../../../${f}`, import.meta.url));
    assertFalse(src.includes("pilotChat("), `${f} goes through the chat command bus (page entry), not a bare pilotChat call`);
    assertFalse(/confirmed:\s*true/.test(src), `${f} must not pre-approve discovery`);
  }
});

// ── the real handler: a workspace with NO conversations ─────────────────────────────────────
for (const [label, profile] of [["Northwind-shaped Brain", NORTHWIND], ["empty Brain (LISA Fixture Lab)", {}]] as const) {
  Deno.test(`Dashboard "Find ICP-matching accounts" from a workspace with no conversations (${label}): conversation created, Start card shown, nothing delegated`, async () => {
    const tables = newWorkspace(profile);
    const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
      modelReplies: [{ when: (_u, s) => isBrain(s), content: sourcing }, { when: (_u, s) => !isBrain(s), content: "prose" }] });
    try {
      const values = { ...formValues(ICP, profile), category: formValues(ICP, profile).category || "Logistics" };
      const cmd = workflowLaunchCommand(ICP, values, "workflow_center", "run_e2e");
      const out = await sendTurn(cmd.text, tables, { action_source: cmd.action_source, metadata: cmd.metadata },
        { conversation: null, entry: cmd.entry });
      assertEquals(out.status, 200, JSON.stringify(out.body));
      assertFalse(String(out.body.error ?? "").includes("conversation context was missing"));
      assertEquals(tables.conversations.length, 1, "a conversation is created for the launch");
      assertEquals(tables.conversations[0].workspace_id, WORKSPACE, "bound to this workspace");
      assertEquals(out.body.conversation_id, tables.conversations[0].id, "the client is told which conversation to open");
      assertEquals(net.functionCalls.filter((c) => c.fn === "orchestrate").length, 0, "no discovery is delegated from a form");
      assertFalse("pending_clarification" in out.metadata, `no clarification stop: ${out.content.slice(0, 160)}`);
      assert(out.metadata.workflow_confirmation, `the costed Start card is shown (got: ${out.content.slice(0, 160)})`);
      assertEquals((out.metadata.outcome as { reason?: string }).reason, "awaiting_start");
      const mission = JSON.stringify((out.metadata.workflow_confirmation as Record<string, unknown>).lead_mission ?? out.metadata.lead_mission);
      if (profile === NORTHWIND) {
        assertStringIncludes(mission, "Manufacturing", "the mission targets the Brain's industries");
        assertFalse(mission.includes("1–50") || mission.includes("\"B2B SaaS\""), "no seller description or guessed size");
      }
    } finally { net.restore(); }
  });
}

Deno.test("Even a page entry that claims confirmed:true gets the preview, never a paid delegation", async () => {
  const tables = newWorkspace(NORTHWIND);
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables,
    modelReplies: [{ when: (_u, s) => isBrain(s), content: sourcing }, { when: (_u, s) => !isBrain(s), content: "prose" }] });
  try {
    const cmd = workflowLaunchCommand(ICP, formValues(ICP, NORTHWIND), "workflow_center", "run_x");
    const out = await sendTurn(cmd.text, tables, { action_source: "workflow_center", metadata: { ...cmd.metadata, confirmed: true } },
      { conversation: null, entry: "page" });
    assertEquals(out.status, 200);
    assert(out.metadata.workflow_confirmation, "preview, not execution");
    assertEquals(net.functionCalls.filter((c) => c.fn === "orchestrate").length, 0);
  } finally { net.restore(); }
});

Deno.test("The card rule is unchanged: a CARD action without its conversation is still refused", async () => {
  const tables = newWorkspace(NORTHWIND);
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables, modelReplies: [] });
  try {
    const out = await sendTurn("Enrich the top 5 leads.", tables, { action_source: "post_lead_actions_card", metadata: {} }, { conversation: null });
    assertEquals(out.status, 400);
    assertEquals(tables.conversations.length, 0);
  } finally { net.restore(); }
});
