// Priority 1 acceptance — the pilot-chat drafting path for lisa-research-1, through the real handler
// with the fake network (no provider, no paid model: every model reply below is synthetic).
//   flag off (the default, and Brain TEST today): the draft stores the deterministic Brain plan and
//            makes NO research-planning model call;
//   flag on: one planning call; valid rewrites are stored, an invalid one is refused and recorded,
//            and the saved estimate still counts exactly the stored queries.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { installFakeNetwork, type Row } from "../../_helpers/fakeNetwork.ts";
import { CONVERSATION, modelRequest, sendTurn, SUPABASE_URL, WORKSPACE } from "../../_helpers/pilotTurn.ts";
import { watchFromPlan, type PlanRow } from "../../../../supabase/functions/_shared/lisa/fixtureMode.ts";
import { planQueries } from "../../../../supabase/functions/_shared/lisa/collectors.ts";
import { collectContext } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { RESEARCH_PLAN_VERSION, type ResearchPlanV1 } from "../../../../supabase/functions/_shared/lisa/researchPlan.ts";
import { SCENARIOS } from "./adaptiveResearchScenarios.ts";

Deno.env.set("LEAD_CREDIT_ENFORCEMENT", "observe");
Deno.env.set("MODEL_SPEND_ENFORCEMENT", "observe");
Deno.env.set("LISA_V2_ENABLED", "true");
// Fixture mode (synthetic data, never charged) makes LISA "ready" without any provider key.
Deno.env.set("LISA_FIXTURE_MODE", "true");
Deno.env.set("LISA_FIXTURE_WORKSPACES", WORKSPACE);

const DENTAL = SCENARIOS[0];
const PROMPT = DENTAL.message;
const tables = (): Record<string, Row[]> => ({
  conversations: [{ id: CONVERSATION, workspace_id: WORKSPACE, user_id: "user-1", title: "New chat", created_at: "2026-12-24T09:00:00Z" }],
  messages: [], workspace_members: [{ id: "wm", workspace_id: WORKSPACE, user_id: "user-1", role: "owner" }],
  company_brain: [{ id: "cb", workspace_id: WORKSPACE, onboarding_completed: true, updated_at: "2026-12-20T09:00:00Z", profile: DENTAL.profile }],
  company_brain_memory: [], company_brain_revisions: [], company_brain_memory_proposals: [],
  lead_candidates: [], accounts: [], contacts: [], outreach_drafts: [], saved_outputs: [],
  monitoring_subjects: [], monitoring_plans: [], signal_events: [], signals: [], request_understanding_log: [], tasks: [], approvals: [],
  workforce_missions: [], workforce_mission_tasks: [],
});
const READING = modelRequest([{ objective: "monitor", entity: "market",
  filters: [{ field: "geography", op: "eq", value: "US" }, { field: "industry", op: "in", value: ["Dental practices"] }],
  requirements: DENTAL.asks.map((a) => ({ event: a.event, subject: "company", phrase: a.phrase })) }]);
const IS_RESEARCH = (s: string) => s.includes("You write web-search queries that find NEWS of business events");
const REWRITE = { queries: [
  { objective_id: "expansion:1", query: "dental group opens second dental clinic location United States" },
  { objective_id: "technology:1", query: "hospital systems switch practice management software" },   // excluded by the Brain
] };

async function draft(flag: boolean) {
  if (flag) Deno.env.set("LISA_RESEARCH_MODEL", "true"); else Deno.env.delete("LISA_RESEARCH_MODEL");
  const t = tables();
  const net = installFakeNetwork({ supabaseUrl: SUPABASE_URL, tables: t, modelReplies: [
    { when: (_u, s) => s.includes("REFERENCES — what the message points at"), content: READING },
    { when: (_u, s) => IS_RESEARCH(s), content: REWRITE },
    { when: () => true, content: "prose" },
  ] });
  try {
    const out = await sendTurn(PROMPT, t, undefined, { agent: "lisa" });
    return { out, t, net };
  } finally { net.restore(); Deno.env.delete("LISA_RESEARCH_MODEL"); }
}
const stored = (t: Record<string, Row[]>) => {
  assertEquals(t.monitoring_plans.length, 1, "one draft saved");
  const row = t.monitoring_plans[0] as Record<string, unknown>;
  const scope = (row.target as { scope: Record<string, unknown> }).scope;
  return { row, research: scope.research as ResearchPlanV1 };
};
const runQueries = (row: Record<string, unknown>) => {
  const w = watchFromPlan({ ...(row as unknown as PlanRow), status: "approved" });
  assert(w.ok);
  return planQueries(w.watch, collectContext(null, new Date("2026-12-24T12:00:00Z"), w.watch)).map((q) => q.query);
};

Deno.test("adaptive research · pilot-chat (flag off): the Brain plan is stored, no planning model call, nothing executed", async () => {
  const { out, t, net } = await draft(false);
  assertEquals(out.status, 200, out.content);
  const { row, research } = stored(t);
  assertEquals(research.version, RESEARCH_PLAN_VERSION);
  assertEquals(research.basis, "brain_template");
  assertFalse(net.modelCalls.some((c) => IS_RESEARCH(c.system)), "no research-planning model call when the flag is off");
  assertEquals((row.estimated_usage as { max_searches_per_scan: number }).max_searches_per_scan, research.queries.length);
  assertEquals(runQueries(row), research.queries.map((q) => q.query));
  assertEquals(row.status, "draft");
  assertEquals(net.functionCalls.length, 0, "drafting delegates nothing");
  assert(research.queries.every((q) => !/manufactur|plant|factory/i.test(q.query)));
});

Deno.test("adaptive research · pilot-chat (flag on): one planning call, valid rewrite stored, excluded proposal refused", async () => {
  const { t, net } = await draft(true);
  const { row, research } = stored(t);
  assertEquals(net.modelCalls.filter((c) => IS_RESEARCH(c.system)).length, 1, "exactly one planning call");
  assertEquals(research.basis, "mixed");
  assert(research.queries.some((q) => q.source === "model" && q.query === REWRITE.queries[0].query));
  assert(research.rejected.some((x) => x.reason.startsWith("excluded_term:")), JSON.stringify(research.rejected));
  assertFalse(research.queries.some((q) => /hospital systems/i.test(q.query)));
  // The approved bound: the estimate the user sees counts exactly what the run will send.
  assertEquals((row.estimated_usage as { max_searches_per_scan: number }).max_searches_per_scan, research.queries.length);
  assertEquals(runQueries(row), research.queries.map((q) => q.query));
  assertEquals(row.status, "draft");
});
