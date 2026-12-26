// APPROVE → RESUME, END TO END THROUGH THE REAL HANDLER.
//
// The defect: run-agent saved its approvals under `plan_id` with no payload,
// and approve-and-continue read `task_plan_id` and `payload.next_step`. Every
// real approval was therefore recorded as approved while its plan stayed on
// `awaiting_approval` for ever. The older tests hand-wrote the shape the reader
// wanted, so they never met a row the writer produces.
//
// Here the approval row is built by the SAME function run-agent calls, only
// `fetch` is faked, and the fake run-agent refuses what the real one refuses
// (missing fields, no principal, no spend room).

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { stepApprovalRow, toolApprovalPayload } from "../../supabase/functions/_shared/approvalResume.ts";

Deno.env.set("APPROVE_AND_CONTINUE_IMPORT_ONLY", "1");
const { handleApproveAndContinue } = await import("../../supabase/functions/approve-and-continue/index.ts");

const URL_ = "https://proj.supabase.co", SERVICE = "service-role-secret";
const WS = "aaaaaaaa-0000-4000-8000-00000000000a";
const OWNER = "11111111-0000-4000-8000-000000000001", MATE = "22222222-0000-4000-8000-000000000002";
const PLAN = "c0000000-0000-4000-8000-0000000000a1", TASK = "d0000000-0000-4000-8000-0000000000a1";
const APPROVAL = "a0000000-0000-4000-8000-0000000000a1", APPROVAL_2 = "a0000000-0000-4000-8000-0000000000a2";
const STEPS = [
  { step_index: 0, agent_slug: "scout", agent_name: "Scout", instruction: "find" },
  { step_index: 1, agent_slug: "aria", agent_name: "Aria", instruction: "rank" },
  { step_index: 2, agent_slug: "penn", agent_name: "Penn", instruction: "draft", needs_approval: true },
];

type Row = Record<string, unknown>;

function world(o: { spent?: number; ceiling?: string | null; runAgent?: () => Response | Promise<Response>; failRead?: string; stepIndex?: number; user?: string; now?: () => number } = {}) {
  const at = o.stepIndex ?? 0;
  const next = STEPS[at + 1] ?? null;
  const t: Record<string, Row[]> = {
    approvals: [{
      id: APPROVAL,
      ...stepApprovalRow({
        workspaceId: WS, planId: PLAN, taskId: TASK, agentId: "agent-1", agentName: "Scout", description: "find",
        stepIndex: at, nextStep: next, input: "THE OUTPUT", toolInput: { query: "q" }, executionMode: "source_and_qualify_only",
        userId: o.user ?? OWNER,
      }),
    }],
    workspace_members: [{ workspace_id: WS, user_id: OWNER, role: "owner" }, { workspace_id: WS, user_id: MATE, role: "member" }],
    task_plans: [{ id: PLAN, workspace_id: WS, status: "awaiting_approval", steps: STEPS }],
    tasks: [{ id: TASK, plan_id: PLAN, workspace_id: WS, status: "awaiting_approval", payload: { step_index: at } }],
    lead_model_calls: [{ workspace_id: WS, started_at: "2999-01-01T00:00:00Z", estimated_cost_usd: o.spent ?? 0.01, cost_source: "estimated" }],
    activity_feed: [],
  };
  const calls: Row[] = [];
  const pending: Promise<unknown>[] = [];
  const respond = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  const fake: typeof fetch = async (input, init) => {
    const req = input instanceof Request ? input : new Request(String(input), init);
    const u = new URL(req.url), method = req.method.toUpperCase();
    const text = init?.body ? String(init.body) : method === "GET" ? "" : await req.text();
    if (u.pathname === "/auth/v1/user") {
      const id = ({ owner: OWNER, mate: MATE } as Record<string, string>)[(req.headers.get("authorization") ?? "").slice(7)];
      return id ? respond({ id, aud: "authenticated" }) : respond({ message: "bad" }, 401);
    }
    if (u.pathname === "/functions/v1/run-agent") {
      const b = JSON.parse(text) as Row;
      calls.push(b);
      if (o.runAgent) return await o.runAgent();
      // What the real run-agent refuses before any effect.
      if (!b.plan_id || b.step_index === undefined || !(b.agent_slug || b.agent_id) || !b.workspace_id || !b.instruction) return respond({ error: "missing_required_fields" }, 400);
      if (!b.user_id) return respond({ error: "principal_missing" }, 401);
      t.tasks.push({ id: `task-${calls.length}`, plan_id: b.plan_id, workspace_id: WS, status: "running", payload: { step_index: b.step_index } });
      return respond({ success: true });
    }
    const m = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
    if (!m || !t[m[1]]) throw new Error(`unroutable ${u.pathname}`);
    if (method === "GET" && o.failRead === m[1]) return respond({ message: "timeout" }, 500);
    const rows = t[m[1]].filter((r) => [...u.searchParams].every(([k, v]) =>
      ["select", "limit", "order"].includes(k) || (v.startsWith("eq.") ? String(r[k]) === v.slice(3) : v.startsWith("gte.") ? String(r[k]) >= v.slice(4) : false)));
    const one = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
    if (method === "PATCH") for (const r of rows) Object.assign(r, JSON.parse(text));
    if (method === "POST") { t[m[1]].push(...[JSON.parse(text)].flat()); return respond([], 201); }
    return respond(one ? rows[0] ?? null : rows);
  };
  const ceiling = o.ceiling === undefined ? "0.25" : o.ceiling;
  const env = (k: string) => ({
    SUPABASE_URL: URL_, SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: SERVICE,
    MODEL_SPEND_ENFORCEMENT: "enforce", MODEL_SPEND_PERIOD_DAYS: "30", ...(ceiling ? { MODEL_SPEND_CEILING_USD: ceiling } : {}),
  } as Record<string, string>)[k];
  const decide = async (action = "approve", who = "owner", id = APPROVAL) => {
    const r = await handleApproveAndContinue(new Request(`${URL_}/x`, {
      method: "POST", headers: { Authorization: `Bearer ${who}` }, body: JSON.stringify({ approval_id: id, action }),
    }), { env, fetch: fake, now: o.now, runtime: { waitUntil: (p: Promise<unknown>) => { pending.push(p); } } });
    return { status: r.status, body: await r.json() as Row };
  };
  const settle = async () => { while (pending.length) await pending.shift(); };
  const plan = () => t.task_plans[0], approval = (id = APPROVAL) => t.approvals.find((a) => a.id === id)!;
  return { t, calls, decide, settle, plan, approval };
}

// ── RESUMPTION ───────────────────────────────────────────────────────────────

Deno.test("approving a paused step resumes the NEXT step with everything the chain would have sent", async () => {
  const w = world();
  const r = await w.decide();
  await w.settle();
  assertEquals([r.status, r.body.status, r.body.next_agent], [200, "continuing", "Aria"]);
  assertEquals(w.calls, [{
    plan_id: PLAN, step_index: 1, agent_slug: "aria", workspace_id: WS, user_id: OWNER, instruction: "rank",
    input: "THE OUTPUT", needs_approval: false, tool_input: { query: "q" }, execution_mode: "source_and_qualify_only",
  }]);
  assertEquals([w.plan().status, w.approval().status, w.t.tasks[0].status], ["executing", "approved", "complete"]);
});

Deno.test("a step that itself needs approval keeps that gate when it is resumed into", async () => {
  const w = world({ stepIndex: 1 });
  await w.decide(); await w.settle();
  assertEquals([w.calls[0].agent_slug, w.calls[0].needs_approval], ["penn", true]);
});

Deno.test("a teammate may approve; the work stays attributed to the person who started it", async () => {
  const w = world();
  await w.decide("approve", "mate"); await w.settle();
  assertEquals(w.calls[0].user_id, OWNER);
  assertEquals((w.t.activity_feed[0].metadata as Row).decided_by, MATE);
});

Deno.test("approving the last step completes the plan and starts nothing", async () => {
  const w = world({ stepIndex: 2, spent: 9 }); // no model call follows, so no spend check applies
  const r = await w.decide(); await w.settle();
  assertEquals([r.status, r.body.status, w.plan().status, w.calls.length], [200, "done", "complete", 0]);
  assert(w.plan().completed_at);
});

// ── REPEATS AND DUPLICATES ───────────────────────────────────────────────────

Deno.test("repeated and concurrent approvals start the next step exactly once", async () => {
  const w = world();
  const all = await Promise.all([w.decide(), w.decide(), w.decide("approve", "mate")]);
  all.push(await w.decide());
  await w.settle();
  assertEquals(all.map((r) => r.status), [200, 200, 200, 200]);
  assertEquals(w.calls.length, 1);
});

Deno.test("two approval rows for the same paused step cannot start it twice", async () => {
  const w = world();
  w.t.approvals.push({ ...structuredClone(w.approval()), id: APPROVAL_2 });
  const [a, b] = await Promise.all([w.decide(), w.decide("approve", "owner", APPROVAL_2)]);
  await w.settle();
  assertEquals(w.calls.length, 1);
  assert([a.status, b.status].includes(200));
  // Later, with the plan paused again further on, the stale row still starts nothing.
  w.t.approvals[1].status = "pending"; w.plan().status = "awaiting_approval";
  const late = await w.decide("approve", "owner", APPROVAL_2); await w.settle();
  assertEquals([late.status, late.body.error, w.calls.length], [409, "approval_superseded", 1]);
  assertEquals((await w.decide("reject", "owner", APPROVAL_2)).status, 200);
  assertEquals(w.plan().status, "awaiting_approval"); // rejecting a stale row does not fail live work
});

Deno.test("an approval recorded just before a crash is finished by approving again", async () => {
  const w = world();
  w.approval().status = "approved"; // settled, but the plan was never claimed
  assertEquals((await w.decide()).body.status, "continuing");
  await w.settle(); await w.decide(); await w.settle();
  assertEquals(w.calls.length, 1);
});

Deno.test("a server stop after the plan was claimed: approving again starts the lost step, once, and only when nothing can still be starting it", async () => {
  const T = Date.parse("2026-12-26T12:00:00Z"), at = (min: number) => new Date(T - min * 60_000).toISOString();
  const stuck = (min: number | null) => {
    const w = world({ now: () => T });
    w.approval().status = "approved"; w.t.tasks[0].status = "complete";
    Object.assign(w.plan(), { status: "executing", updated_at: min === null ? null : at(min) });
    return w;
  };
  // Two people press at once: one hand-off.
  const w = stuck(20);
  const both = await Promise.all([w.decide(), w.decide("approve", "mate")]); await w.settle();
  assertEquals([both.map((r) => r.status), w.calls.length, w.calls[0].agent_slug, w.calls[0].user_id], [[200, 200], 1, "aria", OWNER]);
  await w.decide(); await w.settle();
  assertEquals(w.calls.length, 1); // the next step now exists
  // Too recent, no readable time, or the next step already saved: answered as settled, nothing sent.
  for (const v of [stuck(14), stuck(null)]) {
    assertEquals((await v.decide()).body.already_settled, true); await v.settle();
    assertEquals([v.calls.length, v.plan().status], [0, "executing"]);
  }
  const started = stuck(60); started.t.tasks.push({ id: "t2", plan_id: PLAN, workspace_id: WS, status: "running", payload: { step_index: 1 } });
  assertEquals((await started.decide()).body.already_settled, true); await started.settle();
  assertEquals(started.calls.length, 0);
  // Rejecting an approval that was already approved still changes nothing.
  const no = stuck(20);
  assertEquals([(await no.decide("reject")).status, no.plan().status], [409, "executing"]);
});

// ── CANCELLATION AND REJECTION ───────────────────────────────────────────────

for (const status of ["cancelled", "failed", "complete", "partial", "executing"]) {
  Deno.test(`a plan that is ${status} is not restarted by an approval, or changed by a rejection`, async () => {
    const w = world(); w.plan().status = status;
    const r = await w.decide(); await w.settle();
    assertEquals([r.status, r.body.error, w.calls.length], [409, "plan_not_waiting", 0]);
    assertEquals(w.approval().status, "pending");
    assertEquals((await w.decide("reject")).status, 200);
    assertEquals([w.plan().status, w.approval().status], [status, "rejected"]);
  });
}

Deno.test("rejecting stops the plan and its waiting step; approving afterwards is refused", async () => {
  const w = world();
  assertEquals((await w.decide("reject")).body.status, "rejected");
  assertEquals([w.plan().status, w.t.tasks[0].status], ["failed", "failed"]);
  assertEquals((await w.decide()).status, 409);
  await w.settle();
  assertEquals(w.calls.length, 0);
});

// ── BUDGET ───────────────────────────────────────────────────────────────────

Deno.test("over the model ceiling: nothing starts, the approval stays pending, and it works once there is room", async () => {
  const w = world({ spent: 0.26309 });
  const r = await w.decide(); await w.settle();
  assertEquals([r.status, r.body.error, w.calls.length], [429, "model_spend_ceiling_reached", 0]);
  assertEquals([w.approval().status, w.plan().status], ["pending", "awaiting_approval"]);
  assertEquals((await w.decide("reject")).status, 200); // rejecting costs nothing and is always possible
  const later = world(); await later.decide(); await later.settle();
  assertEquals(later.calls.length, 1);
});

Deno.test("an unreadable meter or an unconfigured ceiling refuses rather than runs", async () => {
  for (const w of [world({ failRead: "lead_model_calls" }), world({ ceiling: null })]) {
    assertEquals((await w.decide()).status, 429); await w.settle();
    assertEquals([w.calls.length, w.approval().status], [0, "pending"]);
  }
});

Deno.test("run-agent refusing on budget after the hand-off reopens the approval instead of losing it", async () => {
  let full = true;
  const w = world({ runAgent: () => new Response(JSON.stringify({ error: full ? "model_spend_ceiling_reached" : "ok" }), { status: full ? 429 : 200 }) });
  await w.decide(); await w.settle();
  assertEquals([w.approval().status, w.approval().resolved_at, w.plan().status, w.t.tasks[0].status], ["pending", null, "awaiting_approval", "awaiting_approval"]);
  full = false;
  assertEquals((await w.decide()).body.status, "continuing"); await w.settle();
  assertEquals([w.calls.length, w.plan().status], [2, "executing"]);
});

// ── FAILURES ─────────────────────────────────────────────────────────────────

for (const [name, runAgent] of [
  ["a server error", () => new Response("boom", { status: 500 })],
  ["a refusal", () => new Response("{}", { status: 403 })],
  ["a dropped connection", () => { throw new Error("reset"); }],
] as Array<[string, () => Response]>) {
  Deno.test(`${name} from run-agent fails the plan visibly and is never retried on its own`, async () => {
    const w = world({ runAgent });
    await w.decide(); await w.settle();
    assertEquals([w.plan().status, w.approval().status], ["failed", "approved"]);
    assert(w.t.activity_feed.some((a) => a.event_type === "plan_failed"));
    await w.decide(); await w.settle();
    assertEquals(w.calls.length, 1); // the first call may have started work: never sent twice
  });
}

Deno.test("a hand-off failure reported late does not overwrite a plan that moved on", async () => {
  const w: ReturnType<typeof world> = world({ runAgent: () => { w.plan().status = "complete"; return new Response("late", { status: 504 }); } });
  await w.decide(); await w.settle();
  assertEquals(w.plan().status, "complete");
});

Deno.test("a database read failure refuses without settling", async () => {
  for (const failRead of ["task_plans", "tasks"]) {
    const w = world({ failRead });
    assertEquals((await w.decide()).status, 503); await w.settle();
    assertEquals([w.approval().status, w.calls.length], ["pending", 0]);
  }
});

// ── ROWS WITHOUT A RESUME CONTRACT ───────────────────────────────────────────

Deno.test("a row saved before the fix is refused, not guessed at, when a next step exists", async () => {
  const w = world(); Object.assign(w.approval(), { payload: {}, task_plan_id: null });
  const r = await w.decide(); await w.settle();
  assertEquals([r.status, r.body.error, w.approval().status, w.calls.length], [409, "approval_not_resumable", "pending", 0]);
  await w.decide("reject");
  assertEquals(w.plan().status, "failed"); // found through plan_id, which the old handler never read
});

Deno.test("a tool approval says it cannot run; it never reports a send that did not happen", async () => {
  const w = world(); w.approval().payload = toolApprovalPayload({ tool: "send_email", provider: "resend", toolCallId: "tc" });
  const r = await w.decide(); await w.settle();
  assertEquals([r.status, r.body.error, w.approval().status, w.calls.length], [409, "approval_not_executable", "pending", 0]);
});

// ── THE WRITERS USE THE CONTRACT ─────────────────────────────────────────────

Deno.test("both writers save through the shared contract, after the hand-off guards", async () => {
  const run = await Deno.readTextFile(new URL("../../supabase/functions/run-agent/index.ts", import.meta.url));
  const row = run.indexOf("stepApprovalRow({");
  assert(row > run.indexOf("guardScoutToAria(parseScoutCandidates(apiText"), "saved before the provenance guard");
  assert(row > run.indexOf("buildCompetitorSearchQueries(allHyps"), "saved before the inferred queries are threaded");
  assert(row < run.indexOf('from("handoffs").insert('), "saved after the hand-off");
  assertEquals(run.match(/from\("approvals"\)\.insert\(/g)?.length, 1);
  const tools = await Deno.readTextFile(new URL("../../supabase/functions/_shared/toolRegistry.ts", import.meta.url));
  assert(tools.includes("payload: toolApprovalPayload("));
});
