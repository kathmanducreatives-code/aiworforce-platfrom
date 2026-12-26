// COMPANY QUALIFICATION, ONE RULE AT A TIME (2026-12-26): identity, industry, size, geography, exclusions
// and missing evidence, each changed alone on a company that otherwise fits. Real planner, run and
// eligibility engine; synthetic provider answers; no network, no model.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { qualify, reader, SCENARIOS, spec } from "../../../../scripts/dev/quality-benchmark/qualification.ts";
import { context } from "../../../../scripts/dev/quality-benchmark/industry.ts";
import { adviseStrategy, DISCOVERY_STRATEGIES, planStrategy } from "../../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { leadOceanAdapter } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { loPage, loPerson, mockFetch, noSleep } from "../discoveryProviders/fixtures.ts";

globalThis.fetch = (() => { throw new Error("no network in offline tests"); }) as typeof fetch;
const all = await qualify(SCENARIOS);
const NORTHWIND = ["Consumer Retail", "Crypto"];

for (const s of SCENARIOS) {
  Deno.test(`qualify · ${s.rule} · ${s.id}: ${s.why} → ${s.expect}`, () => {
    assertEquals(all.verdicts[s.id], s.expect, (all.gaps[s.id] ?? []).join(" | "));
    if (s.expect !== "eligible") assert(all.gaps[s.id].length, "the reason is always given");
  });
}

Deno.test("qualify · the six rules are all covered, and exactly one company qualifies", () => {
  assertEquals([...new Set(SCENARIOS.map((s) => s.rule))].sort(), ["all", "exclusion", "geography", "identity", "industry", "missing", "size"]);
  assertEquals(Object.entries(all.verdicts).filter(([, v]) => v === "eligible").map(([k]) => k), ["fits"]);
});

// ── A CONSUMER EXCLUSION IS DECIDED BY WHO THE COMPANY SELLS TO ──────────────

Deno.test("consumer exclusion · without the website reader the plan asks first, instead of buying companies that can never qualify", async () => {
  const r = await qualify([SCENARIOS[0]], { exclusions: NORTHWIND });
  assertEquals([r.plan.status, r.calls.length], ["blocked", 0]);
  assert(/who the company sells to/.test(JSON.stringify(r.plan.questions)), JSON.stringify(r.plan.questions));
  const review = await qualify([SCENARIOS[0]], { exclusions: NORTHWIND, reviewOnly: true });
  assertEquals([review.plan.status, review.verdicts.fits], ["ready", "pending"]);
});

Deno.test("consumer exclusion · with the reader: business customers qualify, consumers are rejected, silence stays pending", async () => {
  const maker = (name: string, rest: string) => `${name} is a manufacturer of machine parts built for businesses. ${rest}`;
  const cases = [
    { ...SCENARIOS[0], id: "sells-b2b", page: maker("Case Sells B2b", "We supply businesses across Texas.") },
    { ...SCENARIOS[0], id: "sells-consumers", page: "Case Sells Consumers is a manufacturer of toys sold to consumers. Free shipping for families." },
    { ...SCENARIOS[0], id: "says-nothing", page: "Case Says Nothing is a manufacturer of machine parts in Texas." },
  ];
  const seen: string[] = [];
  const r = await qualify(cases, { exclusions: NORTHWIND, ground: reader(seen) });
  assertEquals(r.plan.status, "ready");
  assertEquals(seen.length, 3, "the reader is asked about every company in play");
  assertEquals(r.verdicts["says-nothing"], "pending");
  assertEquals(r.verdicts["sells-consumers"], "ineligible", r.gaps["sells-consumers"]?.join(" | "));
  assertEquals(r.verdicts["sells-b2b"], "eligible", r.gaps["sells-b2b"]?.join(" | "));
});

Deno.test("other exclusions still never block a plan", async () => {
  assertEquals((await qualify([SCENARIOS[0]], { exclusions: ["Crypto", "Staffing"] })).plan.status, "ready");
});

// ── NO CONTACT BEFORE ITS COMPANY ────────────────────────────────────────────

function people() {
  const f = mockFetch({ "POST /v1/search": [{ body: loPage([loPerson({ id: "1", name: "Ada Quill", title: "Founder", company: "Case Fits", domain: "fits.example", industry: "Machinery Manufacturing", employees: 60 } as never)]) }] });
  return { calls: f.calls, adapter: leadOceanAdapter({ apiKey: "offline-test-key", fetch: f.fetch, sleep: noSleep, now: () => new Date("2026-12-26T12:00:00Z") }) };
}

Deno.test("contacts · every scenario but the fitting one gets no contact lookup, even in review-only", async () => {
  for (const reviewOnly of [false, true]) {
    const lo = people();
    const r = await qualify(SCENARIOS.filter((s) => s.expect !== "eligible"), { roles: ["Founder"], leadocean: lo.adapter, reviewOnly });
    assertEquals([r.plan.status, lo.calls.length, r.run!.spend.leadoceanRecords], ["ready", 0, 0]);
  }
});

Deno.test("contacts · in a mixed batch only the qualified company is looked up", async () => {
  const lo = people();
  await qualify(SCENARIOS, { roles: ["Founder"], leadocean: lo.adapter });
  assertEquals(lo.calls.length, 1);
  const sent = JSON.stringify(lo.calls[0]);
  for (const s of SCENARIOS) assertEquals([s.id, sent.includes(`${s.id}.example`)], [s.id, s.id === "fits"]);
});

Deno.test("contacts · the model cannot advise its way to buying contacts first, whichever strategy it names", async () => {
  const s = spec(5, ["Founder"]);
  for (const twoSource of [false, true]) for (const companySearch of [false, true]) for (const reviewOnly of [false, true]) {
    const ctx = context({ twoSource, companySearch, reviewOnly, leadocean: true });
    const offered = planStrategy(s, ctx).candidates;
    for (const strategy of DISCOVERY_STRATEGIES) {
      const advice = await adviseStrategy(s, offered, (() => Promise.resolve({ ok: true, json: { strategy, rationale: "buy people now" }, model: "m" })) as never);
      const roles = planStrategy(s, ctx, advice).steps.map((x) => x.role);
      const buys = roles.findIndex((r) => r === "discover_people" || r === "people_at_companies");
      assertFalse(buys >= 0 && !roles.slice(0, buys).includes("verify_company"), `${strategy}: ${roles.join(" → ")}`);
    }
  }
});

// ── PILOT CAPS (docs/benchmarks/atlas-pilot/PILOT_PLAN.md states these numbers) ──

Deno.test("pilot · one and three companies: the worst case is priced, bought in order and never exceeded", async () => {
  for (const [count, worst] of [[1, 0.02639], [3, 0.05039]] as const) {
    const r = await qualify(SCENARIOS, { count, exclusions: NORTHWIND, ground: reader() });
    assertEquals(r.plan.steps.map((x) => x.capability), ["apify.linkedin_company_search", "apify.linkedin_company_record", "apify.website_business_model"]);
    assertEquals([count, r.plan.estimate.apifyUsd, r.plan.estimate.leadoceanRecords], [count, worst, 0]);
    assert(r.run!.spend.apifyUsd <= r.plan.estimate.apifyUsd);
  }
});
