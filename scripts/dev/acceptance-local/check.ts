// SIGNAL → LEAD, end to end against the running local rig (run.sh), on a FRESH database: the unmodified
// lead-pipeline function, simulated provider answers, and the real schema with its foreign keys and RLS.
//   deno run --node-modules-dir=none --allow-net=127.0.0.1 scripts/dev/acceptance-local/check.ts
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";

const G = "http://127.0.0.1:55472", WS = "bbbbbbbb-0000-4000-8000-000000000001";
const get = async (p: string) => await (await fetch(`${G}${p}`)).json();
const token = (await get("/__session")).access_token as string;
const signal = (n: number) => `5c0ffee0-0000-4000-8000-00000000000${n}`;
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose reads of JSON answers
type Json = any;
async function post(body: unknown): Promise<Json> {
  const r = await fetch(`${G}/functions/v1/lead-pipeline`, { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { http: r.status, ...(await r.json()) };
}
const request = (n: number, name: string, walk: string, strategy?: string) =>
  ({ workspace_id: WS, walk_id: `check-${walk}`, query: `Qualify ${name} as a customer`, signal_id: signal(n), requested_count: 1, ...(strategy ? { strategy } : {}) });
const plan = (r: Json) => post({ action: "strategy_plan", ...r });
const run = (r: Json, p: Json) => post({ action: "strategy_run", ...r, approval: { plan_hash: p.plan.planHash, apify_usd: p.plan.estimate.apifyUsd, leadocean_records: p.plan.estimate.leadoceanRecords, token: p.approval_token } });
async function step(name: string, f: () => Promise<void>) { await f(); console.log(`ok  ${name}`); }

assertEquals(await get("/__leads"), [], "start the rig fresh: this check needs an empty database");

const acme = request(1, "Acme Industrial", "acme");
let first: Json;
await step("Auto plans company-first; planning calls no provider", async () => {
  first = await plan(acme);
  assertEquals(first.plan.steps.map((s: Json) => s.capability), ["apify.company_lookup", "apify.linkedin_company_record"]);
  assertEquals(first.plan.estimate.leadoceanRecords, 0);
  assertEquals(await get("/__calls"), []);
});
await step("without a valid approval nothing is bought or saved", async () => {
  const r = await post({ action: "strategy_run", ...acme, approval: { plan_hash: "0".repeat(64), apify_usd: 1, leadocean_records: 0 } });
  assert(r.http >= 400, JSON.stringify(r).slice(0, 300));
  assertEquals([await get("/__calls"), await get("/__leads")], [[], []]);
});
await step("approved run saves ONE lead for the right company, with its signal in provenance and its plan linked", async () => {
  const r = await run(acme, first);
  assertEquals([r.http, r.written, r.outcome.status], [200, 1, "completed"]);
  const leads = await get("/__leads");
  assertEquals(leads.map((l: Json) => [l.name, l.domain, l.status, l.source_signal, l.signal_id]), [["Acme Industrial", "acme-industrial.com", "qualified", signal(1), null]]);
  assertEquals(leads[0].plan_id, r.workbench.planId);
});
await step("the same approval again buys nothing and duplicates nothing", async () => {
  const before = (await get("/__calls")).length;
  await run(acme, first);
  assertEquals([(await get("/__calls")).length, (await get("/__leads")).length], [before, 1]);
});
await step("right name, wrong website: nothing saved, and the outcome says why", async () => {
  const q = request(2, "Borealis Tooling", "borealis"), r = await run(q, await plan(q));
  assertEquals([r.written, r.outcome.status], [0, "no_results"]);
  assertStringIncludes(r.outcome.summary, "not borealis-tooling.com");
});
await step("a refused start costs $0, is released, and keeps Apify's reason", async () => {
  const q = request(3, "Copperline Works", "copperline"), r = await run(q, await plan(q));
  assertEquals([r.http, r.code, r.outcome.spend.apifyUsd], [409, "execution_refused", 0]);
  assertStringIncludes(r.error, "Actor build was not found");
  assertEquals((await get("/__ledger")).at(-1).state, "released");
});
await step("LeadOcean first is only the user's choice, and the plan warns", async () => {
  const p = await plan(request(4, "Duneworks", "dune", "leadocean_plus_apify"));
  assert(p.plan.limitations.some((l: Json) => l.code === "unverified_claim" && l.detail.includes("bought before the company is verified")));
});
const calls = await get("/__calls");
assertEquals(calls.filter((c: Json) => c.provider !== "apify"), [], "no LeadOcean call, and no address outside the simulation was tried");
assertEquals((await get("/__leads")).length, 1);
console.log("PASS signal-to-lead persistence");
