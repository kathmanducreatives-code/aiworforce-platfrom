// ONE PURCHASE PER QUESTION AND DOLLARS PER MONTH (20270102120000_research_spending.sql, HELD).
// Real Postgres, PostgREST and row security, with the product's own clients. Nothing is sent to a provider.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { seedWorkspace, sql, uuid } from "./lib/harness.ts";
import { as, join, opts, person } from "./lib/brainMemory.ts";
import { dollarPurchases, LISA_SEARCH, memoryMeter, type Purchase, questionPrefix, spendingMeter } from "../../supabase/functions/_shared/research/purchases.ts";
import type { CreditDb } from "../../supabase/functions/_shared/creditAuthorization.ts";
import { hostedEvidence } from "../../supabase/functions/_shared/research/evidence.ts";
import { gateway } from "../../supabase/functions/_shared/research/gateway.ts";
import { USD_PER_CREDIT } from "../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { request, setup } from "../edge-functions/_shared/research/world.ts";

const db = await as("service_role"), meter = (usd = 5) => spendingMeter(db as unknown as CreditDb, usd);
const space = async (limit: number | null = 5, credits = 1000) => { const ws = await seedWorkspace(); await sql`insert into public.workspace_credit_balances (workspace_id, balance_credits) values (${ws}, ${credits}) on conflict (workspace_id) do update set balance_credits = ${credits}`; if (limit !== null) await sql`insert into public.research_spend_limits (workspace_id, monthly_usd) values (${ws}, ${limit})`; return ws; };
const ask = (workspace: string, o: Partial<Purchase> = {}): Purchase => ({ workspace, question: { source: LISA_SEARCH, text: '"Norvik Pumps" new plant', size: 5 }, hours: 168, source: "firecrawl/company_news", agent: "orion", request: "r1", usd: 0.01, ...o });
const buy = async (p: Purchase, usd = 5) => { const r = await meter(usd).reserve(p); return r.ok ? r.id : r.reason; }, isId = (x: string) => /^[0-9a-f-]{36}$/.test(x);
const age = (ws: string, minutes: number) => sql.begin(async (tx) => { await tx`update public.research_purchases set created_at = created_at - make_interval(mins => ${minutes}) where workspace_id = ${ws}`; await tx`update public.credit_transactions set created_at = created_at - make_interval(mins => ${minutes}) where workspace_id = ${ws}`; });
const states = async (ws: string) => (await sql`select p.state, p.reserved_usd::float8 held, p.actual_usd::float8 cost, c.status credit, c.idempotency_key as key from public.research_purchases p join public.credit_transactions c on c.id = p.credit_transaction_id where p.workspace_id = ${ws} order by p.created_at, c.idempotency_key`).map((r) => ({ ...r }));
const credits = async (ws: string) => Number((await sql`select balance_credits n from public.workspace_credit_balances where workspace_id = ${ws}`)[0].n);
const spending = async (ws: string, limit = 5) => (await db.rpc("research_spending", { p_workspace: ws, p_month_usd: limit, p_usd_per_credit: USD_PER_CREDIT.free_topup })).data as { limit_usd: number; counted_usd: number; unclear: { id: string }[] };

Deno.test({ name: "RS1: whoever asks, one question is bought once; another workspace buys its own", ...opts, fn: async () => {
  const ws = await space(), other = await space(), id = await buy(ask(ws)); assert(isId(id));
  same(await buy(ask(ws, { agent: "atlas", request: "r2" })), "in_flight"); same(await meter().settle(id, "charged", 0.004), true);
  for (const agent of ["atlas", "lyra", "lisa"]) same(await buy(ask(ws, { agent, question: { source: LISA_SEARCH, text: '  "norvik PUMPS"  new plant ', size: 5 } })), "asked_before"); // spaces and capitals are not another question
  same(await buy(ask(ws, { question: { source: LISA_SEARCH, text: '"Norvik Pumps" new plant', size: 3 } })), "asked_before", "fewer results are part of the answer"); assert(isId(await buy(ask(other))));
  same(await states(ws), [{ state: "settled", held: 0.01, cost: 0.004, credit: "charged", key: `${await questionPrefix({ source: LISA_SEARCH, text: '"Norvik Pumps" new plant' })}n5:1` }]); same(await credits(ws), 999);
} });

Deno.test({ name: "RS2: LISA's own search and shared research block each other, in both directions", ...opts, fn: async () => {
  const ws = await space(), p = ask(ws), prefix = await questionPrefix(p.question), lisa = async (n: number, status: string) => { const { data } = await db.rpc("credits_reserve", { p_workspace: ws, p_amount: 1, p_idempotency_key: `${prefix}n5:${n}`, p_kind: "provider_call", p_task_id: null, p_company_key: "lisa" }); const r = data as { transaction_id: string; replayed: boolean }; if (status !== "reserved") await db.rpc("credits_finalize", { p_transaction_id: r.transaction_id, p_actual: status === "charged" ? 1 : 0, p_status: status, p_reason: "t" }); return r; };
  await lisa(1, "reserved"); same(await buy(p), "in_flight"); await sql`update public.credit_transactions set status = 'charged' where workspace_id = ${ws}`; same(await buy(p), "asked_before");
  const again = await buy({ ...p, again: true }); assert(isId(again)); same((await states(ws))[0].key, `${prefix}n5:2`);
  // LISA chose the same number at the same moment, with another size: the second insert fails, and nothing is bought twice.
  const late = await db.rpc("credits_reserve", { p_workspace: ws, p_amount: 1, p_idempotency_key: `${prefix}n10:2`, p_kind: "provider_call", p_task_id: null, p_company_key: "lisa" }); same((late.data as { replayed: boolean }).replayed, true); same(await credits(ws), 998);
} });

Deno.test({ name: "RS3: many at once: one purchase per question, and never a cent above the month", ...opts, fn: async () => {
  const ws = await space(0.05), same_question = await Promise.all(Array.from({ length: 12 }, (_, n) => buy(ask(ws, { request: `r${n}`, question: { source: LISA_SEARCH, text: "one", size: 5 + n % 3 } })))); same(same_question.filter(isId).length, 1); assert(same_question.every((x) => isId(x) || x === "in_flight"));
  const many = await Promise.all(Array.from({ length: 15 }, (_, n) => buy(ask(ws, { request: `q${n}`, question: { source: "web-search", text: `question ${n}`, size: 5 } })))); same([many.filter(isId).length, many.filter((x) => x === "over_the_month").length], [4, 11]); same((await spending(ws)).counted_usd, 0.05);
} });

Deno.test({ name: "RS4: no limit is zero, the lower limit counts, and what came out cheaper is free again", ...opts, fn: async () => {
  const none = await space(null); same(await buy(ask(none)), "over_the_month"); same([(await states(none)).length, await credits(none)], [0, 1000]);
  const ws = await space(5); same(await buy(ask(ws), 0), "over_the_month"); same(await buy(ask(ws), 0.009), "over_the_month");
  const id = await buy(ask(ws), 0.012); await meter().settle(id, "charged", 0.002); assert(isId(await buy(ask(ws, { question: { source: "web-search", text: "b", size: 5 } }), 0.012))); same(await buy(ask(ws, { question: { source: "web-search", text: "c", size: 5 } }), 0.012), "over_the_month");
  const poor = await space(5, 0); same(await buy(ask(poor)), "no_credit");
} });

Deno.test({ name: "RS5: clearly refused and free may be asked again at once, as the next attempt", ...opts, fn: async () => {
  const ws = await space(), id = await buy(ask(ws)); same(await meter().settle(id, "not_charged", 0, "http_401"), true); same([(await spending(ws)).counted_usd, await credits(ws)], [0, 1000]);
  const two = await buy(ask(ws)); assert(isId(two)); same((await states(ws)).map((r) => [r.state, r.credit, String(r.key).split(":").at(-1)]), [["released", "not_charged", "1"], ["reserved", "reserved", "2"]]); same(await meter().settle(id, "charged", 0.01), false, "a closed purchase is not opened again");
  const ws2 = await space(), free = await buy(ask(ws2)); await meter().settle(free, "charged", 0); same([(await states(ws2))[0].state, await credits(ws2), await buy(ask(ws2))], ["settled", 1000, "asked_before"], "an answer that cost nothing is still an answer");
} });

Deno.test({ name: "RS6: a process that died: held in full, never bought again, also after the clean-up job, until an owner settles it", ...opts, fn: async () => {
  const ws = await space(), owner = await person(), editor = await person(), stranger = await person(); await join(ws, owner, "owner"); await join(ws, editor, "editor"); const id = await buy(ask(ws)); // and nothing more is heard of it
  await age(ws, 16); same(await buy(ask(ws)), "charge_unclear"); same(await buy(ask(ws, { again: true })), "charge_unclear", "asking again does not lift it");
  await age(ws, 20); await db.rpc("credits_release_stale", {}); same((await states(ws)).map((r) => [r.state, r.held, r.credit]), [["uncertain", 0.01, "released"]]); await age(ws, 60 * 24 * 200); same(await buy(ask(ws)), "charge_unclear", "time does not settle it");
  same((await spending(ws)).unclear.map((x) => x.id), [id]);
  const settle = (who: string, usd: number, note: string, w = ws) => db.rpc("research_purchase_resolve", { p_workspace: w, p_id: id, p_usd: usd, p_actor: who, p_note: note });
  assert((await settle(editor.id, 0, "read the bill")).error); assert((await settle(stranger.id, 0, "read the bill")).error); assert((await settle(owner.id, 0, " ")).error); assert((await settle(owner.id, -1, "read the bill")).error); const other = await space(); await join(other, owner, "owner"); same((await settle(owner.id, 0, "read the bill", other)).data, false);
  same((await settle(owner.id, 0.008, "read the bill")).data, true); same((await settle(owner.id, 0, "read the bill")).data, false); same((await states(ws)).map((r) => [r.state, r.cost, r.credit]), [["settled", 0.008, "not_charged"]]); same(await credits(ws), 1000, "no answer, no credit"); assert(isId(await buy(ask(ws))));
} });

Deno.test({ name: "RS7: an unclear answer is held at its highest price and a late settlement still counts", ...opts, fn: async () => {
  const ws = await space(0.01), id = await buy(ask(ws)); same(await meter().settle(id, "unclear", 0.01), true); same([await buy(ask(ws)), await buy(ask(ws, { question: { source: "web-search", text: "b", size: 1 } }))], ["charge_unclear", "over_the_month"]);
  await age(ws, 40); await db.rpc("credits_release_stale", {}); same(await meter().settle(id, "not_charged", 0), true); same((await states(ws)).map((r) => [r.state, r.credit]), [["released", "not_charged"]]); assert(isId(await buy(ask(ws))));
} });

Deno.test({ name: "RS8: Alexandria's credits count in the same month, in dollars, and its refusal leaves nothing behind", ...opts, fn: async () => {
  const ws = await space(0.016), ledger = dollarPurchases(db as never, 5), entry = (n: number, credits_: number) => ({ workspaceId: ws, missionId: "m", key: `alx_key-number-${n}`, question: `q${n}`.padEnd(32, "0"), capability: "predictleads/companies/news-events", request: { n }, agent: "orion", purpose: "customer", licence: "allowed", keepDays: 30, credits: credits_, missionCap: 500, monthCeiling: 500 }) as unknown as Parameters<typeof ledger.reserve>[0];
  await sql`insert into public.provider_monthly_limits (workspace_id, provider, monthly_credits) values (${ws}, 'alexandria', 500)`;
  const one = await ledger.reserve(entry(1, 5)) as { ok: boolean; reason?: string }; assert(one.ok, JSON.stringify(one)); const held = (await spending(ws)).counted_usd; assert(held > 0 && held === +(5 * USD_PER_CREDIT.free_topup).toFixed(6));
  same(await buy(ask(ws)), "over_the_month"); const two = await ledger.reserve(entry(2, 10)) as { ok: boolean; reason?: string }; same([two.ok, two.reason], [false, "month_cap"]); same((await spending(ws)).counted_usd, held);
  assert(isId(await buy(ask(ws, { usd: 0.005 }))));
} });

Deno.test({ name: "RS9: members see amounts, not questions or notes; nobody but the server buys or settles", ...opts, fn: async () => {
  const ws = await space(), p = await person(), stranger = await person(); await join(ws, p, "owner"); const id = await buy(ask(ws)), me = await as("authenticated", p.id), you = await as("authenticated", stranger.id), anon = await as("anon");
  same((await me.from("research_purchases").select("id, source, agent, reserved_usd, state")).data?.length, 1); same((await you.from("research_purchases").select("id")).data, []); assert((await anon.from("research_purchases").select("id")).error); for (const c of ["question", "request_id", "why", "resolved_by", "resolution_note"]) assert((await me.from("research_purchases").select(c)).error, c);
  same((await me.from("research_spend_limits").select("monthly_usd")).data?.length, 1); assert((await me.from("research_spend_limits").update({ monthly_usd: 900 }).eq("workspace_id", ws)).error); assert((await db.from("research_spend_limits").update({ monthly_usd: 900 }).eq("workspace_id", ws)).error, "no code raises a limit"); assert((await db.from("research_purchases").delete().eq("id", id)).error);
  const calls: [string, Record<string, unknown>][] = [["research_purchase_settle", { p_id: id, p_what: "not_charged", p_usd: 0, p_why: "x" }], ["research_purchase_resolve", { p_workspace: ws, p_id: id, p_usd: 0, p_actor: p.id, p_note: "a good note" }], ["research_spending", { p_workspace: ws, p_month_usd: 5, p_usd_per_credit: 0.001 }], ["research_alexandria_reserve", { p_purchase: {}, p_month_usd: 5, p_usd_per_credit: 0.001 }], ["research_purchase_reserve", { p_workspace: ws, p_prefix: "x", p_size: 1, p_hours: 1, p_source: "s", p_agent: "a", p_request: "r", p_usd: 0, p_month_usd: 5, p_usd_per_credit: 0.001, p_again: false }]];
  for (const [fn, args] of calls) for (const c of [me, anon]) assert((await c.rpc(fn, args)).error, fn); for (const fn of ["research_spending_lock", "research_credit_end", "research_month_usd", "research_month_limit"]) assert((await db.rpc(fn, {})).error, fn);
} });

Deno.test({ name: "RS10: the rules in memory and in the database say the same, on random histories", ...opts, fn: async () => {
  let seed = 20270102; const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let round = 0; round < 12; round++) {
    const ws = await space(900, 1000); let t = Date.parse("2027-01-10T12:00:00Z"); const mem = memoryMeter(900, () => new Date(t)), real = meter(900), ids: [string, string][] = [], history: string[] = [];
    for (let step = 0; step < 14; step++) {
      const minutes = [0, 1, 10, 16, 35, 60 * 30, 60 * 24 * 8][rnd(7)]; if (minutes) { await age(ws, minutes); t += minutes * 60_000; }
      if (rnd(4) === 0) { await db.rpc("credits_release_stale", {}); mem.reap(); history.push("reap"); }
      if (ids.length && rnd(2)) { const [a, b] = ids[rnd(ids.length)], what = (["charged", "not_charged", "unclear"] as const)[rnd(3)], usd = rnd(2) * 0.01, r = [await mem.settle(a, what, usd), await real.settle(b, what, usd)]; history.push(`settle ${what} ${usd}`); same(r[0], r[1], history.join(" > ")); continue; }
      const p = ask(ws, { question: { source: LISA_SEARCH, text: "q", size: [3, 5, 10][rnd(3)] }, again: rnd(4) === 0 }), a = await mem.reserve(p), b = await real.reserve(p); history.push(`+${minutes}m ask ${p.question.size}${p.again ? " again" : ""} = ${b.ok || b.reason}`); same(a.ok || a.reason, b.ok || b.reason, history.join(" > ")); if (a.ok && b.ok) ids.push([a.id, b.id]);
    }
    same((await states(ws)).map((r) => r.key).sort(), mem.rows.map((r) => r.key).sort()); const total = mem.rows.filter((r) => new Date(r.at).getUTCMonth() === new Date(t).getUTCMonth()).reduce((n, r) => n + r.held, 0); assert(Number.isFinite(total));
  }
} });

Deno.test({ name: "RS11: a whole run: two agents at once on the real ledger pay once, and the evidence serves both", ...opts, fn: async () => {
  const ws = await space(), list = ws, sources = ["apify/company_record", "firecrawl/company_page"], store = hostedEvidence(db as unknown as Parameters<typeof hostedEvidence>[0]);
  const t = setup({ records: [{ name: "Norvik Pumps Inc", slug: "norvik", site: "norvikpumps.com", hq: ["Dayton", "United States"], people: [51, 200], industry: "Machinery" }], pages: { "norvikpumps.com": { site: "Norvik Pumps", title: "Norvik Pumps", text: "We build pumps for manufacturers.\nNorvik Pumps Inc, Dayton, OH 45402", links: ["https://www.linkedin.com/company/norvik"] } } }, { sources, env: { SHARED_RESEARCH_WORKSPACES: list, SHARED_RESEARCH_TESTING_WORKSPACES: list } });
  const go = (agent: "atlas" | "orion" | "lisa") => { const g = gateway({ config: t.deps.config, meter: meter(), io: { firecrawl: { key: "t", fetch: t.fetch as never }, apify: { token: "t", fetch: t.fetch as never } } }); return t.run(request("qualify_company", { kind: "company", name: "Norvik Pumps", place: "Dayton" }, { workspace_id: ws, agent }), { store, now: new Date(), gateway: g }); }; // each agent in a process of its own
  await Promise.all([go("atlas"), go("orion")]); const last = await go("lisa"), paid = await states(ws); same([t.sent.length, paid.length, last.spent_usd], [2, 2, 0]); assert(paid.every((r) => r.state === "settled"));
  same(last.customer_type?.quotes.map((q) => [q.names, q.text]), [["business", "We build pumps for manufacturers."]]); assert(/^[0-9a-f]{40}$/.test(last.customer_type!.quotes[0].evidence_id!));
} });

Deno.test({ name: "RS12: the rollback refuses while a charge is open, and then removes only what was added", ...opts, fn: async () => {
  const down = await Deno.readTextFile(new URL("../../supabase/migrations-held/rollback/20270102120000_research_spending.down.sql", import.meta.url)), up = await Deno.readTextFile(new URL("../../supabase/migrations-held/20270102120000_research_spending.sql", import.meta.url)), left = (q: typeof sql) => q`select (select count(*) from pg_class where relname like 'research_purchases%' or relname = 'research_spend_limits' or relname = 'credit_transactions_one_search_attempt') + (select count(*) from pg_proc where proname ~ '^research_(purchase|spend|month|credit|alexandria)') n`;
  const ws = await space(), id = await buy(ask(ws)); let refused = false; await sql.begin(async (tx) => { await tx.unsafe(down); }).catch((e) => { refused = /unsettled/.test(String(e)); }); assert(refused); await meter().settle(id, "charged", 0.01);
  class Back extends Error {} await sql.begin(async (tx) => { await tx`update public.research_purchases set state = 'released', actual_usd = null where state in ('reserved', 'uncertain')`; await tx.unsafe(down); same(Number((await left(tx as unknown as typeof sql))[0].n), 0); await tx.unsafe(up); assert(Number((await left(tx as unknown as typeof sql))[0].n) > 0); throw new Back(); }).catch((e) => { if (!(e instanceof Back)) throw e; });
  assert(isId(await buy(ask(ws, { question: { source: "x", text: uuid(), size: 1 } }))));
} });
