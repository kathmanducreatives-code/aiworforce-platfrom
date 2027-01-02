// THE SHARED EVIDENCE STORE (20270101120000_research_evidence.sql, HELD).
// Real Postgres, PostgREST and row security; the product's own store client and research run.
import { assert, assertEquals as same, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { seedWorkspace, sql, uuid } from "./lib/harness.ts";
import { as, join, opts, person } from "./lib/brainMemory.ts";
import { assertion, type Draft, hostedEvidence } from "../../supabase/functions/_shared/research/evidence.ts";
import { request, setup } from "../edge-functions/_shared/research/world.ts";

const db = await as("service_role"), store = hostedEvidence(db as unknown as Parameters<typeof hostedEvidence>[0]), now = () => new Date();
const draft = (ws: string, o: Partial<Draft> = {}): Draft => ({ workspace_id: ws, subjects: ["site:norvik.example|norvik"], claim: "development", value: { title: "a plant" }, status: "claimed", basis: "report", why: "t", provider: "the publishers", url: "https://news.example/a", published_on: "2026-12-01", source: "firecrawl/company_news", purchase: "p1", retrieved_at: new Date().toISOString(), licence: "public_source", purpose: "customer", keep_days: 30, ...o });
const K = ["site:norvik.example|norvik"], count = async (ws: string) => Number((await sql`select count(*) n from public.research_evidence where workspace_id = ${ws}`)[0].n);

Deno.test({ name: "RE1: written once, read only in its own workspace, and a repeat is an update", ...opts, fn: async () => {
  const ws = await seedWorkspace(), other = await seedWorkspace(), a = await assertion(draft(ws)); await store.write([a, a]); await store.write([await assertion(draft(ws, { subjects: [K[0], "linkedin:norvik"], why: "again" }))]);
  const r = await store.read(ws, ["linkedin:norvik"], now()); same([r.length, r[0].why, r[0].subjects.sort(), await count(ws)], [1, "again", ["linkedin:norvik", K[0]], 1]); same(r[0].value, { title: "a plant" });
  same(await store.read(other, K, now()), []); same(await store.read(ws, ["name:somebody@"], now()), []); same(await store.read(ws, [], now()), []);
  await store.write([await assertion(draft(ws, { retrieved_at: new Date(Date.now() - 86_400_000).toISOString(), why: "older" }))]); same((await store.read(ws, K, now()))[0].why, "again", "an older look does not replace a newer one");
} });

Deno.test({ name: "RE2: expired rows are not returned and can be deleted", ...opts, fn: async () => {
  const ws = await seedWorkspace(); await store.write([await assertion(draft(ws)), await assertion(draft(ws, { url: "https://news.example/old", retrieved_at: new Date(Date.now() - 40 * 86_400_000).toISOString() }))]);
  same([(await store.read(ws, K, now())).length, await count(ws)], [1, 2]); same(await store.purge(ws, { expired: now() }), 1); same(await count(ws), 1);
} });

Deno.test({ name: "RE3: a person's dispute needs a member who may edit and a reason, and survives a new fetch", ...opts, fn: async () => {
  const ws = await seedWorkspace(), p = await person(), viewer = await person(), outsider = await person(), a = await assertion(draft(ws)); await join(ws, p, "editor"); await join(ws, viewer, "viewer"); await store.write([a]);
  await assertRejects(() => store.dispute(ws, a.id, viewer.id, "wrong company", now())); await assertRejects(() => store.dispute(ws, a.id, outsider.id, "wrong company", now())); await assertRejects(() => store.dispute(ws, a.id, p.id, " x ", now()));
  same(await store.dispute(ws, a.id, p.id, "wrong company", now()), true); same(await store.read(ws, K, now()), []); await store.write([await assertion(draft(ws))]); same(await store.read(ws, K, now()), []); same(await count(ws), 1, "kept as history");
} });

Deno.test({ name: "RE4: deleting takes exactly what is named, in one workspace", ...opts, fn: async () => {
  for (const what of [{ subject: K[0] }, { purchase: "p1" }, { provider: "the publishers" }]) {
    const ws = await seedWorkspace(), other = await seedWorkspace(); await store.write([await assertion(draft(ws)), await assertion(draft(other)), await assertion(draft(ws, { subjects: ["site:else.example|else"], purchase: "p2", provider: "somebody" }))]);
    same([await store.purge(ws, what), await count(ws), await count(other)], [1, 1, 1], JSON.stringify(what));
  }
  const ws = await seedWorkspace(); await store.write([await assertion(draft(ws))]); const { data } = await db.rpc("research_evidence_purge", { p_workspace: null, p_subject: K[0] }); same([data, await count(ws)], [0, 1], "a company is never deleted across all workspaces");
} });

Deno.test({ name: "RE5: members read current rows of their own workspace; nobody but the server writes", ...opts, fn: async () => {
  const ws = await seedWorkspace(), p = await person(), stranger = await person(); await join(ws, p, "member");
  await store.write([await assertion(draft(ws)), await assertion(draft(ws, { claim: "asked", value: { source: "s", ask: "the question" }, status: "verified", url: null })), await assertion(draft(ws, { url: "https://news.example/t", licence: "unconfirmed", purpose: "our_testing" }))]);
  const me = await as("authenticated", p.id), you = await as("authenticated", stranger.id), anon = await as("anon"), cols = "id, claim, value, status, url";
  same((await me.from("research_evidence").select(cols)).data?.map((r: { claim: string }) => r.claim), ["development"], "not the questions, and nothing with unconfirmed terms"); same((await you.from("research_evidence").select(cols)).data, []); assert((await anon.from("research_evidence").select(cols)).error);
  for (const c of ["purchase", "disputed_by", "dispute_reason", "licence"]) assert((await me.from("research_evidence").select(c)).error, c);
  assert((await me.from("research_evidence").insert({ workspace_id: ws, id: "a".repeat(40) })).error); assert((await me.from("research_evidence").update({ status: "verified" }).eq("workspace_id", ws)).error); assert((await me.from("research_evidence").delete().eq("workspace_id", ws)).error); assert((await db.from("research_evidence").insert({ workspace_id: ws })).error, "the server writes only through the function");
  for (const [fn, args] of [["research_evidence_read", { p_workspace: ws, p_subjects: K }], ["research_evidence_write", { p_rows: [] }], ["research_evidence_dispute", { p_workspace: ws, p_id: "x", p_actor: p.id, p_reason: "a reason" }], ["research_evidence_purge", { p_workspace: ws }]] as const) for (const c of [me, anon]) assert((await c.rpc(fn, args)).error, fn);
} });

Deno.test({ name: "RE6: the database refuses a provider's 'verified', wrong licences, endless keeping and oversized rows, and then writes nothing", ...opts, fn: async () => {
  const ws = await seedWorkspace(), good = await assertion(draft(ws)), bad = async (o: object) => { const { error } = await db.rpc("research_evidence_write", { p_rows: [good, { ...good, id: uuid().replaceAll("-", "") + "00000000", ...o }] }); assert(error, JSON.stringify(o).slice(0, 80)); };
  await bad({ status: "verified", basis: "provider" }); await bad({ status: "verified", basis: "record_site" }); await bad({ licence: "internal_only" }); await bad({ licence: "unconfirmed" }); await bad({ expires_at: "2099-01-01T00:00:00Z" }); await bad({ url: "javascript:alert(1)" }); await bad({ value: "x".repeat(40_000) }); await bad({ claim: "fits" }); await bad({ id: "short" }); await bad({ subjects: [] }); await bad({ workspace_id: uuid() });
  same(await count(ws), 0, "all rows or none"); await assertRejects(() => store.write(Array.from({ length: 501 }, () => good)));
} });

Deno.test({ name: "RE7: a whole run on the real store: the second agent pays nothing, another workspace sees nothing", ...opts, fn: async () => {
  const ws = await seedWorkspace(), other = await seedWorkspace(), sources = ["apify/company_record", "firecrawl/company_page"], list = `${ws},${other}`;
  const t = setup({ records: [{ name: "Norvik Pumps Inc", slug: "norvik", site: "norvikpumps.com", hq: ["Dayton", "United States"], people: [51, 200], industry: "Machinery" }], pages: { "norvikpumps.com": { site: "Norvik Pumps", title: "Norvik Pumps", text: "We build pumps for manufacturers.\nNorvik Pumps Inc, Dayton, OH 45402", links: ["https://www.linkedin.com/company/norvik"] } } }, { sources, env: { SHARED_RESEARCH_WORKSPACES: list, SHARED_RESEARCH_TESTING_WORKSPACES: list } });
  const run = (w: string, agent: "atlas" | "orion") => t.run(request("qualify_company", { kind: "company", name: "Norvik Pumps", place: "Dayton" }, { workspace_id: w, agent }), { store, now: new Date() });
  const one = await run(ws, "atlas"), sent = t.sent.length, two = await run(ws, "orion"); same([one.stop, one.identity!.site.status, two.spent_usd, t.sent.length, two.identity!.site, two.record?.size], ["answered", "verified", 0, sent, one.identity!.site, one.record?.size]); assert(one.spent_usd > 0);
  const three = await run(other, "atlas"); assert(three.spent_usd > 0);
} });

Deno.test({ name: "RE8: the rollback removes everything it added and nothing else", ...opts, fn: async () => {
  const down = await Deno.readTextFile(new URL("../../supabase/migrations-held/rollback/20270101120000_research_evidence.down.sql", import.meta.url)), up = await Deno.readTextFile(new URL("../../supabase/migrations-held/20270101120000_research_evidence.sql", import.meta.url));
  const left = async () => Number((await sql`select (select count(*) from pg_class where relname like 'research_evidence%') + (select count(*) from pg_proc where proname like 'research_evidence%') n`)[0].n), all = async () => (await sql`select count(*) n from pg_class where relnamespace = 'public'::regnamespace and relname not like 'research_evidence%'`)[0].n, before = await all();
  // Undone at the end: other files use the same database, with the later migrations on top.
  class Undo extends Error {} await sql.begin(async (tx) => { await tx.unsafe(down); same(Number((await tx`select (select count(*) from pg_class where relname like 'research_evidence%') + (select count(*) from pg_proc where proname like 'research_evidence%') n`)[0].n), 0); await tx.unsafe(up); throw new Undo(); }).catch((e) => { if (!(e instanceof Undo)) throw e; }); assert(await left() > 0); same(await all(), before);
} });
