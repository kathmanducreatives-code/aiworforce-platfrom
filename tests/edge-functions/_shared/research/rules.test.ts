// The rules that keep the shared research safe, each on its own. Everything here is invented and nothing is sent.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { AgentSignal } from "../../../../supabase/functions/_shared/lisa/weekly.ts";
import type { Observation } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { mayHandOff } from "../../../../supabase/functions/_shared/research/agents.ts";
import { runCapped } from "../../../../supabase/functions/_shared/research/cappedActor.ts";
import { readResearchConfig } from "../../../../supabase/functions/_shared/research/config.ts";
import { approvalHash } from "../../../../supabase/functions/_shared/research/contract.ts";
import { assertion, memoryEvidence } from "../../../../supabase/functions/_shared/research/evidence.ts";
import { events } from "../../../../supabase/functions/_shared/research/events.ts";
import { gateway, memoryMeter } from "../../../../supabase/functions/_shared/research/gateway.ts";
import { claim, claimsFromSite, type IdentityClaim, sameCompany, settleIdentity } from "../../../../supabase/functions/_shared/research/identity.ts";
import { researchService } from "../../../../supabase/functions/_shared/research/service.ts";
import { type Source, SOURCES, type State } from "../../../../supabase/functions/_shared/research/sources.ts";
import { ALL_SOURCES, fitRule, names, NOW, request, setup, WS } from "./world.ts";

const c = (field: IdentityClaim["field"], value: string, basis: IdentityClaim["basis"] = "named_record") => claim({ field, value, basis, why: "t", provider: "x", seen_on: "2027-01-01" })!;
const company = { kind: "company" as const, name: "Norvik Pumps" };

Deno.test("a page that shows another company takes the address away from the one that was asked about", () => {
  const facts = { url: "https://norvik.example/", landed: null, status: 200, names: ["Norvik Pumps"], linkedin: [], countries: ["GB"], text: "Norvik Pumps" }, more = claimsFromSite(facts, { name: "Norvik Pumps", stated: { country: "US" } }, "2027-01-02", "firecrawl");
  same(more.map((x) => [x.field, x.status]), [["official_site", "rejected"]]); same(settleIdentity("Norvik Pumps", [c("official_site", "norvik.example"), ...more]).site.status, "unknown");
});
Deno.test("a parent and its subsidiary stay two companies, even on one LinkedIn page", () => {
  const a = { identity: settleIdentity("Norvik Pumps", [c("linkedin", "norvik"), c("parent", "Norvik Group")]) }, b = { identity: settleIdentity("Norvik Group", [c("linkedin", "norvik")]) };
  same([sameCompany(a, b), sameCompany(b, a)].map((m) => [m.same, m.related]), [[false, true], [false, true]]);
});
Deno.test("a dear source waits until the company is KNOWN to fit; not knowing is not enough", async () => {
  const record = { name: "Norvik Pumps", slug: "norvik", site: "norvikpumps.example", hq: ["Dayton", "United States"] as [string, string], industry: "Machinery" }, events_ = "alexandria/predictleads/companies/news-events";
  const unknown = setup({ records: [record] }), known = setup({ records: [{ ...record, people: [51, 200] }] });
  const u = await unknown.run(request("company_developments", company), { fit: fitRule }); await known.run(request("company_developments", company), { fit: fitRule });
  same([u.fit, names(unknown.sent).includes(events_), names(known.sent).includes(events_)], ["unknown", false, true]);
});
Deno.test("somebody else just asked the same: no second source is paid for it", async () => {
  const t = setup({}), meter = { reserve: () => Promise.resolve({ ok: false as const, reason: "asked_before" as const }), settle: () => Promise.resolve(true) }, only = ["firecrawl/find_website", "apify/company_record"];
  const g = gateway({ config: t.deps.config, meter, io: { firecrawl: { key: "t", fetch: t.fetch as never }, apify: { token: "t", fetch: t.fetch as never } } }), r = await t.run(request("identify_company", company, { allowed: only }), { gateway: g });
  same([r.used.length, t.sent.length, r.spent_usd], [1, 0, 0]);
});
Deno.test("the gateway: an unchecked source is never asked, and an unclear charge counts at its highest price", async () => {
  const t = setup({}), x = SOURCES.find((s) => s.id === "firecrawl/find_website")!, s = { request: request("identify_company", company), now: NOW, claims: [], identity: null, records: [], record: null, pages: {}, customers: [], hits: [], articles: [], observations: [], events: [], topics: [], interest: [] } as State, ask = { options: { query: "q", limit: 5 }, usd: 0.004 };
  same(t.gateway.refuses({ ...x, validated: false }, ask, s, 1), "not_validated"); same(t.gateway.refuses(x, ask, s, 1), null);
  const low: Source = { ...x, send: () => Promise.resolve({ outcome: "charge_unclear", usd: 0, found: {} }) }, a = await t.gateway.call(low, ask, s, 1, 1000); same([a.usd, t.meter.rows[0].held], [0.004, 0.004]);
});
Deno.test("a report without a place joins another only when there is exactly one it can be", () => {
  const o = (title: string, place: string | null, n: number): Observation => ({ category: "expansion", company_name: "Norvik", company_domain: null, title, description: title, attributes: { kind: "facility", ...(place ? { location: place } : {}) }, event_date: "2026-12-20", source_url: `https://paper-${n}.example/a`, source_domain: `paper-${n}.example`, source_type: "news", excerpt: title, negation: false }) as unknown as Observation;
  const count = (...xs: Observation[]) => events(xs, "norvik.example", NOW).events.length, a = o("Norvik opens a plant in Dayton", "Dayton", 1), b = o("Norvik opens a plant in Toledo", "Toledo", 2), open = o("Norvik opens a plant", null, 3);
  same([count(a, b), count(a, open), count(a, b, open)], [2, 1, 3]);
});
Deno.test("no setting allows more than five dollars for one run", () => { for (const [v, n] of [["4.5", 4.5], ["900", 5], ["", 0], ["1e3", 0]] as const) same(readResearchConfig((k) => k === "SHARED_RESEARCH_MAX_USD_PER_RUN" ? v : undefined).maxUsdPerRun, n); });
Deno.test("the source's own limit shortens how long a statement is kept, and never lengthens it", async () => {
  const days = async (keep_days: number) => { const a = await assertion({ workspace_id: WS, subjects: ["name:x@"], claim: "development", value: { title: "x" }, status: "claimed", basis: "report", why: "", source: "s", provider: "p", url: null, purchase: null, published_on: null, retrieved_at: NOW.toISOString(), licence: "allowed", purpose: "customer", keep_days }); return (Date.parse(a.expires_at) - NOW.getTime()) / 864e5; };
  same([await days(7), await days(900)], [7, 30]);
});
Deno.test("an agent never hands a case to itself, and every path ends", () => {
  same([mayHandOff(["orion"], "orion"), mayHandOff(["lisa", "orion"], "atlas"), mayHandOff(["lisa", "orion", "atlas"], "orion"), mayHandOff(["lisa", "orion", "atlas", "orion"], "atlas")], [false, true, true, false]);
});
Deno.test("an approval is for this question, these sources and this limit", async () => {
  const r = request("identify_company", company, { request_id: "same-id" }), h = await approvalHash(r), other = { ...r, limits: { ...r.limits, usd: 2 } };
  same(await approvalHash({ ...r, need: [...r.need].reverse(), allowed: [...r.allowed].reverse() }), h); for (const x of [other, { ...r, allowed: r.allowed.slice(1) }, { ...r, subject: { ...company, name: "Norvik Pump" } }, { ...r, only_if_fit: false }, { ...r, brain: { ...r.brain, fingerprint: "b2" } }]) assert(await approvalHash(x) !== h);
});
Deno.test("the service: a changed limit needs a new approval, and nothing is sent without one", async () => {
  const sent: string[] = [], env: Record<string, string> = { SHARED_RESEARCH_ENABLED: "true", SHARED_RESEARCH_WORKSPACES: WS, SHARED_RESEARCH_TESTING_WORKSPACES: WS, SHARED_RESEARCH_SOURCES: ALL_SOURCES.join(","), SHARED_RESEARCH_MAX_USD_PER_RUN: "1", SHARED_RESEARCH_FIRECRAWL_API_KEY: "t", SHARED_RESEARCH_APIFY_API_TOKEN: "t" };
  const s = researchService({ env: (k) => env[k], db: null, brain: null, now: NOW, clock: () => 0, store: memoryEvidence(), meter: memoryMeter(5), log: () => {}, fetch: (u) => { sent.push(u); return Promise.resolve(new Response("[]")); } });
  const signal = { id: "s1", category: "expansion", company: { name: "Norvik Pumps", domain: null }, what_happened: "x", source_url: "https://a.example/1", evidence: [], relevance: { band: "high", reasons: [] } } as unknown as AgentSignal, ask = { agent: "atlas" as const, signal, row: { normalized_value: null } as never, sources: [] };
  const p = await s.plan(WS, ask, 0.05); same(sent.length, 0); same([await s.run(WS, ask, 0.06, p.approval, "u"), await s.run(WS, ask, 0.05, "0".repeat(64), "u")], [{ ok: false, error: "approval_does_not_match" }, { ok: false, error: "approval_does_not_match" }]); same(sent.length, 0);
  same([(await s.run(WS, ask, 0.05, p.approval, "u")).ok, sent.length > 0], [true, true]);
});
Deno.test("a capped run does not follow a redirect with the token", async () => {
  let how: string | undefined; await runCapped({ workspace: "w", label: "l", actor: "a1~actor", token: "t", input: {}, maxItems: 1, maxUsd: 0.1, seconds: 30, now: NOW }, { meter: memoryMeter(1), fetch: (_, i) => { how = i.redirect; return Promise.resolve(new Response("[]")); } }); same(how, "error");
});
