// Operator script (scripts/test-project/brain-test/qualify-existing/qualify.ts): qualify EXISTING
// leads with real company evidence, offline. Fake Apify / Firecrawl / OpenAI at the fetch layer;
// the REAL record normaliser, grounding validation, identity gate and shared engine run.

import { assert, assertEquals, assertFalse, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { applySql, qualifyAll, runApify, runResearch, type LeadRow } from "../../../../scripts/test-project/brain-test/qualify-existing/qualify.ts";
import type { MissionCriterion } from "../../../../supabase/functions/_shared/missionCriteria.ts";
import { CO, fakeModel, PAGES, record } from "./mrleFixtures.ts";

const CRITERIA = [{
  id: "brain:exclusion:industry:consumer_retail", kind: "hard", dimension: "exclusion", status: "ok", source: "company_brain_policy",
  value: { field: "excluded_company_types", value: ["Consumer Retail"] }, label: "Excluding: Consumer Retail", user_phrase: "", rationale: "",
}] as unknown as MissionCriterion[];
const stored = [{ criterion_id: CRITERIA[0].id, dimension: "exclusion", result: "unknown", reason: "x" }];
const lead = (i: number, c: { name: string; site: string; slug: string | null }): LeadRow => ({
  lead_id: `00000000-0000-4000-8000-00000000000${i}`, account_id: `a${i}`, contact_id: null, status: "new", name: c.name, domain: c.site,
  linkedin_url: c.slug ? `https://www.linkedin.com/company/${c.slug}` : null, provider_location: "Toronto, Canada", provider_industry: "Manufacturing",
  provider_employees: 80, contact_title: "Managing Director", stored_checks: stored,
});
// northwind (B2B site), harbor (consumer), maple (mixed), quartz: its LinkedIn record names ANOTHER website (identity conflict).
const LEADS = [lead(1, CO[0]), lead(2, CO[1]), lead(3, CO[3]), lead(4, { name: "Quartz Data", site: "quartz-other.example", slug: "quartz" }), lead(5, { name: "No Link Co", site: "nolink.example", slug: null })];

function fakeFetch(log: string[]) {
  const modelCalls: string[] = [];
  const model = fakeModel(modelCalls);
  return (async (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    log.push(url.replace(/\?.*$/, ""));
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });
    if (url.includes("api.apify.com")) {
      return json((body.companies as string[]).map((u) => record(CO.find((c) => u.endsWith(`/${c.slug}`))!)));
    }
    if (url.endsWith("/v2/scrape")) {
      const u = new URL(body.url);
      const text = u.pathname === "/" ? PAGES[u.host] : undefined;
      return json({ success: true, data: { markdown: text ?? "", metadata: { url: body.url, statusCode: text ? 200 : 404, creditsUsed: 1 } } });
    }
    if (url.endsWith("/v2/search")) return json({ success: true, data: { news: [{ title: "Expands plant", url: "https://news.example/a", date: "2026-11-01" }] }, creditsUsed: 2 });
    if (url.includes("api.openai.com")) {
      const r = await model({ messages: [body.messages[1]] } as never) as { json: unknown };
      return json({ choices: [{ message: { content: JSON.stringify(r.json) } }], usage: { prompt_tokens: 1500, completion_tokens: 300 } });
    }
    return json({}, 404);
  }) as typeof fetch;
}

const NOW = new Date("2026-12-04T12:00:00Z");

Deno.test("scopes are separate and hard-capped: Apify above $0.50 and research above $2 are refused before any call", async () => {
  const log: string[] = [];
  await assertRejects(() => runApify(LEADS, { token: "t", fetch: fakeFetch(log), now: NOW }, 0.6), Error, "authorized up to $0.5");
  await assertRejects(() => runResearch(LEADS, null, { firecrawlKey: "f", openaiKey: "o", fetch: fakeFetch(log), now: () => NOW, usdPerCredit: 0.01 }, { maxUsd: 2.5, includeUnproven: false, triggers: false }), Error, "authorized up to $2");
  assertEquals(log.length, 0);
});

Deno.test("record → identity gate → site read only for proven identity → shared engine: consumer excluded, mixed held, B2B eligible", async () => {
  const log: string[] = [];
  const f = fakeFetch(log);
  const apify = await runApify(LEADS, { token: "t", fetch: f, now: NOW }, 0.5);
  assertEquals(log.filter((u) => u.includes("apify")).length, 1, "one batched record read");
  assert(apify.spent_usd_worst_case <= 0.5);
  assertEquals(apify.statuses.find((s) => s.companyKey.endsWith("5"))!.state, "no_linkedin");

  const research = await runResearch(LEADS, JSON.parse(JSON.stringify(apify)), { firecrawlKey: "f", openaiKey: "o", fetch: f, now: () => NOW, usdPerCredit: 0.01 },
    { maxUsd: 2, includeUnproven: false, triggers: true });
  assert(research.spent_usd <= 2);
  const read = research.findings.map((x) => x.name);
  assertEquals(read.sort(), ["Harbor Kids", "Maple Goods", "Northwind Ledger"], "conflict and no-record companies are never read");
  assertFalse(log.some((u) => u.includes("quartz-other") || u.includes("nolink")));
  assert(research.skipped.some((s) => s.name === "Quartz Data" && s.reason.includes("conflict")));

  const results = qualifyAll(LEADS, CRITERIA, JSON.parse(JSON.stringify(apify)), JSON.parse(JSON.stringify(research)), NOW);
  const by = Object.fromEntries(results.map((r) => [r.name, r]));
  assertEquals(by["Northwind Ledger"].eligibility, "eligible");
  assertEquals(by["Northwind Ledger"].company_facts.headquarters.status, "verified");
  assertEquals(by["Harbor Kids"].eligibility, "ineligible", "a consumer brand is excluded");
  assertEquals(by["Maple Goods"].eligibility, "pending", "mixed model → review");
  assertEquals(by["Quartz Data"].identity, "conflict");
  assertEquals(by["Quartz Data"].eligibility, "pending");
  assertFalse(by["Quartz Data"].site_evidence_admitted);
  assertEquals(by["No Link Co"].eligibility, "pending", "a generic Manufacturing label never passes the consumer screen");
  assertEquals(by["No Link Co"].company_facts.headquarters.status, "unknown", "the contact's location is never the HQ");
  assertStringIncludes(String(by["No Link Co"].company_facts.headquarters.provider_location_note), "may be the contact's");

  const sql = applySql(results, NOW.toISOString());
  assertFalse(/\b(insert|delete|drop|truncate)\b/i.test(sql));
  assertEquals((sql.match(/workspace_id = 'b808bdab-224a-4dff-84e1-35273cd2b2d7'/g) ?? []).length, LEADS.length * 2);
  assertEquals((sql.match(/status = 'qualified'/g) ?? []).length, 1);
});

Deno.test("the research meter stops before crossing a tiny cap and never reports $0 for pages fetched", async () => {
  const log: string[] = [];
  const f = fakeFetch(log);
  const apify = JSON.parse(JSON.stringify(await runApify(LEADS, { token: "t", fetch: f, now: NOW }, 0.5)));
  const r = await runResearch(LEADS, apify, { firecrawlKey: "f", openaiKey: "o", fetch: f, now: () => NOW, usdPerCredit: 0.01 }, { maxUsd: 0.02, includeUnproven: false, triggers: false });
  assert(r.spent_usd <= 0.02 + 1e-9, String(r.spent_usd));
  assert(r.spent_usd > 0);
  assertEquals(r.stopped, "research cap reached");
});

Deno.test("criteria drift is refused: a stored criterion missing from the file stops qualify with a template", () => {
  const drift = LEADS.map((l) => ({ ...l, stored_checks: [...stored, { criterion_id: "icp:geography:hq", dimension: "geography", result: "unknown", reason: "HQ not verified" }] }));
  let msg = "";
  try { qualifyAll(drift, CRITERIA, null, null, NOW); } catch (e) { msg = (e as Error).message; }
  assertStringIncludes(msg, "icp:geography:hq");
  assertStringIncludes(msg, "HQ not verified");
});
