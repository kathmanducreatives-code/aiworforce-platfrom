// ALEXANDRIA PROVIDER ADAPTER: off by default, decided by code, bought once, never "free" when unclear.
// Every answer is invented. No network.
import { POSTING_WINDOW_DAYS } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import { assert, assertEquals, assertNotEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { byId, CATALOGUE, providerOf } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";
import { sendAlexandria } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/client.ts";
import { type AlexandriaConfig, purposeFor, readAlexandriaConfig } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/config.ts";
import { acceptable, compareContract, DISPUTED_UNIT, nextPage, pilots, SENT } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/contract.ts";
import { memoryPurchases } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/ledger.ts";
import { choose, type Need, type Plan, planLookups } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/plan.ts";
import { type Approval, type CallRequest, check, questionHash, readResponse } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/policy.ts";
import { type Deps, type LookupResult, recoverPurchase, runLookups, withoutPeople, withoutRepeats, translate } from "../../../../supabase/functions/_shared/discoveryProviders/alexandria/service.ts";
import type { Observation } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { readFlags } from "../../../../supabase/functions/_shared/discoveryProviders/flags.ts";
import { planDiscovery } from "../../../../supabase/functions/_shared/discoveryProviders/routing.ts";
import { PROVIDER_IDS } from "../../../../supabase/functions/_shared/discoveryProviders/types.ts";
import { researchService } from "../../../../supabase/functions/_shared/research/service.ts";

const WS = "00000000-0000-4000-8000-0000000000aa", OTHER = "00000000-0000-4000-8000-0000000000bb", M = "m1", T0 = new Date("2026-12-30T10:00:00Z");
const everyone = new Set(pilots().map((c) => providerOf(c.id)));
const ON: AlexandriaConfig = { enabled: true, workspaces: new Set([WS, OTHER]), testingWorkspaces: new Set([WS, OTHER]), monthlyCredits: 100, termsAccepted: everyone, customerUseConfirmed: new Set(), apiKey: "test-key" };
const answer = (data: unknown, creditsCost: number) => ({ success: true, data: { alexandria: [{ creditsCost, data }], creditsCost } });
const NEWS: Need = { need: "company_events", domain: "acme.example" };
const FOUND = { data: [{ id: "1", attributes: {} }] };

interface Sent { id: string; body: { alexandria: { provider: string; capability: string; options: Record<string, unknown> } } }
function world(reply: (s: Sent, n: number) => { status: number; body: unknown } | "timeout", o: { config?: Partial<AlexandriaConfig>; limit?: number; now?: () => Date } = {}) {
  const sent: Sent[] = [], ledger = memoryPurchases({ [WS]: o.limit ?? 100, [OTHER]: o.limit ?? 100 }, o.now ?? (() => T0));
  const fetch = (url: string, init: { headers: Record<string, string>; body?: string }) => {
    assertEquals(url, "https://api.firecrawl.dev/v2/scrape");
    assertEquals(init.headers.authorization, "Bearer test-key");
    const s = { id: init.headers["x-request-id"], body: JSON.parse(init.body!) };
    sent.push(s);
    const r = reply(s, sent.length);
    return r === "timeout" ? Promise.reject(new DOMException("x", "AbortError")) : Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
  };
  const deps: Deps = { config: { ...ON, ...o.config }, ledger, fetch, now: o.now ?? (() => T0) };
  return { sent, ledger, deps };
}
const approve = (p: Plan, x: Partial<Approval> = {}): Approval => ({ workspaceId: WS, missionId: M, planHash: p.planHash, capabilities: p.capabilities, maxCredits: p.maxCredits, contactAuthorization: false, approvedBy: "u1", approvedAt: T0.toISOString(), ...x });
const scope = { workspaceId: WS, missionId: M };
const go = async (w: ReturnType<typeof world>, needs: Need[], x: Partial<Approval> = {}, agent: "lisa" | "atlas" | "lyra" = "lisa") => { const p = await planLookups(agent, needs); return await runLookups(p, approve(p, x), { workspaceId: x.workspaceId ?? WS, missionId: x.missionId ?? M }, {}, w.deps); };

Deno.test("off by default: no setting, an empty one or a malformed one allows nothing", async () => {
  const off = readAlexandriaConfig(() => undefined);
  assertEquals([off.enabled, off.workspaces.size, off.monthlyCredits, off.termsAccepted.size, off.customerUseConfirmed.size, off.apiKey], [false, 0, 0, 0, 0, null]);
  for (const v of ["1", "yes", "on", "", "TRUE-ish"]) assertEquals(readAlexandriaConfig((k) => k === "ALEXANDRIA_ENABLED" ? v : undefined).enabled, false, v);
  for (const v of ["-5", "1e6", "unlimited", "12.5", " ", "99999999"]) assertEquals(readAlexandriaConfig((k) => k === "ALEXANDRIA_MONTHLY_CREDITS" ? v : undefined).monthlyCredits, 0, v);
  // The shared Firecrawl key is never borrowed.
  assertEquals(readAlexandriaConfig((k) => k === "FIRECRAWL_API_KEY" ? "shared" : undefined).apiKey, null);
  const w = world(() => { throw new Error("nothing may be sent"); }, { config: off });
  assertEquals((await go(w, [NEWS, { need: "company_website", name: "Acme" }])).map((r) => r.status), ["disabled", "stopped"]);
  assertEquals([w.sent.length, w.ledger.rows.length], [0, 0]);
});

Deno.test("off by default: only the switched-off shared research reaches the module, one function reaches that, and one file only can send", async () => {
  const root = new URL("../../../../supabase/functions/", import.meta.url), callers: string[] = [], research: string[] = [], senders: string[] = [];
  const walk = async (dir: URL, at = ""): Promise<void> => {
    for await (const e of Deno.readDir(dir)) {
      if (e.isDirectory) { await walk(new URL(`${e.name}/`, dir), `${at}${e.name}/`); continue; }
      if (!e.name.endsWith(".ts")) continue;
      const text = await Deno.readTextFile(new URL(e.name, dir));
      if (!at.includes("discoveryProviders/alexandria/") && /from "[^"]*(alexandria\/|alexandriaMap)/.test(text)) callers.push(at + e.name);
      if (!at.startsWith("_shared/research/") && /from "[^"]*_shared\/research\/|from "\.\.?\/(\.\.\/)*research\//.test(text)) research.push(at + e.name);
      if (/alexandria:\s*\{/.test(text) && /\/v2\/scrape/.test(text)) senders.push(at + e.name);
    }
  };
  await walk(root);
  assertEquals(callers.filter((f) => !f.startsWith("_shared/research/")), [], "wiring it in anywhere else needs its own approval and tests");
  assertEquals(research, ["agent-collaboration/handler.ts"], "another way into shared research needs its own approval and tests");
  // With nothing set, that one way in is closed for every workspace.
  assertEquals(researchService({ env: () => undefined, db: null, brain: null, now: T0 }).off(WS), "disabled");
  assertEquals(senders, ["_shared/discoveryProviders/alexandria/client.ts"]);
});

Deno.test("the discovery search never sees it: not listed, not enabled, not selectable", () => {
  assert(!PROVIDER_IDS.includes("alexandria"));
  const all = readFlags(() => "true");
  assertEquals([all.provider.alexandria, all.commercialTerms.alexandria], [false, false]);
  const p = planDiscovery({ requirements: { hard: [], roles: [], limit: 5 } as never, connections: [{ provider: "alexandria", connected: true, enabled: true, commercialTermsConfirmed: true, remainingCredits: 999, recentFailures: 0, restrictions: [] }], selection: ["alexandria"] });
  assertEquals(p.steps.length, 0);
});

Deno.test("policy: each rule refuses on its own", () => {
  const cfg = (x: Partial<AlexandriaConfig>) => ({ ...ON, ...x }), id = "predictleads/companies/news-events";
  const r: CallRequest = { workspaceId: WS, missionId: M, planHash: "h", agent: "lisa", capability: id, options: {} };
  const a: Approval = { workspaceId: WS, missionId: M, planHash: "h", capabilities: CATALOGUE.map((c) => c.id), maxCredits: 99, contactAuthorization: true, approvedBy: "u", approvedAt: "x" };
  const TREND = "firecrawl-trends/trends/related_queries", customer = { testingWorkspaces: new Set<string>() };
  const cases: [Partial<CallRequest>, Approval | null, Partial<AlexandriaConfig>, string | null][] = [
    [{}, a, {}, null],
    [{}, a, { enabled: false }, "disabled"],
    [{}, a, { workspaces: new Set() }, "workspace_not_allowed"],
    [{ capability: "someone/new-tool" }, a, {}, "not_reviewed"],
    ...["firecrawl/terms/accept", "fullenrich/contacts/work-email", "apollo/companies/bulk-enrich", "theirstack/jobs/search", "leadocean/contact/work-email", "harvestapi/linkedin/company-posts"].map((capability) => [{ capability }, a, {}, "refused_capability"] as [Partial<CallRequest>, Approval, Partial<AlexandriaConfig>, string]),
    [{ agent: "orion" }, a, {}, "agent_not_allowed"],
    [{ agent: "lyra", capability: TREND }, a, { ...customer, customerUseConfirmed: everyone }, "product_use_not_allowed"],
    [{ agent: "lyra", capability: TREND }, a, {}, null],
    [{}, a, customer, "customer_use_not_confirmed"],
    [{}, a, { ...customer, customerUseConfirmed: new Set(["predictleads"]) }, null],
    [{}, a, { termsAccepted: new Set() }, "terms_not_accepted"],
    [{}, null, {}, "no_approval"],
    [{ workspaceId: OTHER }, a, {}, "no_approval"],
    [{ missionId: "m2" }, a, {}, "no_approval"],
    [{}, { ...a, approvedBy: "" }, {}, "no_approval"],
    [{ planHash: "edited" }, a, {}, "plan_changed"],
    [{}, { ...a, capabilities: [] }, {}, "capability_not_approved"],
    [{ quotedCredits: 11 }, a, {}, "price_changed"],
    [{ quotedCredits: 10 }, a, {}, null],
    // A per-record tool must carry its limit in the request itself: without one, Hirebase returns 10 and bills 40.
    [{ capability: "hirebase/jobs/search" }, a, {}, "record_limit_missing"],
    [{ capability: "hirebase/jobs/search", options: { limit: 11 } }, a, {}, "record_limit_missing"],
    [{ capability: "hirebase/jobs/search", options: { limit: 2 } }, a, {}, null],
  ];
  for (const [x, ap, c, want] of cases) assertEquals(check({ ...r, ...x }, ap, cfg(c)), want, JSON.stringify([x, want]));
  assertEquals([purposeFor(ON, WS), purposeFor(cfg(customer), WS)], ["our_testing", "customer"]);
});

Deno.test("selection: a need always gives the same reviewed tool, and only options that tool documents", async () => {
  const D = "acme.example", needs: [Need, string][] = [
    [{ need: "company_website", name: "Acme" }, "companyenrich/companies/autocomplete"],
    [{ ...NEWS, since: "2026-10-01" } as Need, "predictleads/companies/news-events"],
    [{ need: "company_openings", domain: D }, "predictleads/companies/job-openings"],
    [{ need: "company_openings", domain: D, board: { system: "greenhouse", slug: "acme", confirmed: true } }, "greenhouse-io/jobs/jobs"],
    [{ need: "company_openings", domain: D, board: { system: "ashby", slug: "acme", confirmed: true } }, "ashbyhq-com/jobs/jobs"],
    [{ need: "company_openings", domain: D, board: { system: "lever", slug: "acme", confirmed: true } }, "lever-co/jobs/postings"],
    [{ need: "company_openings", domain: D, board: { system: "workable", slug: "acme", confirmed: true } }, "workable/jobs/employer_jobs"],
    // A guessed board is not used.
    [{ need: "company_openings", domain: D, board: { system: "lever", slug: "acme", confirmed: false } }, "predictleads/companies/job-openings"],
    [{ need: "companies_hiring", titles: ["Buyer"], country: "United States", days: 30, limit: 2 }, "hirebase/jobs/search"],
    [{ need: "funding_filing", name: 'Acme "Labs"' }, "sec-gov/filings/form_d_search"],
    [{ need: "filing_detail", accession: "0001234567-26-000001" }, "sec-gov/filings/form_d"],
    [{ need: "search_interest", terms: ["pallets"], geo: "US" }, "firecrawl-trends/trends/interest_over_time"],
    [{ need: "related_searches", term: "pallets", geo: "US" }, "firecrawl-trends/trends/related_queries"],
  ];
  const used = new Set<string>();
  for (const [n, id] of needs) {
    const c = choose(n)!;
    assertEquals(c.capability, id); used.add(id);
    assertEquals(byId(id)!.decision, "pilot");
    for (const o of Object.keys(c.options)) assert(SENT[id].includes(o), `${id} ${o}`);
  }
  assertEquals([...used].sort(), pilots().map((c) => c.id).sort(), "every pilot tool answers a need");
  for (const bad of [{ need: "company_events", domain: "https://acme.example/x" }, { need: "company_events", domain: "localhost" }, { need: "company_website", name: " " }, { need: "filing_detail", accession: "1" }, { need: "companies_hiring", titles: [], limit: 2 }, { need: "related_searches", term: "a,b" }, { need: "run_anything", capability: "x/y" }]) assertEquals(choose(bad as never), null, JSON.stringify(bad));
  const a = await planLookups("lisa", [NEWS, NEWS, { need: "companies_hiring", titles: ["Buyer"], limit: 2 }]), b = await planLookups("lisa", [NEWS, { need: "companies_hiring", titles: ["Buyer"], limit: 2 }]);
  assertEquals([a.planHash, a.maxCredits, a.steps.length], [b.planHash, 18, 2]);
  assertNotEquals((await planLookups("lisa", [NEWS, { need: "companies_hiring", titles: ["Buyer"], limit: 3 }])).planHash, a.planHash);
  assertNotEquals((await planLookups("atlas", [NEWS, { need: "companies_hiring", titles: ["Buyer"], limit: 2 }])).planHash, a.planHash);
  assertEquals((await planLookups("lyra", [NEWS])).skipped, [{ need: "company_events", reason: "agent_not_allowed" }]);
  assertEquals((await planLookups("lisa", [{ need: "companies_hiring", titles: ["Buyer"], limit: 50 }])).skipped[0].reason, "invalid_input");
  const many = await planLookups("lisa", Array.from({ length: 14 }, (_, i) => ({ need: "company_events" as const, domain: `c${i}.example` })));
  assertEquals([many.steps.length, many.skipped.length], [12, 2]);
});

Deno.test("an edited plan does not run on the old approval", async () => {
  const w = world(() => ({ status: 200, body: answer(FOUND, 10) })), p = await planLookups("lisa", [NEWS]);
  const edited = { ...p, steps: [{ ...p.steps[0], options: { company_id_or_domain: "other.example", limit: 100 } }] };
  assertEquals((await runLookups(edited, approve(p), scope, {}, w.deps))[0].status, "plan_changed");
  assertEquals(w.sent.length, 0);
});

Deno.test("bought once per workspace: any agent or mission reuses it, another customer does not", async () => {
  const w = world(() => ({ status: 200, body: answer(FOUND, 10) }));
  const first = (await go(w, [NEWS]))[0], again = (await go(w, [NEWS], { missionId: "m2" }, "atlas"))[0];
  assertEquals([first.status, first.credits, first.reused, again.status, again.credits, again.reused], ["found", 10, false, "found", 0, true]);
  assertEquals(again.provenance?.requestId, first.provenance?.requestId);
  assertEquals([first.provenance?.licence, first.provenance?.purpose, first.provenance?.deleteBy], ["allowed", "our_testing", "2027-01-06T10:00:00.000Z"]);
  assertEquals((await go(w, [NEWS], { workspaceId: OTHER }))[0].reused, false);
  assertEquals(w.sent.length, 2);
  // The id goes to Firecrawl. It must fit their format and say nothing about the customer.
  for (const s of w.sent) assert(/^alx_[0-9a-f-]{36}$/.test(s.id) && !JSON.stringify(s.body).includes(WS));
  const q = { workspaceId: WS, capability: "x/y", options: { a: "Acme ", b: [1] } };
  assertEquals(await questionHash(q), await questionHash({ ...q, options: { b: [1], a: "acme" } }));
  assertNotEquals(await questionHash(q), await questionHash({ ...q, workspaceId: OTHER }));
});

Deno.test("kept for its reuse period only, then bought again under a new id", async () => {
  let t = T0; const w = world(() => ({ status: 200, body: answer(FOUND, 10) }), { now: () => t });
  await go(w, [NEWS]);
  t = new Date(T0.getTime() + 6.9 * 86_400_000); assertEquals((await go(w, [NEWS]))[0].reused, true);
  t = new Date(T0.getTime() + 7.1 * 86_400_000); assertEquals((await go(w, [NEWS], { missionId: "m9" }))[0].reused, false);
  assertNotEquals(w.sent[0].id, w.sent[1].id);
});

Deno.test("limits: month, mission and simultaneous calls", async () => {
  const three: Need[] = ["a", "b", "c"].map((d) => ({ need: "company_events", domain: `${d}.example` }));
  const ok = () => ({ status: 200, body: answer(FOUND, 10) });
  assertEquals((await go(world(ok, { limit: 25 }), three)).map((r) => r.status), ["found", "found", "month_cap"]);
  assertEquals((await go(world(ok, { limit: 0 }), three)).map((r) => r.status), ["month_cap", "stopped", "stopped"]);
  assertEquals((await go(world(ok, { config: { monthlyCredits: 0 } }), three))[0].status, "month_cap", "the overall ceiling also counts");
  assertEquals((await go(world(ok), three, { maxCredits: 15 })).map((r) => r.status), ["found", "mission_cap", "mission_cap"]);
  const w = world(ok, { limit: 25 });
  const all = (await Promise.all(three.map((n, i) => go(w, [n], { missionId: `p${i}` })))).map((r) => r[0].status).sort();
  assertEquals([all, w.ledger.month(WS)], [["found", "found", "month_cap"], 20]);
  // A free lookup works at zero.
  assertEquals((await go(world(() => ({ status: 200, body: answer([{ name: "Acme", domain: "acme.example" }], 0) }), { limit: 0 }), [{ need: "company_website", name: "Acme" }]))[0].evidence?.website?.website, "acme.example");
});

Deno.test("an unclear charge is held at its maximum, stops the plan and is not bought again", async () => {
  const cases: [string, { status: number; body: unknown } | "timeout"][] = [["timeout", "timeout"], ["503", { status: 503, body: { code: "request_unresolved" } }], ["409", { status: 409, body: {} }], ["408", { status: 408, body: {} }], ["302", { status: 302, body: {} }], ["200 unreadable", { status: 200, body: { success: true } }], ["200 no price", { status: 200, body: { data: { alexandria: [{ data: FOUND }] } } }]];
  for (const [name, r] of cases) {
    const w = world(() => r);
    const out = await go(w, [NEWS, { need: "company_events", domain: "b.example" }]);
    assertEquals([out[0].status, out[0].credits, out[0].heldCredits, out[1].status, w.ledger.month(WS)], ["charge_unknown", 0, 10, "stopped", 10], name);
    assertEquals([(await go(w, [NEWS], { missionId: "m2" }))[0].status, w.sent.length], ["charge_uncertain", 1], name);
  }
});

Deno.test("recovery: the same request under the same id, counted, and never after a day", async () => {
  let t = T0; const later = (min: number) => { t = new Date(t.getTime() + min * 60_000); };
  const w = world((_s, n) => n < 3 ? "timeout" : { status: 200, body: answer(FOUND, 10) }, { now: () => t });
  await go(w, [NEWS]);
  const key = w.sent[0].id;
  assertEquals(await recoverPurchase(WS, key, w.deps), { status: "still_unclear" });
  assertEquals(await recoverPurchase(WS, key, w.deps), { status: "refused", reason: "too_soon" });
  later(2);
  assertEquals(await recoverPurchase(OTHER, key, w.deps), { status: "refused", reason: "not_uncertain" });
  assertEquals(await recoverPurchase(WS, key, { ...w.deps, config: { ...ON, enabled: false } }), { status: "refused", reason: "disabled" });
  assertEquals(await recoverPurchase(WS, key, w.deps), { status: "settled", credits: 10 });
  assertEquals(w.sent.map((s) => s.id), [key, key, key]);
  assertEquals(new Set(w.sent.map((s) => JSON.stringify(s.body))).size, 1, "a changed body would be a new purchase");
  assertEquals([w.ledger.month(WS), (await go(w, [NEWS]))[0].reused], [10, true]);
  assertEquals(await recoverPurchase(WS, key, w.deps), { status: "refused", reason: "not_uncertain" });

  // The repeat was refused before it ran. That says nothing about the first request, so it stays held.
  for (const status of [400, 401, 402, 403, 429]) {
    const r = world((_s, n) => n === 1 ? "timeout" : { status, body: {} }, { now: () => t }); await go(r, [NEWS]); later(2);
    assertEquals([(await recoverPurchase(WS, r.sent[0].id, r.deps)).status, r.ledger.month(WS)], ["still_unclear", 10], String(status));
  }
  const withdrawn = world(() => "timeout", { now: () => t }); await go(withdrawn, [NEWS]); later(2);
  assertEquals([await recoverPurchase(WS, withdrawn.sent[0].id, { ...withdrawn.deps, config: { ...ON, termsAccepted: new Set() } }), withdrawn.sent.length], [{ status: "refused", reason: "terms_not_accepted" }, 1]);

  const old = world(() => "timeout", { now: () => t }); await go(old, [NEWS]); later(25 * 60);
  assertEquals(await recoverPurchase(WS, old.sent[0].id, old.deps), { status: "refused", reason: "too_old" });
  const tired = world(() => "timeout", { now: () => t }); await go(tired, [NEWS]);
  for (let i = 0; i < 3; i++) { later(2); assertEquals((await recoverPurchase(WS, tired.sent[0].id, tired.deps)).status, "still_unclear"); }
  later(2); assertEquals(await recoverPurchase(WS, tired.sent[0].id, tired.deps), { status: "refused", reason: "attempts_used" });
});

Deno.test("a call that died leaves an unclear charge, not a free one", async () => {
  let t = T0; const w = world(() => ({ status: 200, body: answer(FOUND, 10) }), { now: () => t });
  const finish = w.ledger.finish; w.ledger.finish = () => Promise.reject(new Error("database gone"));
  const r = (await go(w, [NEWS, { need: "company_events", domain: "b.example" }])).map((x) => [x.status, x.heldCredits]);
  assertEquals(r, [["not_recorded", 10], ["stopped", 0]]);
  const silent = world(() => ({ status: 200, body: answer(FOUND, 10) })); silent.ledger.finish = () => Promise.resolve(false);
  assertEquals((await go(silent, [NEWS]))[0].status, "not_recorded", "a finish that changed nothing is not a record");
  w.ledger.finish = finish;
  assertEquals((await go(w, [NEWS]))[0].status, "in_flight");
  t = new Date(T0.getTime() + 16 * 60_000);
  assertEquals([(await go(w, [NEWS]))[0].status, w.ledger.month(WS), w.sent.length], ["charge_uncertain", 10, 1]);
});

Deno.test("without a ledger or a key nothing is sent", async () => {
  const w = world(() => { throw new Error("must not send"); });
  w.ledger.reserve = () => Promise.reject(new Error("no table"));
  assertEquals((await go(w, [NEWS]))[0].status, "ledger_unavailable");
  assertEquals((await go(world(() => "timeout", { config: { apiKey: null } }), [NEWS]))[0].status, "not_configured");
  await assertRejects(() => sendAlexandria({ apiKey: "k", fetch: () => { throw new Error("x"); } }, "acme.example", { provider: "a", capability: "b", options: {} }), Error, "invalid request id");
});

Deno.test("answers: failure is never 'nothing found', and only a clean failure is free", async () => {
  const one = (x: unknown) => ({ data: { alexandria: [x] } });
  assertEquals(readResponse(200, one({ creditsCost: 0, error: { code: "upstream" } })), { kind: "provider_failed", credits: 0, detail: "upstream" });
  assertEquals(readResponse(200, one({ creditsCost: 10, data: { data: [] } })), { kind: "nothing_found", credits: 10 });
  for (const k of ["items", "results", "jobs", "postings"]) assertEquals(readResponse(200, one({ creditsCost: 5, data: { [k]: [] } })).kind, "nothing_found", k);
  for (const c of [NaN, -1, "10", null]) assertEquals(readResponse(200, one({ creditsCost: c, data: FOUND })).kind, "charge_unknown", String(c));
  assertEquals(readResponse(403, { code: "THIRD_PARTY_DATA_TERMS_REQUIRED" }).kind, "needs_terms");
  assertEquals(readResponse(403, { code: "paid_plan_required" }).kind, "needs_plan");
  assertEquals([readResponse(402, {}).kind, readResponse(401, {}).kind, readResponse(400, {}).kind], ["out_of_credits", "key_rejected", "provider_failed"]);
  // Failed, but the answer states a cost: the cost is kept, and asking again is allowed.
  const w = world((_s, n) => ({ status: 200, body: n === 1 ? one({ creditsCost: 3, error: { code: "upstream" } }) : answer(FOUND, 10) }));
  assertEquals([(await go(w, [NEWS]))[0].credits, w.ledger.month(WS)], [3, 3]);
  assertEquals([(await go(w, [NEWS], { missionId: "m2" }))[0].status, w.ledger.month(WS)], ["found", 13]);
  // Free failure: nothing held, and the retry has a new id.
  const f = world((_s, n) => n === 1 ? { status: 400, body: {} } : { status: 200, body: answer(FOUND, 10) });
  assertEquals([(await go(f, [NEWS]))[0].status, f.ledger.month(WS), (await go(f, [NEWS]))[0].status], ["provider_failed", 0, "found"]);
  assertNotEquals(f.sent[0].id, f.sent[1].id);
});

Deno.test("a price above the approved one is recorded in full and ends the plan", async () => {
  const w = world(() => ({ status: 200, body: answer(FOUND, 25) }));
  const r = await go(w, [NEWS, { need: "company_events", domain: "b.example" }]);
  assertEquals([r[0].credits, r[1].status, w.ledger.month(WS), w.sent.length], [25, "stopped", 25, 1]);
});

Deno.test("per-record tools: the higher reading is reserved, counted and capped", async () => {
  const jobs = (n: number) => ({ jobs: Array.from({ length: n }, (_, i) => ({ _id: `j${i}` })) }), HIRE = (limit: number): Need => ({ need: "companies_hiring", titles: ["Buyer"], limit });
  const reply = (n: number, creditsCost: number, records?: number) => () => ({ status: 200, body: { data: { alexandria: [{ creditsCost, data: jobs(n), ...(records === undefined ? {} : { records }) }] } } });
  // [rows, stated cost, stated records] gives [status, counted]
  const cases: [[number, number, number?], [string, number]][] = [
    [[2, 8, 2], ["found", 8]], [[2, 4, 2], ["found", 8]], [[2, 4], ["found", 8]],
    [[1, 8, 2], ["found", 8]], [[1, 8], ["found", 8]], [[1, 4, 2], ["found", 8]], // one posting folded into the other still bills
    [[0, 0, 0], ["nothing_found", 0]], [[0, 4, 0], ["nothing_found", 4]],
  ];
  for (const [[n, c, r], want] of cases) {
    const w = world(reply(n, c, r)), out = (await go(w, [HIRE(2)]))[0];
    assertEquals([out.status, out.credits, w.ledger.month(WS)], [...want, want[1]], JSON.stringify([n, c, r]));
  }
  const w = world(reply(2, 4, 2)); await go(w, [HIRE(2)]);
  assertEquals([(w.ledger.rows[0].result as { statedCredits?: number }).statedCredits, w.ledger.rows[0].credits], [4, 8]);
  // The limit is in the request itself, so no more than the reserved number can come back.
  assertEquals(w.sent[0].body.alexandria.options.limit, 2);
  // One credit short of the per-job maximum is refused, although the flat reading would fit.
  assertEquals((await go(world(reply(2, 4), { limit: 7 }), [HIRE(2)]))[0].status, "month_cap");
  assertEquals((await go(world(reply(2, 4)), [HIRE(2)], { maxCredits: 7 }))[0].status, "mission_cap");
  // More records than were asked for: counted in full, and the plan ends.
  const over = world(reply(5, 4)); const r = await go(over, [HIRE(2), NEWS]);
  assertEquals([r[0].credits, r[1].status], [20, "stopped"]);
  // A duplicate folded into a job is billed like a job. C2 on 31 December: one job, one duplicate, 8 credits.
  const folded = (creditsCost: number, duplicates: unknown) => ({ data: { alexandria: [{ creditsCost, data: { jobs: [{ _id: "1", duplicates }] } }] } }), H = byId("hirebase/jobs/search")!;
  const counted = (body: unknown) => { const o = readResponse(200, body, H); return o.kind === "found" ? [o.credits, o.records, o.duplicates, o.statedCredits] : [o.kind]; };
  assertEquals(counted(folded(8, [{ _id: "2" }])), [8, 2, 1, undefined]);
  assertEquals(counted(folded(4, [{ _id: "2" }])), [8, 2, 1, 4], "a lower stated cost is kept beside it, not trusted");
  assertEquals(counted(folded(4, [])), [4, 1, undefined, undefined]);
  for (const odd of [null, undefined, "x", 3]) assertEquals(counted(folded(4, odd)), [4, 1, undefined, undefined]);
  const more = world(() => ({ status: 200, body: folded(8, [{}, {}]) })); const m = await go(more, [HIRE(2), NEWS]);
  assertEquals([m[0].credits, m[1].status], [12, "stopped"], "more than was reserved ends the plan");
  assertEquals((readResponse(200, folded(8, [{ _id: "2" }]), byId("lever-co/jobs/postings")!) as { credits: number }).credits, 8, "a flat price is what was stated");
  // Recovery counts the same way. Flat prices never do.
  let t = T0; const lost = world((_s, n) => n === 1 ? "timeout" : reply(2, 4, 2)(), { now: () => t }); await go(lost, [HIRE(2)]); t = new Date(T0.getTime() + 120_000);
  assertEquals(await recoverPurchase(WS, lost.sent[0].id, lost.deps), { status: "settled", credits: 8 });
  assertEquals(readResponse(200, { data: { alexandria: [{ creditsCost: 10, data: { data: [1, 2, 3] }, records: 3 }] } }, byId("predictleads/companies/news-events")!), { kind: "found", data: { data: [1, 2, 3] }, credits: 10 });
});

Deno.test("terms still open for one provider: its other calls are skipped, the rest go on", async () => {
  const w = world((s) => s.body.alexandria.provider === "predictleads" ? { status: 403, body: { code: "THIRD_PARTY_DATA_TERMS_REQUIRED" } } : { status: 200, body: answer({ postings: [] }, 1) });
  const r = await go(w, [NEWS, { need: "company_openings", domain: "acme.example" }, { need: "company_openings", domain: "acme.example", board: { system: "lever", slug: "acme", confirmed: true } }]);
  assertEquals([r.map((x) => x.status), w.sent.length], [["needs_terms", "needs_terms", "nothing_found"], 2]);
});

Deno.test("answers become our own records, and people are removed before anything is stored", async () => {
  const about = { name: "Acme Foods", domain: "acmefoods.example" };
  const jobs = { jobs: [{ _id: "j1", job_title: "Plant Manager", company_name: "Acme Foods", company_link: "https://acmefoods.example", application_link: "https://acmefoods.example/j1", date_posted: "2026-12-20", company_size: 90, recruiter: { name: "Pat" }, contact_email: "Pat@acmefoods.example", contact_phone: "555-0100", duplicates: [{ _id: "j2", contact_email: "Pat@acmefoods.example" }] }] };
  const w = world((s) => ({ status: 200, body: s.body.alexandria.provider === "hirebase" ? answer(jobs, 4) : answer({ accession_number: "0001234567-26-000001", related_persons: [{ last_name: "Doe" }], issuer: { phone: "1", city: "Austin" } }, 5) }));
  const p = await planLookups("lisa", [{ need: "companies_hiring", titles: ["Plant Manager"], limit: 2 }, { need: "filing_detail", accession: "0001234567-26-000001" }]);
  const r = await runLookups(p, approve(p), scope, { about, category: "hiring", windowDays: 60 }, w.deps);
  assertEquals(r[0].evidence!.companies.map((c) => [c.provider, c.name, c.domain, c.employeeRange]), [["alexandria", "Acme Foods", "acmefoods.example", undefined]], "a stated size is not taken over");
  assertEquals(r[0].evidence!.observations.map((o) => [o.category, o.company_domain]), [["hiring", "acmefoods.example"]]);
  assertEquals(r[1].evidence!.raw, { accession_number: "0001234567-26-000001", issuer: { city: "Austin" } });
  assert(!/Doe|Pat|555-0100/.test(JSON.stringify(w.ledger.rows)));
  assertEquals(withoutPeople([{ email: "a", x: [{ phone: 1, y: 2 }] }]), [{ x: [{ y: 2 }] }]);
  assertEquals(withoutPeople({ recruiter_data: { name: "a" }, author: "b", contact: "c", title: "d" }), { title: "d" });
  // Events need a confirmed company. Without one, nothing is guessed.
  const n = await go(world(() => ({ status: 200, body: answer(FOUND, 10) })), [NEWS]);
  assertEquals(n[0].evidence, { observations: [], companies: [], website: null, search: null, raw: null, left_out: { no_company: 1 } });
});

Deno.test("an answer about one company is never written down under another", async () => {
  const job = { postings: [{ id: "1", title: "Buyer", hosted_url: "https://jobs.lever.co/acme/1", created_at: "2026-12-20T00:00:00Z" }] };
  const need: Need = { need: "company_openings", domain: "acme.example", board: { system: "lever", slug: "acme", confirmed: true } };
  const read = async (n: Need, domain: string, data: unknown) => translate((await planLookups("lisa", [n])).steps[0], data, { about: { name: "Acme", domain }, category: "expansion", watchTitles: ["Buyer"] }, new Date("2026-12-30T00:00:00Z"));
  const right = await read(need, "acme.example", job);
  assertEquals(right.observations.map((o) => [o.company_name, o.company_domain]), [["Acme", "acme.example"]]);
  for (const n of [need, NEWS]) { const e = await read(n, "other.example", n === NEWS ? FOUND : job); assertEquals([e.observations.length, e.left_out], [0, { asked_about_another_company: 1 }]); }
});

Deno.test("hiring: old jobs are neither paid for nor used to call a company hiring", async () => {
  const p = await planLookups("lisa", [{ need: "companies_hiring", titles: ["Plant Manager"], limit: 2 }]);
  assertEquals(p.steps[0].options.days_ago, POSTING_WINDOW_DAYS);
  const j = (id: string, job_title: string, date_posted: string | null) => ({ _id: id, job_title, company_name: `Co ${id}`, company_link: `https://${id}.example`, application_link: `https://${id}.example/job`, date_posted });
  const e = translate(p.steps[0], { jobs: [j("now", "Plant Manager", "2026-12-20"), j("old", "Plant Manager", "2026-11-01"), j("undated", "Plant Manager", null), j("other", "Receptionist", "2026-12-20")] }, {}, new Date("2026-12-30T00:00:00Z"));
  assertEquals([e.companies.map((c) => c.domain), e.observations.length, e.left_out], [["now.example"], 1, { outside_date_window: 1, undated: 1, not_a_watched_role: 1 }]);
});

Deno.test("hiring: the place told is one in the country that was asked for", async () => {
  const p = await planLookups("lisa", [{ need: "companies_hiring", titles: ["Plant Manager"], country: "United States", limit: 2 }]);
  const job = { _id: "1", job_title: "Plant Manager", company_name: "Acme", company_link: "acme.example", application_link: "https://acme.example/1", date_posted: "2026-12-20", locations: [{ city: "Monterrey", country: "Mexico" }, { city: "Dayton", region: "Ohio", country: "United States" }] };
  assertEquals(translate(p.steps[0], { jobs: [job] }, {}, new Date("2026-12-31T00:00:00Z")).observations[0].attributes.location, "Dayton, Ohio, United States");
});

Deno.test("contract check: price, unit, missing tool and unknown options are all noticed", () => {
  const k = byId("hirebase/jobs/search")!, options = Object.fromEntries(SENT[k.id].map((o) => [o, {}]));
  const item = (x: Record<string, unknown> = {}) => ({ items: [{ id: "a", execute: { provider: "hirebase", capability: "jobs/search" }, creditsCost: 4, perRecord: true, options, ...x }] });
  assertEquals(compareContract(k, item()).findings, ["same"]);
  assertEquals(compareContract(k, item({ creditsCost: 6 })).findings, ["price_changed"]);
  // Hirebase, as it really answered on 30 December: the flag contradicts the published price.
  const live = compareContract(k, item({ perRecord: false, description: "Live jobs. 4 credits per job returned, up to 100 per page." }));
  assertEquals([live.findings, acceptable(live)], [["unit_disputed"], true]);
  assert(live.detail.includes('perRecord: false') && live.detail.includes('"4 credits per job returned, up to 100 per page"'));
  assert(compareContract(k, item({ perRecord: false })).detail.includes("says nothing about it"));
  // The exception covers nothing else: not a new price, not a missing option, not another tool.
  for (const x of [{ creditsCost: 6 }, { options: {} }]) assertEquals(acceptable(compareContract(k, item({ perRecord: false, ...x }))), false);
  const flat = byId("lever-co/jobs/postings")!;
  const other = compareContract(flat, { items: [{ execute: { provider: "lever-co", capability: "jobs/postings" }, creditsCost: 1, perRecord: true, options: ["company", "limit"] }] });
  assertEquals([other.findings, acceptable(other)], [["unit_changed"], false], "a flat price turning into a per-record one always blocks");
  for (const id of Object.keys(DISPUTED_UNIT)) assertEquals(byId(id)!.unit, "record", "only the dearer reading may be kept");
  assertEquals(compareContract(k, item({ creditsCost: undefined })).findings, ["price_not_stated"]);
  assertEquals(compareContract(k, item({ options: { limit: {} } })).findings, ["option_unknown"]);
  assertEquals(compareContract(k, { items: [] }).findings, ["missing"]);
  assertEquals(compareContract(k, null).findings, ["missing"]);
  assertEquals(nextPage({ next: { provider: "firecrawl", capability: "find-tools", options: { page: 2 } } })?.options, { page: 2 });
  for (const next of [null, undefined, "x", { provider: "hirebase", capability: "jobs/search", options: { limit: 10 } }, { provider: "firecrawl", capability: "terms/accept", options: {} }]) assertEquals(nextPage({ next }), null);
  assertEquals(Object.keys(SENT).sort(), pilots().map((c) => c.id).sort());
});

Deno.test("a notice filed by an agent is asked for with the issuer's number, and a bad number asks for nothing", async () => {
  const of = async (cik?: string) => (await planLookups("lisa", [{ need: "filing_detail", accession: "0001234567-26-000001", ...(cik === undefined ? {} : { cik }) }])).steps.map((s) => s.options);
  assertEquals([await of("7654321"), await of(), await of("x1")], [[{ accession_number: "0001234567-26-000001", cik: "0007654321" }], [{ accession_number: "0001234567-26-000001" }], []]);
});

Deno.test("one vacancy bought from two tools in one plan comes back once", () => {
  const o = (reported_by: string, url: string): Observation => ({ category: "hiring", company_name: "Acme", company_domain: "acme.example", title: "t", description: "d", attributes: { source: "job_posting", reported_by, job_title: "Plant Manager", location: "Dayton" }, event_date: "2026-12-01", source_url: url, source_domain: "x", source_type: "provider_structured", excerpt: "e", negation: null });
  const row = (x: Observation): LookupResult => ({ need: "company_openings", capability: "c", status: "found", credits: 1, heldCredits: 0, reused: false, provenance: null, evidence: { observations: [x], companies: [], website: null, search: null, raw: null, left_out: { closed: 1 } } });
  const r = withoutRepeats([row(o("predictleads", "https://acme.example/1")), row(o("lever", "https://jobs.lever.co/acme/2")), { ...row(o("x", "https://y.example")), evidence: null }]);
  assertEquals(r.map((x) => [x.evidence?.observations.length, x.evidence?.left_out]), [[0, { closed: 1, repeats_another_posting: 1 }], [1, { closed: 1 }], [undefined, undefined]]);
});

Deno.test("search answers reach LYRA as facts about web searches, for the place and term that were asked", async () => {
  const [a, b] = (await planLookups("lyra", [{ need: "search_interest", terms: ["pallets"], geo: "US" }, { need: "related_searches", term: "pallets", geo: "US" }])).steps, at = new Date("2026-12-31T00:00:00Z"), base = { geo: "US", observed_at_ms: at.getTime() };
  assertEquals([translate(a, { ...base, keywords: ["pallets"], points: [] }, {}, at).search!.interest[0].no_direction, translate(a, { ...base, geo: "GB", keywords: ["pallets"], points: [] }, {}, at).left_out], ["too_few_searches", { another_place: 1 }]);
  assertEquals(translate(b, { ...base, keyword: "pallets", rising: [], top: [{ query: "used pallets", value: 100 }] }, {}, at).search!.related!.queries.length, 1);
});

Deno.test("one plan, the employer's board and PredictLeads: both are paid for, the vacancy is told once", async () => {
  const at = "https://jobs.lever.co/acme/4d5ac23c-5824-427d-96c6-4e8d50a4241a", when = "2026-12-20T00:00:00Z";
  const w = world((s) => ({ status: 200, body: s.body.alexandria.provider === "lever-co" ? answer({ postings: [{ id: "4d5ac23c-5824-427d-96c6-4e8d50a4241a", title: "Plant Manager", hosted_url: at, created_at: when, location: "Dayton" }] }, 1)
    : answer({ data: [{ id: "z", type: "job_opening", attributes: { title: "Manager, Plant", url: `${at}/apply`, first_seen_at: when } }], included: [] }, 10) }));
  const p = await planLookups("lisa", [{ need: "company_openings", domain: "acme.example" }, { need: "company_openings", domain: "acme.example", board: { system: "lever", slug: "acme", confirmed: true } }]);
  const r = await runLookups(p, approve(p), scope, { about: { name: "Acme", domain: "acme.example" }, watchTitles: ["Plant Manager"] }, w.deps);
  assertEquals(r.map((x) => [x.credits, x.evidence!.observations.length, x.evidence!.left_out]), [[10, 0, { repeats_another_posting: 1 }], [1, 1, {}]]);
  assertEquals(r[1].evidence!.observations[0].attributes.repeat_postings, 1);
});
