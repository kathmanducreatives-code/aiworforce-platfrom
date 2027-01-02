// ALEXANDRIA PURCHASES ON THE USAGE LEDGER (20261230120000_alexandria_purchases.sql, HELD).
// Real Postgres, PostgREST and row security; the product's own ledger client and service.
import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { seedWorkspace, sql, uuid } from "./lib/harness.ts";
import { as, opts, team } from "./lib/brainMemory.ts";
import type { AlexandriaConfig } from "../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { type Reservation, supabasePurchases } from "../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { type Need, planLookups } from "../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import { recoverPurchase, runLookups } from "../../supabase/functions/_shared/discoveryProviders/alexandria/service.ts";
import { supabaseLedger } from "../../supabase/functions/_shared/discoveryProviders/supabaseStore.ts";

const ledger = supabasePurchases(await as("service_role"));
const limit = (ws: string, n: number) => sql`insert into public.provider_monthly_limits (workspace_id, provider, monthly_credits) values (${ws}, 'alexandria', ${n}) on conflict (workspace_id, provider) do update set monthly_credits = ${n}`;
const space = async (n: number) => { const ws = await seedWorkspace(); await limit(ws, n); return ws; };
const buy = (workspaceId: string, question: string, x: Partial<Reservation> = {}): Reservation => ({ workspaceId, missionId: "m1", key: `alx_${uuid()}`, question, capability: "predictleads/companies/news-events", request: { provider: "predictleads", capability: "companies/news-events", options: { q: question } }, agent: "lisa", purpose: "our_testing", licence: "allowed", keepDays: 7, credits: 10, missionCap: 1000, monthCeiling: 1000, ...x });
const row = async (key: string) => (await sql`select * from public.provider_usage_ledger where idempotency_key = ${key}`)[0];
const age = (key: string, t: string) => sql`update public.provider_usage_ledger set created_at = now() - ${t}::interval where idempotency_key = ${key}`;

Deno.test({ name: "AX1: zero until a limit row exists, and the lower of the two limits wins", ...opts, fn: async () => {
  const ws = await seedWorkspace();
  assertEquals(await ledger.reserve(buy(ws, "a")), { ok: false, reason: "month_cap" });
  assertEquals((await ledger.reserve(buy(ws, "free", { credits: 0 }))).ok, true);
  await sql`insert into public.provider_monthly_limits (workspace_id, provider) values (${ws}, 'alexandria')`;
  assertEquals(await ledger.reserve(buy(ws, "a")), { ok: false, reason: "month_cap" }, "a row without a number is zero too");
  await limit(ws, 100);
  assertEquals(await ledger.reserve(buy(ws, "a", { monthCeiling: 9 })), { ok: false, reason: "month_cap" });
  assertEquals(await ledger.reserve(buy(ws, "a", { missionCap: 9 })), { ok: false, reason: "mission_cap" });
  assertEquals((await ledger.reserve(buy(ws, "a"))).ok, true);
} });

Deno.test({ name: "AX2: ten calls at once, across missions, never pass the monthly limit; the same question is bought once", ...opts, fn: async () => {
  const ws = await space(45);
  const many = await Promise.all(Array.from({ length: 10 }, (_, i) => ledger.reserve(buy(ws, `q${i}`, { missionId: `m${i}` }))));
  assertEquals(many.filter((r) => r.ok).length, 4);
  const one = await space(1000);
  const same = await Promise.all(Array.from({ length: 6 }, (_, i) => ledger.reserve(buy(one, "same", { missionId: `m${i}` }))));
  assertEquals([same.filter((r) => r.ok).length, same.filter((r) => !r.ok && r.reason === "in_flight").length], [1, 5]);
} });

Deno.test({ name: "AX3: settled is reused by every mission of that workspace only, and its cost counts, not its maximum", ...opts, fn: async () => {
  const ws = await space(100), b = buy(ws, "a"); await ledger.reserve(b);
  assertEquals(await ledger.finish(ws, b.key, { state: "settled", credits: 7, result: { kind: "found", data: 1, credits: 7 } }), true);
  const again = await ledger.reserve(buy(ws, "a", { missionId: "m2", agent: "atlas" }));
  assert(again.ok && again.replay); assertEquals([again.key, again.result], [b.key, { kind: "found", data: 1, credits: 7 }]);
  assertEquals((await row(b.key)).request, null, "the question's text is not kept once it is answered");
  const other = await space(100), o = await ledger.reserve(buy(other, "a")); assert(o.ok && !o.replay);
  assertEquals((await ledger.reserve(buy(ws, "b", { credits: 94 }))).ok, false);
  assertEquals((await ledger.reserve(buy(ws, "b", { credits: 93 }))).ok, true);
  assertEquals(await ledger.finish(ws, b.key, { state: "released" }), false, "a settled row is final");
  assertEquals(await ledger.finish(other, b.key, { state: "released" }), false);
} });

Deno.test({ name: "AX4: unclear stays held and blocks its question; recovery is counted, spaced and ends after a day", ...opts, fn: async () => {
  const ws = await space(100), b = buy(ws, "a"); await ledger.reserve(b);
  assertEquals(await ledger.claimRecovery(ws, b.key), { ok: false, reason: "not_uncertain" });
  await ledger.finish(ws, b.key, { state: "uncertain" });
  assertEquals(await ledger.reserve(buy(ws, "a")), { ok: false, reason: "charge_uncertain", key: b.key });
  assertEquals((await ledger.reserve(buy(ws, "b", { credits: 91 }))).ok, false, "still counted");
  assertEquals(await ledger.finish(ws, b.key, { state: "released" }), false, "nobody may call it free without asking again");
  assertEquals(await ledger.claimRecovery(ws, b.key), { ok: true, capability: b.capability, request: b.request, credits: 10 });
  assertEquals(await ledger.claimRecovery(ws, b.key), { ok: false, reason: "too_soon" });
  for (let i = 0; i < 2; i++) { await sql`update public.provider_usage_ledger set last_recovery_at = now() - interval '2 minutes' where idempotency_key = ${b.key}`; assert((await ledger.claimRecovery(ws, b.key)).ok); }
  await sql`update public.provider_usage_ledger set last_recovery_at = now() - interval '2 minutes' where idempotency_key = ${b.key}`;
  assertEquals(await ledger.claimRecovery(ws, b.key), { ok: false, reason: "attempts_used" });
  assertEquals(await ledger.finish(ws, b.key, { state: "settled", credits: 10, result: { kind: "nothing_found", credits: 10 } }), true);
  const old = buy(ws, "c"); await ledger.reserve(old); await ledger.finish(ws, old.key, { state: "uncertain" }); await age(old.key, "25 hours");
  assertEquals(await ledger.claimRecovery(ws, old.key), { ok: false, reason: "too_old" });
} });

Deno.test({ name: "AX5: a dead call becomes unclear after 15 minutes, never free", ...opts, fn: async () => {
  const ws = await space(100), b = buy(ws, "a"); await ledger.reserve(b); await age(b.key, "16 minutes");
  assertEquals(await ledger.reserve(buy(ws, "a")), { ok: false, reason: "charge_uncertain", key: b.key });
  assertEquals([(await row(b.key)).state, (await row(b.key)).credits_reserved], ["uncertain", 10]);
} });

Deno.test({ name: "AX6: a person can settle an old unclear charge; only an owner or admin, with a note", ...opts, fn: async () => {
  const t = await team(), svc = await as("service_role"); await limit(t.ws, 100);
  const b = buy(t.ws, "a"); await ledger.reserve(b); await ledger.finish(t.ws, b.key, { state: "uncertain" });
  const resolve = (who: string, note: string | null, n: number | null = 0) => svc.rpc("provider_purchase_resolve", { p_workspace: t.ws, p_key: b.key, p_actual: n, p_actor: who, p_note: note });
  assert((await resolve(t.editor.id, "checked the usage page")).error);
  assert((await resolve(t.owner.id, "  ")).error); assert((await resolve(t.owner.id, "checked the usage page", -1)).error);
  const { data, error } = await resolve(t.owner.id, "checked the usage page"); assertEquals([data, error], [true, null]);
  const r = await row(b.key); assertEquals([r.state, r.credits_actual, r.resolved_by, r.resolution_note], ["settled", 0, t.owner.id, "checked the usage page"]);
  const next = await ledger.reserve(buy(t.ws, "a")); assert(next.ok && !next.replay, "the question can be asked again");
} });

Deno.test({ name: "AX7: answers are deleted on time and when a licence ends; the spending record stays", ...opts, fn: async () => {
  const ws = await space(1000), other = await space(1000), svc = await as("service_role");
  const mk = async (w: string, q: string, capability = "predictleads/companies/news-events") => { const b = buy(w, q, { capability }); await ledger.reserve(b); await ledger.finish(w, b.key, { state: "settled", credits: 10, result: { q } }); return b.key; };
  const due = await mk(ws, "due"), keep = await mk(ws, "keep"), hire = await mk(ws, "hire", "hirebase/jobs/search"), far = await mk(other, "far");
  await sql`update public.provider_usage_ledger set delete_by = now() - interval '1 second' where idempotency_key = ${due}`;
  const next = await ledger.reserve(buy(ws, "due")); assert(next.ok && !next.replay, "an expired answer is not reused, and any purchase clears it");
  const p = await row(due); assertEquals([p.result, p.credits_actual, p.state], [null, 10, "settled"]); assert(p.purged_at);
  assertEquals((await svc.rpc("provider_purchase_purge", { p_provider: "predictleads" })).error, null);
  assertEquals([(await row(keep)).result, (await row(far)).result, (await row(hire)).result], [null, null, { q: "hire" }]);
  const again = await ledger.reserve(buy(ws, "keep")); assert(again.ok && !again.replay);
} });

Deno.test({ name: "AX8: the licence rule holds in the database, whatever the code says", ...opts, fn: async () => {
  const ws = await space(100), no = { ok: false as const, reason: "product_use_not_allowed" as const };
  assertEquals(await ledger.reserve(buy(ws, "a", { licence: "unconfirmed", purpose: "customer" })), no);
  assertEquals(await ledger.reserve(buy(ws, "a", { licence: "internal_only" })), no);
  assertEquals((await ledger.reserve(buy(ws, "a", { licence: "unconfirmed" }))).ok, true);
  await assertRejects(() => sql`insert into public.provider_usage_ledger (workspace_id, mission_id, provider, idempotency_key, credits_reserved, capability, question_hash, agent, delete_by, purpose, licence) values (${ws}, 'x', 'alexandria', ${uuid()}, 1, 'a/b', 'q', 'lisa', now(), 'customer', 'unconfirmed')`);
  for (const bad of [{ credits: -1 }, { keepDays: 0 }, { keepDays: 91 }, { key: "acme.example" }, { missionId: "" }]) await assertRejects(() => ledger.reserve(buy(ws, "bad", bad)), Error, "purchase ledger");
} });

Deno.test({ name: "AX9: members see what was spent, not what was asked; browsers can write and call nothing", ...opts, fn: async () => {
  const t = await team(), out = await team(); await limit(t.ws, 100);
  const b = buy(t.ws, "a"); await ledger.reserve(b);
  const m = await as("authenticated", t.viewer.id), x = await as("authenticated", out.owner.id), anon = await as("anon");
  assertEquals((await m.from("provider_usage_ledger").select("provider, state, credits_reserved")).data, [{ provider: "alexandria", state: "reserved", credits_reserved: 10 }]);
  for (const c of ["request", "result", "capability", "question_hash"]) assert((await m.from("provider_usage_ledger").select(c)).error, c);
  assertEquals((await m.from("provider_monthly_limits").select("monthly_credits")).data, [{ monthly_credits: 100 }]);
  assertEquals([(await x.from("provider_usage_ledger").select("id")).data, (await x.from("provider_monthly_limits").select("provider").eq("workspace_id", t.ws)).data], [[], []]);
  const o = await as("authenticated", t.owner.id);
  assert((await o.from("provider_monthly_limits").update({ monthly_credits: 9999 }).eq("workspace_id", t.ws)).error);
  assert((await (await as("service_role")).from("provider_monthly_limits").update({ monthly_credits: 9999 }).eq("workspace_id", t.ws)).error, "raising a limit is an operator's act, not the app's");
  const calls: [string, Record<string, unknown>][] = [["provider_purchase_purge", {}], ["provider_purchase_recover", { p_workspace: t.ws, p_key: b.key }], ["provider_purchase_finish", { p_workspace: t.ws, p_key: b.key, p_state: "released", p_actual: null, p_result: null }], ["provider_purchase_resolve", { p_workspace: t.ws, p_key: b.key, p_actual: 0, p_actor: t.owner.id, p_note: "free please" }]];
  for (const db of [o, anon]) for (const [fn, a] of calls) assert((await db.rpc(fn, a)).error, fn);
  assertEquals((await row(b.key)).state, "reserved");
} });

Deno.test({ name: "AX10: LeadOcean and Apify reserve as before, and neither side uses up the other's cap", ...opts, fn: async () => {
  const ws = await space(100), old = supabaseLedger(await as("service_role"), ws);
  await ledger.reserve(buy(ws, "a", { credits: 50 }));
  const e = { workspaceId: ws, missionId: "m1", provider: "leadocean" as const, key: "k1", credits: 8, providerCap: 10, missionCap: 10 };
  assertEquals(await old.reserve(e), { ok: true, replay: false });
  assertEquals(await old.reserve({ ...e, key: "k2" }), { ok: false, reason: "provider_cap" });
  await old.settle("k1", 5, { rows: 1 });
  assertEquals(await old.reserve(e), { ok: true, replay: true, result: { rows: 1 } });
  assertEquals(await old.spent(ws, "m1"), 5);
  assertEquals((await ledger.reserve(buy(ws, "b", { credits: 50 }))).ok, true, "LeadOcean records are not Alexandria credits");
  await assertRejects(() => old.reserve({ ...e, provider: "alexandria", key: "k3", credits: 1 }), Error, "provider_usage_ledger_alexandria_check");
} });

Deno.test({ name: "AX11: the whole path on the real ledger: buy, reuse, lose an answer, recover it", ...opts, fn: async () => {
  const ws = await space(100), ids: string[] = [], M = "chat-1";
  const config: AlexandriaConfig = { enabled: true, workspaces: new Set([ws]), testingWorkspaces: new Set([ws]), monthlyCredits: 100, termsAccepted: new Set(["predictleads"]), customerUseConfirmed: new Set(), apiKey: "k" };
  let lose = false;
  const fetch = (_u: string, i: { headers: Record<string, string> }) => { ids.push(i.headers["x-request-id"]); return lose ? Promise.reject(new Error("reset")) : Promise.resolve(new Response(JSON.stringify({ data: { alexandria: [{ creditsCost: 10, data: { data: [{ id: "1", attributes: { a: "x\u00e9" } }] } }] } }))); };
  const d = { config, ledger, fetch }, ask = async (domain: string) => { const p = await planLookups("lisa", [{ need: "company_events", domain } as Need]); return (await runLookups(p, { workspaceId: ws, missionId: M, planHash: p.planHash, capabilities: p.capabilities, maxCredits: 50, contactAuthorization: false, approvedBy: "u", approvedAt: "t" }, { workspaceId: ws, missionId: M }, {}, d))[0]; };
  assertEquals([(await ask("a.example")).reused, (await ask("a.example")).reused, ids.length], [false, true, 1]);
  lose = true; assertEquals((await ask("b.example")).status, "charge_unknown");
  lose = false; assertEquals((await ask("b.example")).status, "charge_uncertain");
  assertEquals(await recoverPurchase(ws, ids[1], d), { status: "settled", credits: 10 });
  assertEquals([(await ask("b.example")).reused, ids.length, ids[2]], [true, 3, ids[1]]);
  const [s] = await sql`select sum(credits_actual)::int n from public.provider_usage_ledger where workspace_id = ${ws}`; assertEquals(s.n, 20);
} });

// Everything it changes is undone: other files use the same database.
Deno.test({ name: "AX12: rollback refuses while a purchase is recorded, then restores the old ledger", ...opts, fn: async () => {
  const text = await Deno.readTextFile(new URL("../../supabase/migrations-held/rollback/20261230120000_alexandria_purchases.down.sql", import.meta.url));
  const body = text.replace(/^begin;$/m, "").replace(/^commit;$/m, ""), run = () => sql.begin((tx) => tx.unsafe(body)); class Undo extends Error {}
  await assertRejects(run, Error, "Alexandria purchases are recorded");
  const [before] = await sql`select count(*)::int n from public.provider_usage_ledger where provider <> 'alexandria'`; assert(before.n > 0);
  await sql.begin(async (tx) => {
    await tx`delete from public.provider_usage_ledger where provider = 'alexandria'`;
    await tx.unsafe(body);
    const [after] = await tx`select count(*)::int n from public.provider_usage_ledger`; assertEquals(after.n, before.n);
    const cols = await tx`select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'provider_usage_ledger'`;
    assertEquals(cols.map((c) => c.c).sort(), ["created_at", "credits_actual", "credits_reserved", "id", "idempotency_key", "mission_id", "provider", "result", "state", "updated_at", "workspace_id"]);
    const [f] = await tx`select count(*)::int n from pg_proc where proname like 'provider_purchase%'`; assertEquals(f.n, 0);
    throw new Undo();
  }).catch((e) => { if (!(e instanceof Undo)) throw e; });
} });
