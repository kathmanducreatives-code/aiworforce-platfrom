// The local integrated ATLAS backend (scripts/dev/atlas-local/server.ts): the real handler with a
// Brain read through a (fake) user-scoped client, simulated LeadOcean, recorded readings, and no
// network beyond Brain TEST. Run alone: it replaces globalThis.fetch for its process.
//   deno test --allow-read --allow-env --no-check tests/dev/atlasLocalServer.test.ts

import { assert, assertEquals, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { brainTestFetch, handle, PROMPTS, type DbFactory } from "../../scripts/dev/atlas-local/server.ts";

const WS = "7a3c51d2-0b6e-4f1a-9c8d-2e4f6a8b0c1d";
type Row = Record<string, unknown>;
const PROFILE = { schema_version: 2, target_customer: { industries: ["Manufacturing", "Distribution"], geography: ["United States"], company_size: { min: 10, max: 200 }, business_models: ["B2B"], disqualifiers: { industries: ["Consumer retail"] } }, buyer_personas: ["VP Operations"] };
const now = new Date().toISOString();
const MEM: Row = { id: "00000000-0000-4000-8000-000000000001", workspace_id: WS, kind: "preference", category: "exclusions", fact_key: "exclusion.industry:cryptocurrency", scope: "workspace", scope_ref: null, value_type: "object", value: { type: "industry", value: "Cryptocurrency" }, version: 1, source_type: "user_provided", source_ref: null, source_url: null, verification_status: "user_confirmed", confidence: "high", lifecycle_status: "active", persistence: "persistent", approval_status: "not_required", created_by_kind: "user", created_by_agent: null, approved_by: null, proposal_id: null, observed_at: now, review_at: null, expires_at: null, updated_at: now, redacted_at: null, reason: null };
const TABLES: Record<string, Row[]> = {
  company_brain: [{ workspace_id: WS, profile: PROFILE, updated_at: now, onboarding_completed: true }],
  company_brain_memory: [MEM], company_brain_revisions: [], company_brain_memory_proposals: [],
  workspace_members: [{ workspace_id: WS, user_id: "u-1", role: "owner" }],
};
function fakeDb(): unknown {
  return { from(t: string) { let rows = [...(TABLES[t] ?? [])];
    // deno-lint-ignore no-explicit-any
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- a chainable fake query builder
    const q: any = { select() { return q; }, order() { return q; }, eq(c: string, v: unknown) { rows = rows.filter((r) => r[c] === v); return q; },
      in(c: string, vs: unknown[]) { rows = rows.filter((r) => vs.includes(r[c])); return q; }, limit(n: number) { rows = rows.slice(0, n); return q; },
      maybeSingle() { return Promise.resolve({ data: rows[0] ?? null, error: null }); }, then(res: (v: unknown) => unknown) { return Promise.resolve({ data: rows, error: null }).then(res); } };
    return q; } };
}
const dbFor: DbFactory = (token) => ({ db: fakeDb(), userId: () => Promise.resolve(token === "good-token" ? "u-1" : null) });
const post = (body: Row, token = "good-token", scenario?: string) => handle(new Request("http://127.0.0.1:8787/lead-pipeline", { method: "POST",
  headers: { "content-type": "application/json", authorization: `Bearer ${token}`, ...(scenario ? { "x-atlas-scenario": scenario } : {}) }, body: JSON.stringify(body) }), dbFor);
const base = { workspace_id: WS, walk_id: "msg-1-leadocean_only", requested_count: 5, strategy: "leadocean_only", allow_review_only: true };

Deno.test("atlas-local: only Brain TEST is reachable; providers and models are refused", async () => {
  await assertRejects(() => brainTestFetch("https://api.leadocean.io/v1/search"), Error, "refused network call");
  await assertRejects(() => brainTestFetch("https://api.apify.com/v2/acts"), Error, "refused network call");
  await assertRejects(() => brainTestFetch("https://api.openai.com/v1/responses"), Error, "refused network call");
  let threw = false; try { await fetch("https://example.com"); } catch { threw = true; }
  assert(threw, "global fetch is disabled");
});

Deno.test("atlas-local: no session or a bad session is refused before anything", async () => {
  assertEquals((await post({ ...base, action: "strategy_plan", query: PROMPTS[0].query }, "")).status, 401);
  assertEquals((await post({ ...base, action: "strategy_plan", query: PROMPTS[0].query }, "expired")).status, 401);
});

Deno.test("atlas-local: plan inherits your Brain, approve runs simulated LeadOcean, results are labelled simulated and saved locally", async () => {
  const planned = await post({ ...base, action: "strategy_plan", query: PROMPTS[0].query });
  assertEquals(planned.status, 200, JSON.stringify(planned.body).slice(0, 300));
  const text = JSON.stringify(planned.body);
  for (const x of ["brain:industry:manufacturing", "brain:company_size", "brain:business_model:b2b", "memory:exclusion:industry:cryptocurrency"]) assertStringIncludes(text, x);
  const plan = planned.body.plan as { planHash: string; estimate: { leadoceanRecords: number } };
  const ran = await post({ ...base, action: "strategy_run", query: PROMPTS[0].query, approval: { plan_hash: plan.planHash, leadocean_records: plan.estimate.leadoceanRecords, apify_usd: 0, token: planned.body.approval_token } });
  assertEquals(ran.status, 200, JSON.stringify(ran.body).slice(0, 300));
  const body = ran.body as { spend: { apifyUsd: number; leadoceanRecords: number }; simulated: { leadocean: string; saved: string }; queue: unknown[]; review: { company: { name: string; domain: string } }[] };
  assertEquals(body.spend.apifyUsd, 0);
  assertStringIncludes(body.simulated.leadocean, "simulated");
  const kept = [...body.queue, ...body.review] as { company: { name: string; domain: string } }[];
  assert(kept.length > 0 && kept.every((l) => l.company.name.includes("(simulated)")), "every company is labelled simulated");
  assert(!kept.some((l) => l.company.domain === "coinvault.example"), "the Cryptocurrency memory exclusion applied");
  assert(!kept.some((l) => l.company.domain === "brightway.example"), "the profile exclusion (Consumer retail) applied");
  const res = await handle(new Request(`http://127.0.0.1:8787/results?workspace_id=${WS}`, { headers: { authorization: "Bearer good-token" } }), dbFor);
  assert((res.body.leads as unknown[]).length > 0);
  assertStringIncludes(String(res.body.note), "not in the hosted Lead Library");
});

Deno.test("atlas-local: a prompt with no recorded reading says so, and never calls a model", async () => {
  const r = await post({ ...base, action: "strategy_plan", query: "Find me something interesting." });
  assert(r.status >= 400);
  assertStringIncludes(JSON.stringify(r.body), "no recorded reading");
});

Deno.test("atlas-local: a workspace you are not a member of is refused", async () => {
  const r = await post({ ...base, workspace_id: "9e8d7c6b-5a4f-4e3d-8c2b-1a0f9e8d7c6b", action: "strategy_plan", query: PROMPTS[0].query });
  assertEquals(r.status, 403, JSON.stringify(r.body).slice(0, 200));
});

Deno.test("atlas-local: the overlay's 'Run 25 h later' expires the approval, and 'Another workspace' is refused", async () => {
  const planned = await post({ ...base, action: "strategy_plan", query: PROMPTS[0].query });
  const plan = planned.body.plan as { planHash: string; estimate: { leadoceanRecords: number } };
  const late = await handle(new Request("http://127.0.0.1:8787/lead-pipeline", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer good-token", "x-atlas-clock-hours": "25" },
    body: JSON.stringify({ ...base, action: "strategy_run", query: PROMPTS[0].query, approval: { plan_hash: plan.planHash, leadocean_records: plan.estimate.leadoceanRecords, apify_usd: 0, token: planned.body.approval_token } }) }), dbFor);
  assert(late.status >= 400, `expired approval refused (${late.status})`);
  assertStringIncludes(JSON.stringify(late.body).toLowerCase(), "expired");
  const other = await handle(new Request("http://127.0.0.1:8787/lead-pipeline", { method: "POST", headers: { "content-type": "application/json", authorization: "Bearer good-token", "x-atlas-workspace": "other" },
    body: JSON.stringify({ ...base, action: "strategy_plan", query: PROMPTS[0].query }) }), dbFor);
  assertEquals(other.status, 403);
});
