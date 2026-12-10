// ATLAS PROVIDER READINESS (2026-12-10): new-company discovery uses the AUTHORISED WORKSPACE'S OWN
// Apify connection — the same Vault-backed credential path verification uses — and never a
// deployment-wide token. A key read for one workspace can only ever build clients for that workspace.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { handleLeadPipeline, handleStrategyRequest, parsePipelineRequest } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import type { StrategyPlan } from "../../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { deps, req, WS } from "./mrleFixtures.ts";

const OTHER_WS = "33333333-3333-4333-8333-333333333333";

/** Records every secret read and every Apify client built, so the tests can name whose key was used. */
function spy(o: { connected?: boolean; key?: string | null; role?: string } = {}) {
  const x = deps();
  const reads: string[] = [];
  const built: { key: string; ws: string }[] = [];
  const store = x.d.store as unknown as Record<string, unknown>;
  x.d.store = {
    ...store,
    memberRole: (u: string, w: string) => Promise.resolve(w === WS && u === "u-owner" ? (o.role ?? "owner") : null),
    list: (w: string) => Promise.resolve(w === WS && o.connected !== false ? [{ provider: "apify", status: "connected", usage: null }] : []),
    secret: (w: string, p: string) => { reads.push(`${w}:${p}`); return Promise.resolve(w === WS && p === "apify" ? (o.key === undefined ? "ws-apify-key" : o.key) : null); },
  } as never;
  const inner = x.d.apifyFor;
  x.d.apifyFor = (key, ws) => { built.push({ key, ws }); return inner(key, ws); };
  return { ...x, reads, built };
}
async function planned(x: ReturnType<typeof spy>) {
  const p = await handleStrategyRequest(req({ action: "strategy_plan" }), x.d);
  return { res: p, plan: p.body.plan as StrategyPlan };
}
const runReq = (plan: StrategyPlan, token: unknown, ws = WS) =>
  req({ action: "strategy_run", workspace_id: ws, approval: { plan_hash: plan.planHash, apify_usd: plan.estimate.apifyUsd, token } });

Deno.test("workspace Apify · planning reads no key and builds no client; 'connected' comes from THIS workspace's connection row", async () => {
  const x = spy();
  const { res, plan } = await planned(x);
  assertEquals(res.status, 200);
  assert(plan.steps.some((s) => s.provider === "apify"));
  assertEquals(x.reads, [], "a plan never decrypts a key");
  assertEquals(x.built.length, 0);
  assertEquals(x.ap.calls.length, 0);
});

Deno.test("workspace Apify · without its own connection, Apify is not connected: no strategy uses it and nothing is bought", async () => {
  const x = spy({ connected: false });
  const { res, plan } = await planned(x);
  assertEquals(res.status, 409);
  assertEquals(plan.status, "blocked");
  assert(/apify not connected for this workspace/.test(plan.blockedReason ?? ""), plan.blockedReason ?? "");
  assertEquals([x.reads.length, x.built.length, x.ap.calls.length], [0, 0, 0]);
});

Deno.test("workspace Apify · an approved run uses ONLY the authorised workspace's key, bound to that workspace", async () => {
  const x = spy();
  const { plan, res } = await planned(x);
  const ran = await handleStrategyRequest(runReq(plan, res.body.approval_token), x.d);
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 300));
  assertEquals(x.reads, [`${WS}:apify`], "one read, of this workspace's Apify key only");
  assertEquals(x.built, [{ key: "ws-apify-key", ws: WS }]);
  assert(x.ap.calls.length > 0);
});

Deno.test("workspace Apify · the connection row says connected but the key is gone: refused before any provider call", async () => {
  const x = spy({ key: null });
  const { plan, res } = await planned(x);
  const ran = await handleStrategyRequest(runReq(plan, res.body.approval_token), x.d);
  assertEquals(ran.status, 409);
  assertEquals([ran.body.stage, ran.body.code], ["execution", "apify_not_connected"]);
  assertEquals([x.built.length, x.ap.calls.length], [0, 0]);
});

Deno.test("workspace Apify · a member cannot run, and an approval for one workspace cannot run in another: no key is read", async () => {
  const m = spy({ role: "member" });
  const { plan, res } = await planned(m);
  const ran = await handleStrategyRequest(runReq(plan, res.body.approval_token), m.d);
  assertEquals(ran.status, 403);
  assertEquals([m.reads.length, m.built.length, m.ap.calls.length], [0, 0, 0]);
  // The same approval presented for another workspace: refused by the allowlist / membership first.
  const o = spy();
  const p2 = await planned(o);
  const cross = await handleStrategyRequest(runReq(p2.plan, p2.res.body.approval_token, OTHER_WS), o.d);
  assert(cross.status === 403 || cross.status === 409, String(cross.status));
  assertFalse(o.reads.some((r) => r.startsWith(OTHER_WS)), "another workspace's secret is never read");
  assertEquals([o.built.length, o.ap.calls.length], [0, 0]);
});

Deno.test("workspace Apify · ICP walk: an approved canonical/signal run without the workspace's key is refused before anything", async () => {
  const x = spy({ key: null });
  const walk = parsePipelineRequest({ workspace_id: WS, icp: "icp_a_b2b_saas", walk_id: "w-1", overrides: { requested_count: 5 },
    action: "run", approval: { plan_hash: "any", leadocean_records: 0, canonical_max_usd: 0.03 } })!;
  const r = await handleLeadPipeline(walk, x.d);
  assertEquals(r.status, 409);
  assertEquals(r.body.code, "apify_not_connected");
  assertEquals([x.built.length, x.ap.calls.length], [0, 0]);
  assertFalse(x.reads.some((k) => !k.startsWith(`${WS}:`)));
});

Deno.test("workspace Apify · lead-pipeline reads no deployment Apify token and binds the run ledger to the key's workspace", async () => {
  const src = await Deno.readTextFile(new URL("../../../../supabase/functions/lead-pipeline/index.ts", import.meta.url));
  const code = src.split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");
  assertFalse(/env\(\s*["']APIFY_API_TOKEN["']\s*\)|Deno\.env\.get\(\s*["']APIFY_API_TOKEN/.test(code), "no platform Apify token");
  assert(/apifyFor:\s*\(apiKey: string, ws: string\)/.test(code));
  assert(/supabaseRunLedger\(admin, ws, supabaseLedger\(admin, ws\)\)/.test(code), "the run ledger is the key's workspace");
  // Verification keeps its own workspace-key path.
  assert(/d\.store\.secret\(req\.workspaceId, "apify"\)/.test(await Deno.readTextFile(new URL("../../../../supabase/functions/_shared/leadPipeline/verifyService.ts", import.meta.url))));
});

Deno.test("controls · the synchronous invoker (ICP walk, rollback) pins the reviewed build and refuses unreviewed input or actors", async () => {
  const { pipelineApifyInvoker } = await import("../../../../supabase/functions/_shared/leadPipeline/apifyInvoker.ts");
  const { ACTOR_BUILDS } = await import("../../../../supabase/functions/_shared/leadPipeline/actorBuilds.ts");
  const urls: string[] = [];
  const auth: string[] = [];
  const inv = pipelineApifyInvoker({ token: "ws-apify-key", fetch: (u: string, i: RequestInit) => {
    urls.push(u); auth.push(String((i.headers as Record<string, string>).Authorization));
    return Promise.resolve(new Response("[]", { status: 200 }));
  } });
  await inv("apify_linkedin_company_details", { companies: ["https://www.linkedin.com/company/x"] }, { maxItems: 1, idempotencyKey: "k1" });
  assert(urls[0].includes(`build=${ACTOR_BUILDS.apify_linkedin_company_details.build}`), urls[0]);
  assertEquals(auth[0], "Bearer ws-apify-key", "the workspace's own key, in a header (never in the URL)");
  assertFalse(urls[0].includes("ws-apify-key"));
  await assertRejectsMsg(() => inv("apify_linkedin_company_details", { companies: [], unknownFilter: 1 }, { maxItems: 1, idempotencyKey: "k2" }), /not in harvestapi\/linkedin-company build/);
  await assertRejectsMsg(() => inv("apify_linkedin_company_employees", {}, { maxItems: 1, idempotencyKey: "k3" }), /not on the pipeline allowlist/);
  await assertRejectsMsg(() => inv("apify_linkedin_company_details", { companies: [] }, { maxItems: 101, idempotencyKey: "k4" }), /maxItems must be 1–100/);
  await assertRejectsMsg(() => inv("apify_linkedin_company_details", { companies: [] }, { maxItems: 1, idempotencyKey: "k1" }), /already started/);
  assertEquals(urls.length, 1, "nothing refused ever reached Apify");
});
async function assertRejectsMsg(f: () => Promise<unknown>, re: RegExp) {
  try { await f(); } catch (e) { assert(re.test((e as Error).message), (e as Error).message); return; }
  throw new Error(`expected a refusal matching ${re}`);
}
