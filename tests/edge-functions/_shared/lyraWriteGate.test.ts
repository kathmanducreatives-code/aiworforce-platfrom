// The door itself: what is let through, and what a missing or mistyped setting does. The path behind it runs on a
// real database in tests/db-contract/lyraWrite.contract.test.ts.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { DEFAULT_RUNS_PER_DAY, MAX_INSTRUCTION_CHARS, parseLyraWrite, runsPerDay, RUN_HEADROOM_USD, serveLyraWrite, workspacesAllowed } from "../../../supabase/functions/_shared/lyraWriteGate.ts";
import { priceModelCall } from "../../../supabase/functions/_shared/modelCostModel.ts";
import { promptFor } from "../../../scripts/content-bench/score.ts";
import { CASES } from "../../../scripts/content-bench/cases.ts";

const U = "11111111-1111-4111-8111-111111111111", V = "22222222-2222-4222-8222-222222222222";
const ok = (x: Record<string, unknown> = {}, loop: Record<string, unknown> = {}) => ({
  workspace_id: U, plan_id: V, step_index: 0, agent_slug: "scribe", instruction: "Write",
  tool_input: { content_loop: { content_item_id: U, base_version_id: null, ...loop } }, ...x,
});
const read = (p: string) => Deno.readTextFile(new URL(`../../../${p}`, import.meta.url));

Deno.test("only known fields pass, whatever else is sent", () => {
  const r = parseLyraWrite(ok({ tool_needed: "source_with_apify", resume_task_id: U, user_id: V }, { engagement_queries: ["x"], source: "content_engagement_loop", subtype: "comment_draft", related_signal_ids: [U] }))!;
  // An unknown top-level field is dropped, not passed on.
  assertEquals(Object.keys(r).sort(), ["content_item_id", "content_loop", "instruction", "plan_id", "workspace_id"]);
  assertEquals([r.content_loop.source, r.content_loop.subtype, r.content_loop.related_signal_ids], ["content_surface", "linkedin_post", []]);
  assert(!("engagement_queries" in r.content_loop));
});

Deno.test("the version on screen, one step, LYRA and a bounded brief are required", () => {
  const bad = [
    null, [], "x", ok({ agent_slug: "scout" }), ok({ step_index: 1 }), ok({ step_index: "0" }), ok({ plan_id: "x" }), ok({ instruction: " " }),
    ok({ instruction: "x".repeat(MAX_INSTRUCTION_CHARS + 1) }), ok({}, { base_version_id: undefined }), ok({}, { base_version_id: "x" }), ok({ tool_input: null }),
  ];
  for (const b of bad) assertEquals(parseLyraWrite(b), null, JSON.stringify(b)?.slice(0, 80));
});

Deno.test("no list means nobody; a mistyped limit means none, not unlimited", () => {
  assertEquals([workspacesAllowed(undefined).size, workspacesAllowed("*").size, workspacesAllowed(` ${U} ,x,${V.toUpperCase()}`).size], [0, 0, 2]);
  assertEquals([undefined, "", "5", "0", "-1", "ten", "2.5", "Infinity"].map(runsPerDay), [DEFAULT_RUNS_PER_DAY, DEFAULT_RUNS_PER_DAY, 5, 0, 0, 0, 0, 0]);
});

Deno.test("the room a run needs covers the largest prompt the benchmark builds, read as one token per character", () => {
  const most = Math.max(...CASES.map((c) => { const p = promptFor(c); return p.system.length + p.user.length; }));
  const usd = priceModelCall({ model: "claude-haiku-4-5-20251001", usage: { input_tokens: most, cached_input_tokens: 0, output_tokens: 2048 } }).estimated_usd!;
  assert(usd < RUN_HEADROOM_USD, `${most} characters: $${usd}`);
});

Deno.test("if a check cannot be made, nothing runs", async () => {
  let ran = 0;
  const d = {
    env: (k: string) => (k === "LYRA_WRITE_WORKSPACES" ? U : undefined),
    admin: () => ({ from: () => { throw new Error("database down"); } }),
    userId: (): Promise<string | null> => Promise.resolve(V),
    run: () => { ran++; return Promise.resolve(new Response("{}")); },
  };
  const send = (o: Partial<typeof d> = {}) => serveLyraWrite(new Request("https://x/lyra-write", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify(ok()) }), { ...d, ...o });
  assertEquals((await send()).status, 503);
  assertEquals((await send({ userId: () => Promise.reject(new Error("auth down")) })).status, 503);
  assertEquals((await send({ userId: () => Promise.resolve(null) })).status, 401);
  assertEquals((await serveLyraWrite(new Request("https://x", { method: "GET" }), d)).status, 400);
  assertEquals((await serveLyraWrite(new Request("https://x", { method: "OPTIONS" }), d)).status, 200);
  assertEquals(ran, 0);
});

Deno.test("the entry marks run-agent as imported before it loads it, or its server would start beside this one", async () => {
  const entry = (await read("supabase/functions/lyra-write/index.ts")).split("\n").filter((l) => l.startsWith("import"));
  assert(entry[0].includes("./importOnly.ts"), entry[0]);
  assert(entry.findIndex((l) => l.includes("run-agent/index.ts")) > 0);
  assert((await read("supabase/functions/lyra-write/importOnly.ts")).includes("markRunAgentImported()"));
});

Deno.test("the page keeps using run-agent unless the setting names lyra-write exactly", async () => {
  const s = await read("src/lib/content/generateContentDraft.ts");
  assert(s.includes("setting === 'lyra-write' ? 'lyra-write' : 'run-agent'"));
  assert(s.includes("functions.invoke(writerFunction(import.meta.env?.VITE_LYRA_WRITER)"));
});
