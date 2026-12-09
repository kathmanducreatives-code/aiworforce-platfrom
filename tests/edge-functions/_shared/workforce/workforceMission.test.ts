// THE MISSION — LISA → ATLAS → ORION with ATLAS blocked (no Apify), derived from each agent's records.
import { assert, assertEquals, assertFalse, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { decideWorkforce } from "../../../../supabase/functions/_shared/workforce/route.ts";
import { readDirectives } from "../../../../supabase/functions/_shared/workforce/directives.ts";
import { createMission, deriveMission, EMPTY_FACTS, renderMission, type MissionFacts } from "../../../../supabase/functions/_shared/workforce/mission.ts";
import { reading } from "../../_helpers/workforceReading.ts";

const WS = "b808bdab-224a-4dff-84e1-35273cd2b2d7";
const MSG = "Find US manufacturers that recently announced expansion plans, determine which match our ICP, and recommend the best opportunities.";
const req = reading(MSG, [
  { objective: "source", entity: "company", events: ["expansion"], filters: [["industry", ["Manufacturing"]], ["geography", ["United States"]]] },
  { objective: "research", entity: "company", refs: [["prior_result", "which", "all"]], deps: ["p1"] },
  { objective: "converse", entity: "company", shape: "answer", deps: ["p2"] },
]);

function mission() {
  const d = decideWorkforce(req, { addressed: null, panelMode: null, directives: readDirectives(MSG) });
  assert(d.kind === "mission");
  return createMission({ mission_id: "m-1", workspace_id: WS, conversation_id: "c-1", created_at: "2026-12-07T10:00:00Z",
    request: req, tasks: d.tasks, addressed: null, directives: readDirectives(MSG), brain_fingerprint: "brain@2026-12-01" });
}
const S1 = "11111111-1111-4111-8111-111111111111", S2 = "22222222-2222-4222-8222-222222222222";
const scanned: MissionFacts = {
  ...EMPTY_FACTS,
  monitoringPlan: { id: "plan-1", status: "approved", estimated_usd: 0.1, title: "US manufacturing expansions" },
  scan: { status: "ok", credits: 20, model_usd: 0.004, provider_calls: 5 },
  signals: [
    { id: S1, company: "Harbor Fabrication", account_id: "acct-harbor", level: "corroborated", useful: true },
    { id: S2, company: "Ridgeview Plastics", account_id: null, level: "single_source", useful: false },
  ],
  apify: "not_connected",
};

Deno.test("new mission: what was understood, five tasks, LISA first; nothing approved, nothing spent", () => {
  const m = mission();
  assertEquals(m.understood.map((p) => [p.objective, p.entity, p.events]), [["source", "company", ["expansion"]], ["research", "company", []], ["converse", "company", []]]);
  assertEquals(m.tasks.map((t) => [t.agent, t.status]), [["lisa", "planned"], ["atlas", "waiting"], ["atlas", "waiting"], ["orion", "waiting"], ["orion", "waiting"]]);
  assertEquals(m.status, "planned");
  assert(m.tasks.every((t) => t.spend.actual_usd === null), "no actual spend");
  assert(m.tasks.every((t) => t.handoff.workspace_id === WS && t.handoff.mission_id === "m-1" && t.handoff.brain_fingerprint === "brain@2026-12-01"));
  assertStringIncludes(renderMission(m), "Nothing is bought or published from this chat");
});

Deno.test("LISA's plan saved as a draft → the mission waits for that approval (in Monitoring plans)", () => {
  const m = deriveMission(mission(), { ...EMPTY_FACTS, monitoringPlan: { id: "plan-1", status: "draft", estimated_usd: 0.1, title: "x" } });
  assertEquals(m.tasks[0].status, "awaiting_approval");
  assertEquals(m.tasks[0].handoff.approval, "required");
  assertEquals(m.status, "awaiting_approval");
});

Deno.test("ATLAS blocked (no Apify): LISA completes, ATLAS is blocked honestly, ORION still works on labelled evidence", () => {
  const m = deriveMission(mission(), scanned);
  const [lisa, resolve, verify, evaluate] = m.tasks;
  assertEquals(lisa.status, "completed");
  assertEquals(lisa.outputs, { signals: 2, useful: 1 });
  assertEquals(lisa.spend.actual_usd, 0.004);

  assertEquals(resolve.status, "blocked");
  assertEquals(resolve.handoff.account_ids, ["acct-harbor"], "an existing account is reused");
  assertEquals(resolve.outputs, { resolved: 1, provisional: 1 });
  assertStringIncludes(resolve.next, "name only");
  assertStringIncludes(resolve.blocker!, "Apify is not connected");

  assertEquals(verify.status, "blocked");
  assertStringIncludes(verify.next, "no qualification has been invented");
  assertEquals(verify.outputs, {}, "no verdict without evidence");
  assertEquals(verify.handoff.provider_requirements[0], { provider: "apify", status: "not_connected", why: verify.handoff.provider_requirements[0].why });

  assertEquals(evaluate.status, "ready", "ORION is not blocked by ATLAS");
  assertStringIncludes(evaluate.next, "unverified evidence");
  // The handoff carries LISA's references and their recorded authority, never upgraded.
  assertEquals(evaluate.handoff.signal_ids, [S1, S2]);
  assertEquals(evaluate.handoff.evidence_refs, [`signal_events:${S1}`, `signal_events:${S2}`]);
  assertEquals(evaluate.handoff.authority.map((a) => a.level), ["corroborated", "single_source"]);
  assertEquals(m.status, "blocked");
  assert(m.unknowns.some((u) => u.includes("unverified until ATLAS")));
  assertStringIncludes(m.result!, "can be resumed without repeating discovery");
});

Deno.test("resume after ORION's evaluation: ORION done (labelled unverified), ATLAS still blocked, LISA not repeated", () => {
  const m = deriveMission(mission(), { ...scanned, orion: { evaluated_at: "2026-12-07T11:00:00Z", recommendations: 3 } });
  assertEquals(m.tasks.map((t) => t.status), ["completed", "blocked", "blocked", "completed", "completed"]);
  assertStringIncludes(m.tasks[3].next, "unverified evidence");
  assertStringIncludes(m.tasks[4].next, "3 next steps");
  assertEquals(m.status, "blocked", "resumable: the blocked steps remain");
});

Deno.test("Apify connected later: verification awaits its own approval; then verified leads complete it", () => {
  const ready = deriveMission(mission(), { ...scanned, apify: "available" });
  assertEquals(ready.tasks[1].status, "awaiting_approval", "a name-only company needs ATLAS research, approved separately");
  const verified = deriveMission(mission(), { ...scanned, apify: "available", signals: scanned.signals.map((s) => ({ ...s, account_id: s.account_id ?? "acct-ridge" })),
    leads: [{ id: "l1", account_id: "acct-harbor", name: "Harbor", verdict: "qualified" }, { id: "l2", account_id: "acct-ridge", name: "Ridgeview", verdict: "pending" }],
    orion: { evaluated_at: "2026-12-07T12:00:00Z", recommendations: 2 } });
  assertEquals(verified.tasks.map((t) => t.status), ["completed", "completed", "completed", "completed", "completed"]);
  assertFalse(verified.tasks[3].next.includes("unverified"));
  assertEquals(verified.status, "completed");
});

Deno.test("a failed or rejected LISA plan cancels the steps that depend on it; nothing runs on invented input", () => {
  const failed = deriveMission(mission(), { ...scanned, scan: { status: "failed", credits: 0, model_usd: 0, provider_calls: 1 }, signals: [] });
  assertEquals(failed.tasks.map((t) => t.status), ["failed", "cancelled", "cancelled", "cancelled", "cancelled"]);
  assertEquals(failed.status, "failed");
  const rejected = deriveMission(mission(), { ...EMPTY_FACTS, monitoringPlan: { id: "p", status: "rejected", estimated_usd: null, title: null } });
  assertEquals(rejected.status, "cancelled");
});
