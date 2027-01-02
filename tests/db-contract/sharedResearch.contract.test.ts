// SHARED RESEARCH THROUGH THE REAL ENDPOINT. Real Postgres, PostgREST, credit ledger, Brain loader, LISA writer and handler.
// Made up: the providers' answers. Every company is fictional and nothing leaves this machine.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { as, memoryWrite, opts, sql, team, type Person } from "./lib/brainMemory.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../../supabase/functions/_shared/companyBrainContextLoader.ts";
import { rpcSignalStore } from "../../supabase/functions/_shared/lisa/persistence.ts";
import { handleCollab, type AdminClient } from "../../supabase/functions/agent-collaboration/handler.ts";
import { loadFixture, replay } from "../edge-functions/_shared/lisa/lisaFixtures.ts";
import { setup, type World } from "../edge-functions/_shared/research/world.ts";

const NOW = new Date("2026-11-10T12:00:00Z");
const BRAIN = { schema_version: 2, company: { name: "Everest Industrial Automation", description: "Industrial automation for mid-sized plants" }, target_customer: { industries: ["Manufacturing"], geography: ["United States"], company_size: { min: 50, max: 500 } }, brand_voice: { tone: "Professional" }, goals: { primary: "Win US manufacturers expanding production capacity" } };
const tokens = new Map<string, string>(), tokenFor = (p: Person) => { const t = `h.${btoa(JSON.stringify({ session_id: p.session })).replace(/=+$/, "")}.s`; tokens.set(t, p.id); return t; };
const BASE: Record<string, string> = { AGENT_COLLAB_ENABLED: "true", LISA_V2_ENABLED: "true" }, SOURCES = "apify/company_record,firecrawl/company_page,firecrawl/second_source,firecrawl/find_website,firecrawl/topic_sources";
// The evidence store's expiry uses the database's clock, so stored rows are written with today's date.
const on = (ws: string, more: Record<string, string> = {}) => ({ ...BASE, SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: ws, SHARED_RESEARCH_TESTING_WORKSPACES: ws, SHARED_RESEARCH_SOURCES: SOURCES, SHARED_RESEARCH_MAX_USD_PER_RUN: "0.05", SHARED_RESEARCH_MAX_USD_PER_MONTH: "1", SHARED_RESEARCH_FIRECRAWL_API_KEY: "test", SHARED_RESEARCH_APIFY_API_TOKEN: "test", ...more });
const WORLD: World = { records: [{ name: "Northstar Manufacturing", slug: "northstar-mfg", site: "northstar-mfg.com", hq: ["Cleveland", "United States"], people: [201, 500], industry: "Industrial Machinery Manufacturing" }], pages: { "northstar-mfg.com": { site: "Northstar Manufacturing", title: "Northstar Manufacturing", text: "We build machine cells for manufacturers.\nNorthstar Manufacturing, Cleveland, OH 44101", links: ["https://www.linkedin.com/company/northstar-mfg"] } }, web: () => [1, 2, 3].map((n) => ({ url: `https://pub${n}.example/a`, title: `Plant automation ${n}`, text: "How plants plan automation." })) };
async function call(body: Record<string, unknown>, token: string, env: Record<string, string>, fetch?: (u: string, i: RequestInit) => Promise<Response>) {
  const res = await handleCollab(new Request("http://local/agent-collaboration", { method: "POST", headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), { env: (k) => env[k], admin: (await as("service_role")) as unknown as AdminClient, userIdFor: (t) => Promise.resolve(tokens.get(t) ?? null), now: () => NOW, ...(fetch ? { fetch } : { fetch: () => { throw new Error("nothing may be sent here"); } }) });
  return { status: res.status, body: await res.json() };
}
async function space(credits = 10) {
  const t = await team(BRAIN), svc = await as("service_role"), b = await loadCompanyBrainContext(svc as unknown as LoaderDb, t.ws, { skipMembershipCheck: true, now: NOW }); if (!b.ok) throw new Error(b.error);
  await replay(loadFixture("northstar_expansion"), { brain: b.context, store: rpcSignalStore(svc as never), workspace_id: t.ws }); const [s] = await sql`select id from public.signal_events where workspace_id = ${t.ws} limit 1`;
  await sql`insert into public.workspace_credit_balances (workspace_id, balance_credits) values (${t.ws}, ${credits}) on conflict (workspace_id) do update set balance_credits = excluded.balance_credits`;
  await sql`insert into public.research_spend_limits (workspace_id, monthly_usd) values (${t.ws}, 1)`;
  const world = setup(WORLD); return { ...t, signal: s.id as string, ow: tokenFor(t.owner), ed: tokenFor(t.editor), vw: tokenFor(t.viewer), world, fetch: world.fetch };
}
const credits = async (ws: string) => Number((await sql`select balance_credits b from public.workspace_credit_balances where workspace_id = ${ws}`)[0].b);
// The evidence expires by the real clock while the run uses the fixture's date: keep it readable for this test only.
const keepAlive = (ws: string) => sql`update public.research_evidence set retrieved_at = now(), expires_at = now() + interval '5 days' where workspace_id = ${ws}`;

Deno.test({ name: "SR1: off: 409, nothing sent, and propose works exactly as before", ...opts, fn: async () => {
  const e = await space(), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal };
  for (const env of [BASE, on(e.ws, { SHARED_RESEARCH_ENABLED: "" }), on(e.ws, { SHARED_RESEARCH_STOP: "1" }), on("11111111-1111-4111-8111-111111111111")]) for (const action of ["research_plan", "research_run"]) same((await call({ action, ...about, approval: "a".repeat(64) }, e.ed, env)).status, 409);
  const r = await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, BASE); same(r.body.results.map((x: { outcome: string }) => x.outcome), ["created", "created"]);
  const [h] = await sql`select payload from public.agent_handoffs where workspace_id = ${e.ws} and kind = 'atlas_research'`; assert(!("research" in h.payload)); same(await credits(e.ws), 10);
} });

Deno.test({ name: "SR2: plan (free) > approve exactly that > run > the next agents use it for nothing", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal };
  same((await call({ action: "research_plan", ...about }, e.vw, env)).status, 403, "a viewer cannot");
  const p = await call({ action: "research_plan", ...about }, e.ed, env); same([p.status, p.body.plan.at_most_usd, p.body.plan.first_requests[0].source, p.body.plan.results_for, e.world.sent.length, await credits(e.ws)], [200, 0.05, "firecrawl/company_page", "our_testing", 0, 10]);
  // Another limit, another agent, another Brain or no approval: not this question.
  for (const o of [{ approval: "b".repeat(64) }, { approval: p.body.plan.approval, max_usd: 0.04 }, { approval: p.body.plan.approval, agent: "lisa" }]) same((await call({ action: "research_run", ...about, ...o }, e.ed, env, e.fetch)).status, 409, JSON.stringify(o));
  same(e.world.sent.length, 0);
  const r = await call({ action: "research_run", ...about, approval: p.body.plan.approval }, e.ed, env, e.fetch); same([r.status, r.body.stop, r.body.note.company.site, r.body.note.company.site_status, r.body.note.fit.value, r.body.note.fit.provisional], [200, "nothing_worth_asking", "northstar-mfg.com", "supported", "unknown", "fits"]);
  // Not "answered": a second address is still stated. The company that was FOUND fits. Whether it is the one meant is open, so nobody is called a fit.
  same(r.body.missing, [{ fact: "site_proof", state: "found_but_not_settled", why: "another_address_is_stated_as_well" }]);
  // LISA's article came from the company's own site. That address is not dropped because a provider names another one.
  same([r.body.note.company.other_addresses_stated, r.body.note.next_step.includes("northstar.example")], [["northstar.example"], true]);
  assert(r.body.spent_usd > 0 && r.body.spent_usd <= 0.05); same([e.world.sent.map((x) => x.what), await credits(e.ws)], [["firecrawl/page", "firecrawl/page", "apify/company_record", "firecrawl/page", "firecrawl/search"], 7], "a page that could not be opened costs nothing, with or without www., and one last search for the address that is still open"); await keepAlive(e.ws);
  const sent = e.world.sent.length, again = await call({ action: "research_plan", ...about }, e.ed, env); same([again.body.plan.at_most_usd, again.body.plan.first_requests, again.body.plan.known.fit.value, again.body.plan.known.fit.provisional], [0, [], "unknown", "fits"]);
  // ORION's proposal carries what is not known and the evidence. The best guess at the address is in the note, with its status, and
  // never in the place where ATLAS reads the company's own address. Nothing is sent and nothing is approved.
  const q = await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, env); same([q.body.results.map((x: { outcome: string }) => x.outcome), e.world.sent.length], [["created", "created"], sent]);
  const [h] = await sql`select payload, status, evidence from public.agent_handoffs where workspace_id = ${e.ws} and kind = 'atlas_research'`; same([h.payload.company, h.payload.prefilled_mission.company_domain, h.payload.research.company.site, h.payload.research.company.site_status, h.payload.research.needs_approval_by, h.status], [{ name: "Northstar Manufacturing", domain: null, domain_verified: false }, null, "northstar-mfg.com", "supported", "a_person", "awaiting_review"]); assert(!h.payload.prefilled_mission.query.includes("northstar-mfg.com") && h.payload.prefilled_mission.query.includes("not proven which company")); assert(h.evidence.some((x: { ref: string }) => x.ref.startsWith("research_evidence:")));
  // The same signal proposed again, with or without research, is the same handoff.
  for (const v of [env, BASE]) same((await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, v)).body.results.map((x: { outcome: string }) => x.outcome), ["duplicate", "duplicate"]);
  assert((await call({ action: "board", workspace_id: e.ws }, e.vw, env)).body.board.items.length > 0);
} });

Deno.test({ name: "SR3: without credits nothing is sent; an unclear charge costs the credit and is not repeated", ...opts, fn: async () => {
  const poor = await space(0), env = on(poor.ws), ask = { workspace_id: poor.ws, agent: "atlas", signal_id: poor.signal }, a = (await call({ action: "research_plan", ...ask }, poor.ed, env)).body.plan.approval;
  const r = await call({ action: "research_run", ...ask, approval: a }, poor.ed, env, poor.fetch); same([r.body.stop, r.body.spent_usd, poor.world.sent.length], ["provider_stopped", 0, 0]);
  const e = await space(), v = on(e.ws), q = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal }, h = (await call({ action: "research_plan", ...q }, e.ed, v)).body.plan.approval; const urls: string[] = []; const broken = (u: string, i: RequestInit) => { urls.push(u + i.body); return Promise.resolve(new Response("?", { status: 502 })); };
  const x = await call({ action: "research_run", ...q, approval: h }, e.ed, v, broken); same([x.body.stop, urls.length, x.body.spent_usd, await credits(e.ws)], ["charge_unclear", 1, 0, 9]); assert(x.body.held_usd > 0);
  await call({ action: "research_run", ...q, approval: h }, e.ed, v, broken); await call({ action: "research_run", ...q, approval: h }, e.ed, v, broken); same(new Set(urls).size, urls.length, "no request is ever sent twice"); same(await credits(e.ws), 10 - urls.length);
} });

Deno.test({ name: "SR4: a person disputes a statement: no agent uses it again", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal }, a = (await call({ action: "research_plan", ...about }, e.ed, env)).body.plan.approval; await call({ action: "research_run", ...about, approval: a }, e.ed, env, e.fetch); await keepAlive(e.ws);
  const [row] = await sql`select id from public.research_evidence where workspace_id = ${e.ws} and claim = 'company_record'`, say = { action: "research_dispute", workspace_id: e.ws, evidence_id: row.id, reason: "This is another Northstar" };
  same((await call(say, e.vw, env)).status, 403); same((await call(say, e.ed, env)).body, { ok: true }); same((await call({ action: "research_plan", ...about }, e.ed, env)).body.plan.known.fit.value, "unknown");
} });

Deno.test({ name: "SR5: LYRA gets public sources about its own topics, never a company's record", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "lyra", terms: ["plant automation"] }, p = (await call({ action: "research_plan", ...about }, e.ed, env)).body.plan; assert(!p.sources.some((s: string) => s.startsWith("apify")));
  const r = await call({ action: "research_run", ...about, approval: p.approval }, e.ed, env, e.fetch); same([r.body.topics.length, r.body.note, e.world.sent.length], [3, null, 1]);
  for (const bad of [{ terms: [] }, { terms: ["a", "b"] }, { agent: "brain" }, { agent: "atlas", signal_id: "x" }, { max_usd: 50 }, { max_usd: -1 }]) same((await call({ action: "research_plan", ...about, ...bad }, e.ed, env)).status, 400, JSON.stringify(bad));
} });

Deno.test({ name: "SR6: an address that is only possibly theirs can stop a proposal and an approval, and never passes for theirs", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal };
  // The customer excluded the company at the address that only the company record will name. Nobody can know that yet.
  await memoryWrite(e.ws, e.owner, "set", { kind: "preference", category: "exclusions", fact_key: "exclusion.company:northstar-mfg", value_type: "object", value: { type: "company", value: "northstar-mfg.com" } });
  const first = await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, env); same(first.body.results.map((x: { outcome: string }) => x.outcome), ["created", "created"]);
  const [h] = await sql`select id, payload from public.agent_handoffs where workspace_id = ${e.ws} and kind = 'atlas_research'`; assert(!("research" in h.payload));
  const a = (await call({ action: "research_plan", ...about }, e.ed, env)).body.plan.approval, r = await call({ action: "research_run", ...about, approval: a }, e.ed, env, e.fetch); await keepAlive(e.ws);
  // Two addresses are stated, and the only company on file is the one that was ruled out. Nothing more is bought, and no address is picked.
  same([r.body.stop, r.body.note.company.site, r.body.note.company.site_status, r.body.note.fit.value, r.body.note.next_step], ["identity_unclear", null, "ambiguous", "unknown", "Ask a person which of these companies is meant."]);
  // The Brain did not change, and the proposal is older than the finding. Approving it would pass over what is known now.
  const no = await call({ action: "decide", workspace_id: e.ws, handoff_id: h.id, decision: "approve" }, e.ed, env); same([no.status, no.body.error], [409, "research_changed_not_recommended"]); assert(no.body.detail.includes("may be the company at northstar-mfg.com"), no.body.detail);
  const again = await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, env); same([again.status, again.body.blocked], [409, "excluded_by_brain"]);
  // Saying no stays possible.
  same((await call({ action: "decide", workspace_id: e.ws, handoff_id: h.id, decision: "reject" }, e.ed, env)).body.ok, true);
} });

Deno.test({ name: "SR7: a proposal from before the research never carries its unproven address into the mission", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal }, at = (action: string, v: Record<string, string> = env) => call({ action, workspace_id: e.ws, handoff_id: id }, e.ed, v);
  // Proposed without research: the address the news came from is taken as theirs, as always.
  await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal }, e.ed, BASE); const [h] = await sql`select id, payload from public.agent_handoffs where workspace_id = ${e.ws} and kind = 'atlas_research'`, id = h.id as string, was = JSON.stringify(h.payload); same(h.payload.company.domain, "northstar.example");
  // Research names a second address, so neither is proven. Then a person approves the older proposal.
  const a = (await call({ action: "research_plan", ...about }, e.ed, env)).body.plan.approval, r = await call({ action: "research_run", ...about, approval: a }, e.ed, env, e.fetch); same(r.body.note.company.site_status, "supported"); await keepAlive(e.ws);
  same((await call({ action: "decide", workspace_id: e.ws, handoff_id: id, decision: "approve" }, e.ed, env)).body.ok, true);
  const plan = await at("atlas_plan"), launch = await at("atlas_launch"); same([launch.body.ok, launch.body.launch.company_domain, plan.body.plan.company_domain, plan.body.request.company], [true, null, null, { name: "Northstar Manufacturing", domain: null, domain_verified: false }]);
  for (const text of [launch.body.launch.message, plan.body.plan.query]) assert(!text.includes("northstar.example") && !text.includes("northstar-mfg.com") && text.includes("not proven which company"), text);
  // A lead of another company that was saved in the meantime is not its result.
  const [other] = await sql`insert into public.accounts (workspace_id, name, domain) values (${e.ws}, 'Halden Valves', 'northstar.example') returning id`; await sql`insert into public.lead_candidates (workspace_id, account_id, status, created_at) values (${e.ws}, ${other.id}, 'rejected', now() + interval '1 day')`; const sync = await at("atlas_sync"); same([sync.body.synced, sync.body.reason], [false, "no_saved_result_yet"]);
  // What was approved stays as it was stored. Without research everything is as before.
  const [after] = await sql`select payload from public.agent_handoffs where id = ${id}`; same(JSON.stringify(after.payload), was); same((await at("atlas_launch", BASE)).body.launch.company_domain, "northstar.example");
  // Ruled out after the approval, under an address that research named: the mission does not start.
  await memoryWrite(e.ws, e.owner, "set", { kind: "preference", category: "exclusions", fact_key: "exclusion.company:northstar-mfg", value_type: "object", value: { type: "company", value: "northstar-mfg.com" } });
  const no = await at("atlas_launch"); same([no.status, no.body.error], [409, "research_changed_not_recommended"]); assert(no.body.detail.includes("may be the company at northstar-mfg.com"));
} });

Deno.test({ name: "SR8: a teammate's no to the company at a possible address holds the proposal back", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), about = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal }, a = (await call({ action: "research_plan", ...about }, e.ed, env)).body.plan.approval; await call({ action: "research_run", ...about, approval: a }, e.ed, env, e.fetch); await keepAlive(e.ws);
  await sql`insert into public.brain_decision_events (workspace_id, subject_kind, subject_ref, outcome, decided_by, decided_at, source_surface, idempotency_key) values (${e.ws}, 'recommendation', 'northstar-mfg.com', 'rejected', ${e.owner.id}, now(), 'orion_card', ${crypto.randomUUID()})`;
  const r = (await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal, kinds: ["atlas_research"] }, e.ed, env)).body.results[0]; same([r.outcome, r.id], ["rejected_account", null]); assert(r.detail.includes("it may be the company at northstar-mfg.com"), r.detail);
} });

Deno.test({ name: "SR9: a signal that no longer stands starts no mission, even when the handoff was approved before", ...opts, fn: async () => {
  const e = await space(), launch = (env: Record<string, string>) => call({ action: "atlas_launch", workspace_id: e.ws, handoff_id: id }, e.ed, env);
  await call({ action: "propose", workspace_id: e.ws, signal_id: e.signal, kinds: ["atlas_research"] }, e.ed, BASE); const [h] = await sql`select id from public.agent_handoffs where workspace_id = ${e.ws} and kind = 'atlas_research'`, id = h.id as string;
  same((await call({ action: "decide", workspace_id: e.ws, handoff_id: id, decision: "approve" }, e.ed, BASE)).body.ok, true); same((await launch(BASE)).body.ok, true);
  for (const [change, back, reason] of [[sql`update public.signal_events set lifecycle_status = 'retracted' where id = ${e.signal}`, sql`update public.signal_events set lifecycle_status = 'active' where id = ${e.signal}`, "signal_retracted"], [sql`update public.signal_events set expires_at = now() - interval '1 minute' where id = ${e.signal}`, sql`update public.signal_events set expires_at = null where id = ${e.signal}`, "signal_expired"]] as const) {
    await change; for (const env of [BASE, on(e.ws)]) { const r = await launch(env); same([r.status, r.body.error, r.body.reason, r.body.status, "launch" in r.body], [409, "signal_no_longer_current", reason, "approved", false]); }
    await back; same((await launch(BASE)).body.ok, true);
  }
  // Not able to check is not "fine".
  const real = (await as("service_role")) as unknown as AdminClient, broken = new Proxy(real, { get: (t, k) => k === "rpc" ? (n: string, a: never) => n === "agent_handoff_signal_problem" ? Promise.resolve({ data: null, error: { message: "timeout" } }) : (t as unknown as { rpc: (n: string, a: never) => unknown }).rpc(n, a) : Reflect.get(t, k).bind?.(t) ?? Reflect.get(t, k) });
  const res = await handleCollab(new Request("http://local/agent-collaboration", { method: "POST", headers: { Authorization: `Bearer ${e.ed}` }, body: JSON.stringify({ action: "atlas_launch", workspace_id: e.ws, handoff_id: id }) }), { env: (k) => BASE[k], admin: broken, userIdFor: (t) => Promise.resolve(tokens.get(t) ?? null), now: () => NOW }); same([res.status, (await res.json()).error], [409, "signal_check_failed"]);
} });

Deno.test({ name: "SR10: an unclear charge is counted, blocks its question, and only an owner or admin settles it, also while research is off", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws), q = { workspace_id: e.ws, agent: "atlas", signal_id: e.signal }, view = { action: "research_spending", workspace_id: e.ws }, broken = () => Promise.resolve(new Response("?", { status: 502 }));
  const a = (await call({ action: "research_plan", ...q }, e.ed, env)).body.plan.approval, r = await call({ action: "research_run", ...q, approval: a }, e.ed, env, broken); same(r.body.stop, "charge_unclear");
  for (const t of [e.ed, e.vw]) same((await call(view, t, env)).status, 403);
  const s = (await call(view, e.ow, BASE)).body.spending; same([s.limit_usd, s.unclear.length, s.counted_usd === s.unclear[0].held_usd, s.unclear[0].agent], [0, 1, true, "atlas"], "without the monthly switch the limit is zero, and what is open stays visible");
  same((await call(view, e.ow, env)).body.spending.limit_usd, 1);
  const settle = { action: "research_resolve", workspace_id: e.ws, purchase_id: s.unclear[0].id, usd: 0, note: "Not on the provider's bill" };
  for (const bad of [{ usd: -1 }, { usd: "0" }, { note: "" }, { purchase_id: "x" }]) same((await call({ ...settle, ...bad }, e.ow, env)).status, 400, JSON.stringify(bad));
  same((await call(settle, e.ed, env)).status, 403); const other = await space(); same((await call({ ...settle, workspace_id: other.ws }, other.ow, env)).body.ok, false, "another workspace's charge");
  same((await call(settle, e.ow, BASE)).body, { ok: true }); same((await call(settle, e.ow, BASE)).body.ok, false, "once");
  const after = (await call(view, e.ow, env)).body.spending; same([after.counted_usd, after.unclear], [0, []]);
  // Nothing was charged, so the question is open again: as a new request.
  const b = (await call({ action: "research_plan", ...q }, e.ed, env)).body.plan.approval, n = e.world.sent.length; await call({ action: "research_run", ...q, approval: b }, e.ed, env, e.fetch); assert(e.world.sent.length > n);
} });

Deno.test({ name: "SR11: LYRA: suggested questions > plan > approval > sources with a stored id; asked again only when a person says so", ...opts, fn: async () => {
  const e = await space(), env = on(e.ws);
  const ideas = (await call({ action: "research_questions", workspace_id: e.ws }, e.vw, BASE)).body; same([ideas.ok, ideas.off, Array.isArray(ideas.questions)], [true, "disabled", true]); same(JSON.stringify(ideas).includes("Everest"), false, "never the customer's own name");
  const about = { workspace_id: e.ws, agent: "lyra", terms: ["plant automation"] }, plan = async (more = {}) => (await call({ action: "research_plan", ...about, ...more }, e.ed, env)).body.plan, p = await plan();
  const r = await call({ action: "research_run", ...about, approval: p.approval }, e.ed, env, e.fetch); same(r.body.topics.length, 3); const ids = r.body.topics.map((t: { evidence_id: string }) => t.evidence_id);
  const rows = await sql`select id from public.research_evidence where workspace_id = ${e.ws} and id = any(${ids})`; same([new Set(ids).size, rows.length], [3, 3], "each points to what was stored");
  await keepAlive(e.ws); const second = await plan(); same([second.at_most_usd, second.first_requests], [0, []], "known: nothing to buy");
  // "Again" is another question to approve.
  const again = await plan({ again: true }); assert(again.approval !== second.approval); same((await call({ action: "research_run", ...about, approval: second.approval, again: true }, e.ed, env, e.fetch)).status, 409); same((await call({ action: "research_plan", ...about, again: "yes" }, e.ed, env)).status, 400);
} });
