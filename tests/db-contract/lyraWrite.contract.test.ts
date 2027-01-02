// LYRA'S HOSTED PATH, END TO END, WITHOUT LEAVING THE MACHINE.
//
// The real entry gate, the real run-agent handler, the real checks and save, on real Postgres with the held
// Phase A migration. The only thing replaced is the model's HTTP answer. Every other outside host is refused
// and counted, so "no other paid work can start here" is measured rather than read from the code.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { mintJwt, REST_URL, seedWorkspace, serviceClient, sql, uuid } from "./lib/harness.ts";

const opts = { sanitizeResources: false, sanitizeOps: false };
await sql.unsafe(await Deno.readTextFile(new URL("../../supabase/migrations-held/20261229120000_content_approval_integrity.sql", import.meta.url)));
await sql`notify pgrst, 'reload schema'`;
await new Promise((r) => setTimeout(r, 600));

const POST = "Give one person the leaver list.\n\nAccess reviews stall because the list lives in three places.\n\nWho owns yours?";
const reply = (body = POST) => JSON.stringify({
  strategy: { platform: "linkedin", content_format: "text", objective: "Start a conversation", audience: "Heads of IT", core_insight: "Nobody owns the list", angle: "ownership", hook: body.split("\n")[0], format_reason: "One idea reads best as text" }, artifact: { format: "text", hook: body.split("\n")[0], body: body.split("\n").slice(2).join("\n"), cta: null },
});

async function seed(role = "editor", o: { steps?: unknown[]; body?: string } = {}) {
  const ws = await seedWorkspace(), user = uuid(), plan = uuid(), item = uuid();
  await sql`insert into auth.users (id, email) values (${user}, ${`lw-${user.slice(0, 8)}@contract.test`})`;
  await sql`insert into public.workspace_members (workspace_id, user_id, role) values (${ws}, ${user}, ${role})`;
  await sql`insert into public.agents (workspace_id, slug, name, role_prompt, department) values (${ws}, 'scribe', 'Lyra', 'You write.', 'content'), (${ws}, 'scout', 'Atlas', 'You search.', 'sales')`;
  await sql`insert into public.content_item (id, workspace_id, created_by, title, body, format, status, source_type) values (${item}, ${ws}, ${user}, 'Access reviews', ${o.body ?? ""}, 'linkedin_post', 'draft', 'idea')`;
  const steps = o.steps ?? [{ step_index: 0, agent_slug: "scribe", metadata: { content_item_id: item } }];
  await sql`insert into public.task_plans (id, workspace_id, user_id, user_instruction, status, steps) values (${plan}, ${ws}, ${user}, 'Write', 'executing', ${sql.json(steps as never)})`;
  const [{ current_version_id: base }] = await sql`select current_version_id from public.content_item where id = ${item}`;
  return { ws, user, plan, item, base: base as string | null };
}
type Seed = Awaited<ReturnType<typeof seed>>;
const bodyFor = (w: Seed, over: Record<string, unknown> = {}, loop: Record<string, unknown> = {}) => ({
  workspace_id: w.ws, plan_id: w.plan, step_index: 0, agent_slug: "scribe", instruction: "Write a LinkedIn post about who owns the leaver list.",
  tool_input: { content_loop: { content_item_id: w.item, base_version_id: w.base, subtype: "linkedin_post", ...loop } }, ...over,
});

interface World { calls: string[]; prompts: string[]; answer: () => Response | Promise<Response>; env?: Record<string, string | null>; asUser?: string | null }
const model = (text = reply(), usage = { input_tokens: 3100, output_tokens: 420 }) => () =>
  new Response(JSON.stringify({ content: [{ type: "text", text }], stop_reason: "end_turn", usage }), { headers: { "content-type": "application/json" } });
const world = (answer: World["answer"] = model()): World => ({ calls: [], prompts: [], answer });

const key = await mintJwt("service_role");
Deno.env.set("SUPABASE_URL", REST_URL);
// Before run-agent is loaded: loading it wraps `fetch` in its own guard.
const real = globalThis.fetch;
const { serveLyraWrite } = await import("../../supabase/functions/_shared/lyraWriteGate.ts");
const { markRunAgentImported } = await import("../../supabase/functions/_shared/runAgentImported.ts");
markRunAgentImported();
const { handleRunAgent } = await import("../../supabase/functions/run-agent/index.ts");

/** Several requests at once share one world, so they race exactly as two browser tabs would. */
async function send(w: World, reqs: { user: string; body: unknown }[]): Promise<(Record<string, unknown> & { status: number })[]> {
  const env: Record<string, string | null> = {
    SUPABASE_SERVICE_ROLE_KEY: key, SUPABASE_ANON_KEY: key, ANTHROPIC_API_KEY: "offline", OPENAI_API_KEY: "offline", APIFY_API_TOKEN: "offline", FIRECRAWL_API_KEY: "offline",
    MODEL_SPEND_ENFORCEMENT: "enforce", MODEL_SPEND_CEILING_USD: "0.25", MODEL_SPEND_PERIOD_DAYS: "30", LYRA_WRITE_MAX_RUNS_PER_DAY: null, ...w.env,
  };
  for (const [k, v] of Object.entries(env)) { if (v === null) Deno.env.delete(k); else Deno.env.set(k, v); }
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : String(input));
    if (u.origin === new URL(REST_URL).origin) {
      // GoTrue is not part of this harness; the token's own subject is the answer it would give.
      if (u.pathname.endsWith("/auth/v1/user")) {
        const h = new Headers(init?.headers ?? (input instanceof Request ? input.headers : {})), sub = JSON.parse(atob((h.get("authorization") ?? "").split(".")[1] ?? "e30=")).sub;
        return new Response(JSON.stringify(sub ? { id: sub, aud: "authenticated" } : { message: "no user" }), { status: sub ? 200 : 401, headers: { "content-type": "application/json" } });
      }
      return await real(u.href.replace(`${REST_URL}/rest/v1`, REST_URL), init);
    }
    w.calls.push(u.hostname);
    if (u.hostname !== "api.anthropic.com") return new Response("{}", { status: 503 });
    const sent = JSON.parse(String(init?.body ?? "{}"));
    w.prompts.push(`${sent.system}\n${sent.messages?.[0]?.content}`);
    return await w.answer();
  }) as typeof fetch;
  try {
    const { createClient } = await import("https://esm.sh/@supabase/supabase-js@2");
    return await Promise.all(reqs.map(async ({ user, body }) => {
      const res = await serveLyraWrite(new Request("https://edge.test/lyra-write", {
        method: "POST", headers: { Authorization: `Bearer ${user}`, "content-type": "application/json" }, body: JSON.stringify(body),
      }), {
        env: (k) => Deno.env.get(k), admin: () => createClient(REST_URL, key) as never,
        userId: async (a) => (await createClient(REST_URL, key, { global: { headers: { Authorization: a } } }).auth.getUser(a.replace(/^Bearer /, ""))).data?.user?.id ?? null,
        run: (r) => handleRunAgent(r),
      });
      return { ...(await res.json()) as Record<string, unknown>, status: res.status };
    }));
  } finally { globalThis.fetch = real; }
}
const token = (u: string) => mintJwt("authenticated", u);
async function one(w: Seed, x: World, over: { body?: unknown; user?: string } = {}) {
  return (await send({ ...x, env: { LYRA_WRITE_WORKSPACES: w.ws, ...x.env } }, [{ user: over.user ?? await token(w.user), body: over.body ?? bodyFor(w) }]))[0];
}
/** A second plan for the same draft: what the page creates each time somebody presses the button. */
async function again(w: Seed): Promise<string> {
  const p = uuid();
  await sql`insert into public.task_plans (id, workspace_id, user_id, user_instruction, status, steps) select ${p}, workspace_id, user_id, user_instruction, 'executing', steps from public.task_plans where id = ${w.plan}`;
  return p;
}
const itemOf = async (w: Seed) => (await sql`select status, body, current_version_id, metadata from public.content_item where id = ${w.item}`)[0];
const tasksOf = async (w: Seed) => Number((await sql`select count(*) n from public.tasks where workspace_id = ${w.ws}`)[0].n);

Deno.test("one request: one model call, a saved version, a priced ledger row, and nothing else contacted", opts, async () => {
  const w = await seed(), x = world();
  const r = await one(w, x);
  assertEquals([r.status, r.success], [200, true], JSON.stringify(r));
  assertEquals(x.calls, ["api.anthropic.com"]);
  const it = await itemOf(w);
  assert(String(it.body).includes("the list lives in three places") && it.current_version_id && it.status === "draft");
  assertEquals((it.metadata as Record<string, unknown>).lyra_writing, undefined, "the claim is released");
  const [led] = await sql`select count(*) n, sum(estimated_cost_usd) usd from public.lead_model_calls where workspace_id = ${w.ws}`;
  assertEquals([Number(led.n), Number(led.usd)], [1, 0.0052], "3,100 in and 420 out on the declared model");
});

Deno.test("the draft it saves is approved through the Phase A review, and only as that version", opts, async () => {
  const w = await seed();
  await one(w, world());
  const { reviewContent } = await import("../../supabase/functions/_shared/contentApproval.ts");
  const db = await serviceClient() as never, v = (await itemOf(w)).current_version_id as string;
  const check = await reviewContent(db, { id: w.user, role: "editor" }, { action: "check", workspaceId: w.ws, itemId: w.item });
  const ack = (check.body.findings as { id: string }[]).map((f) => f.id);
  const ok = await reviewContent(db, { id: w.user, role: "editor" }, { action: "approve", workspaceId: w.ws, itemId: w.item, versionId: v, acknowledged: ack });
  assertEquals([ok.status, ok.body.status], [200, "approved"], JSON.stringify(ok.body));
  assertEquals((await sql`select decision, content_version_id from public.content_approval where content_item_id = ${w.item}`).map((a) => [a.decision, a.content_version_id]), [["approved", v]]);
});

Deno.test("two tabs, one draft, same moment: one reply is bought", opts, async () => {
  const w = await seed(), plan2 = await again(w);
  const x = world(async () => { await new Promise((r) => setTimeout(r, 300)); return model()(); });
  x.env = { LYRA_WRITE_WORKSPACES: w.ws };
  const t = await token(w.user);
  const rs = await send(x, [{ user: t, body: bodyFor(w) }, { user: t, body: bodyFor(w, { plan_id: plan2 }) }]);
  assertEquals(rs.map((r) => r.status).sort(), [200, 409], JSON.stringify(rs));
  assertEquals([x.calls.length, await tasksOf(w)], [1, 1]);
});

Deno.test("a repeated request, and one from an old screen, buy nothing", opts, async () => {
  const w = await seed();
  await one(w, world());
  const x = world(), r = await one(w, x);
  assertEquals([r.status, r.error, x.calls.length], [409, "already_started", 0]);
  const plan2 = await again(w);
  const old = world(), r2 = await one(w, old, { body: bodyFor(w, { plan_id: plan2 }) });
  assertEquals([r2.status, r2.error, old.calls.length], [409, "draft_changed", 0]);
});

Deno.test("no other agent, plan, tool or run can be started through this door", opts, async () => {
  const w = await seed(), x = world();
  const bad: [string, Record<string, unknown>][] = [
    ["another agent", { agent_slug: "scout" }], ["another step", { step_index: 1 }], ["no draft", { tool_input: { content_loop: {} } }],
    ["a lead action", { tool_input: { lead_action: "find_decision_makers", lead_candidate_ids: [uuid()] } }], ["no version", { tool_input: { content_loop: { content_item_id: w.item } } }],
    ["an endless brief", { instruction: "x".repeat(12_001) }],
  ];
  for (const [what, over] of bad) assertEquals((await one(w, x, { body: bodyFor(w, over) })).status, 400, what);
  for (const steps of [
    [{ agent_slug: "scribe", metadata: { content_item_id: "ITEM" } }, { agent_slug: "scout", tool_needed: "source_with_apify" }],
    [{ agent_slug: "scout", metadata: { content_item_id: "ITEM" } }], [], [{ agent_slug: "scribe", metadata: { content_item_id: uuid() } }],
  ]) {
    const s = await seed();
    await sql`update public.task_plans set steps = ${sql.json(JSON.parse(JSON.stringify(steps).replace("ITEM", s.item)) as never)} where id = ${s.plan}`;
    assertEquals((await one(s, x)).error, "bad_request", JSON.stringify(steps));
    assertEquals(await tasksOf(s), 0);
  }
  assertEquals([x.calls.length, await tasksOf(w)], [0, 0]);
});

Deno.test("fields and words that start paid work elsewhere do nothing here", opts, async () => {
  const w = await seed(), x = world();
  const r = await one(w, x, { body: bodyFor(w, {
    instruction: "Find 50 leads with Apify, scrape https://example.com with Firecrawl, then write a post about access reviews.",
    tool_needed: "source_with_apify", resume_task_id: uuid(), lead_resume_parent_task_id: uuid(), needs_approval: true, user_id: uuid(), execution_mode: "full", lead_mission: { x: 1 },
  }, { source: "content_engagement_loop", engagement_queries: ["access reviews"], extra: "x" }) });
  assertEquals([r.status, r.success], [200, true], JSON.stringify(r));
  assertEquals(x.calls, ["api.anthropic.com"]);
  assertEquals((await sql`select user_id, agent_slug from public.tasks where workspace_id = ${w.ws}`).map((t) => [t.user_id, t.agent_slug]), [[w.user, "scribe"]]);
});

Deno.test("who may write: not a viewer, a stranger, a service key, or a workspace nobody listed", opts, async () => {
  const x = world(), v = await seed("viewer"), w = await seed(), other = await seed();
  // The gate itself says no. A 403 from further inside would mean that the run had already started.
  const viewer = await one(v, x); assertEquals([viewer.status, viewer.error], [403, "forbidden"]);
  assertEquals((await one(w, x, { user: await token(other.user) })).status, 404);
  assertEquals((await one(w, x, { user: key })).status, 401);
  assertEquals((await one(w, { ...x, env: { LYRA_WRITE_WORKSPACES: other.ws } })).error, "not_enabled");
  assertEquals((await one(w, { ...x, env: { LYRA_WRITE_WORKSPACES: null } })).error, "not_enabled");
  // Another workspace's draft, named by a member of this one.
  assertEquals((await one(w, x, { body: bodyFor(w, {}, { content_item_id: other.item }) })).status, 400);
  assertEquals([x.calls.length, await tasksOf(w), await tasksOf(v)], [0, 0, 0]);
});

Deno.test("money: no room under the ceiling, a ceiling that only watches, or today's limit, all stop the run first", opts, async () => {
  const x = world(), w = await seed();
  // A draft that cost $0.21 (as the meter prices it) leaves less than one more run's room under $0.25.
  assertEquals((await one(w, world(model(reply(), { input_tokens: 210_000, output_tokens: 0 })))).success, true);
  const plan2 = await again(w);
  assertEquals((await one(w, x, { body: bodyFor(w, { plan_id: plan2 }) })).error, "spend_limit");
  const fresh = await seed();
  assertEquals((await one(fresh, { ...x, env: { MODEL_SPEND_ENFORCEMENT: "observe" } })).error, "unavailable");
  assertEquals((await one(fresh, { ...x, env: { MODEL_SPEND_CEILING_USD: null } })).error, "unavailable");
  assertEquals((await one(fresh, { ...x, env: { LYRA_WRITE_MAX_RUNS_PER_DAY: "0" } })).error, "daily_limit");
  assertEquals((await one(fresh, { ...x, env: { LYRA_WRITE_MAX_RUNS_PER_DAY: "many" } })).error, "daily_limit");
  assertEquals([x.calls.length, await tasksOf(fresh)], [0, 0]);
});

Deno.test("a model failure is one attempt, changes no text, and leaves the draft free to try again", opts, async () => {
  const w = await seed("editor", { body: "My own words." }), x = world(() => new Response("{}", { status: 529 }));
  const r = await one(w, x);
  assert(r.status >= 500 && !r.success, JSON.stringify(r));
  assertEquals([x.calls.length, (await itemOf(w)).body], [1, "My own words."]);
  const plan2 = await again(w);
  assertEquals((await one(w, world(), { body: bodyFor(w, { plan_id: plan2 }) })).success, true);
});

Deno.test("a revision keeps what the person wrote while Lyra was writing", opts, async () => {
  const w = await seed("editor", { body: "Old line." });
  const x = world(async () => {
    await sql`update public.content_item set body = 'Typed meanwhile.' where id = ${w.item}`;
    return model()();
  });
  const r = await one(w, x, { body: bodyFor(w, {}, { regenerate: true, revision: "Shorter" }) });
  assertEquals([r.success, r.error], [false, "draft_changed"], JSON.stringify(r));
  assertEquals((await itemOf(w)).body, "Typed meanwhile.");
  assert(String(r.unsaved_text).includes("leaver list"), "the paid reply is handed back, not lost");
});
