// TWO-SOURCE INDUSTRY VERIFICATION (2026-12-26): the company record AND the company's own website, or pending.
// Real planner, run and eligibility engine; synthetic provider answers; no network, no model.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CASES, context, evaluate, runSector, sectorSpec, SECTORS } from "../../../../scripts/dev/quality-benchmark/industry.ts";
import { labelAgrees, ownWords, sectorOf, verifyIndustry } from "../../../../supabase/functions/_shared/leadPipeline/industryEvidence.ts";
import { authorityForEvidence } from "../../../../supabase/functions/_shared/evidenceAuthority.ts";
import { planStrategy } from "../../../../supabase/functions/_shared/leadPipeline/strategy.ts";
import { readPipelineFlags } from "../../../../supabase/functions/_shared/leadPipeline/service.ts";
import { leadOceanAdapter } from "../../../../supabase/functions/_shared/discoveryProviders/adapters/leadocean.ts";
import { loPage, loPerson, mockFetch, noSleep } from "../discoveryProviders/fixtures.ts";

globalThis.fetch = (() => { throw new Error("no network in offline tests"); }) as typeof fetch;
const says = (sector: Parameters<typeof ownWords>[0], name: string, text: string) => ownWords(sector, name, [{ url: "https://x.example/", text }]).says;

Deno.test("two-source industry · off by default, and then every plan and hash is what it was", () => {
  assertEquals(readPipelineFlags(() => undefined).twoSourceIndustry, false);
  assertEquals(readPipelineFlags((k) => k === "LEAD_PIPELINE_TWO_SOURCE_INDUSTRY" ? "true" : undefined).twoSourceIndustry, true);
  const spec = sectorSpec("Manufacturing");
  const off = planStrategy(spec, context({ twoSource: false, reviewOnly: true }));
  const { twoSourceIndustry: _gone, ...before } = context({ twoSource: false, reviewOnly: true });
  assertEquals(off.planHash, planStrategy(spec, before).planHash);
  assertEquals(planStrategy(spec, context({ twoSource: false })).status, "blocked", "strict manufacturing still blocks");
});

Deno.test("two-source industry · on, the plan names both sources, prices the pages and binds them to the approval", () => {
  for (const s of SECTORS) {
    const p = planStrategy(sectorSpec(s), context({ twoSource: true }));
    assertEquals([s, p.status], [s, "ready"]);
    assertEquals(p.steps.map((x) => x.capability), ["apify.linkedin_company_search", "apify.linkedin_company_record", "apify.website_business_model"]);
    const route = p.requirementRoutes.find((r) => r.dimension === "industry")!;
    assertEquals([route.route, route.checkedBy], ["checked", ["apify.linkedin_company_record", "apify.website_business_model"]]);
    assert(p.estimate.apifyUsd <= 0.25);
  }
  assertEquals(planStrategy(sectorSpec("Craft brewing"), context({ twoSource: true })).status, "blocked");
});

Deno.test("two-source industry · across four sectors no wrong company qualifies and no company is rejected on industry", async () => {
  const off = await evaluate(false), on = await evaluate(true);
  assertEquals(off.map((x) => x.qualified), [0, 0, 0, 0]);
  assertEquals(on.map((x) => x.qualified), [3, 2, 2, 2]);
  assertEquals(on.map((x) => x.wronglyQualified), [0, 0, 0, 0]);
  assertEquals(on.map((x) => x.fittingRejected), [0, 0, 0, 0]);
  assertEquals(on.map((x) => x.rejected), off.map((x) => x.rejected), "only the company outside the US is rejected, on its headquarters");
});

Deno.test("two-source industry · each verified lead carries the label, a verbatim quote and its page", async () => {
  const r = await runSector("Manufacturing", { twoSource: true });
  const good = r.leads.filter((l) => l.verdict === "eligible");
  for (const l of good) {
    assertEquals(l.industry!.status, "verified");
    assert(l.case.page!.includes(l.industry!.quote!), "the quote is a piece of the page");
    assertEquals([l.industry!.label, l.industry!.url], [l.case.label, `https://${l.case.slug}.example/`]);
  }
  assertEquals(r.leads.find((l) => l.case.slug === "brightmoss")!.industry!.status, "record_only");
  assertEquals(r.leads.find((l) => l.case.slug === "dunmore")!.industry!.status, "contradicted");
});

Deno.test("two-source industry · a page is bought only where the record already agrees, and only for the record's own site", async () => {
  const r = await runSector("Distribution", { twoSource: true });
  const hosts = r.calls.filter((x) => x.actor === "apify_website_content").flatMap((x) => (x.input.startUrls as { url: string }[]).map((u) => new URL(u.url).host));
  assertFalse(hosts.includes("claybrick.example"), "a maker's label cannot support distribution");
  assertEquals(new Set(hosts).size, 4);
  // The site now redirects to someone else: their words are not this company's.
  const moved = await runSector("Manufacturing", { twoSource: true, cases: [{ ...CASES.Manufacturing[0], servedFrom: "https://other.example/" }] });
  assertEquals(moved.leads.map((l) => [l.verdict, l.industry!.status]), [["pending", "record_only"]]);
  // The site is about another company.
  const other = await runSector("Manufacturing", { twoSource: true, cases: [CASES.Manufacturing.find((x) => x.slug === "moved")!] });
  assertEquals(other.leads.map((l) => [l.verdict, l.industry!.status]), [["pending", "record_only"]]);
});

function people() {
  const f = mockFetch({ "POST /v1/search": [{ body: loPage([loPerson({ id: "1", name: "Ada Quill", title: "Founder", company: "Oakridge Fasteners", domain: "oakridge.example", industry: "Machinery Manufacturing", employees: 60 } as never)]) }] });
  return { calls: f.calls, adapter: leadOceanAdapter({ apiKey: "offline-test-key", fetch: f.fetch, sleep: noSleep, now: () => new Date("2026-12-26T12:00:00Z") }) };
}

Deno.test("contacts · bought only when asked for, after the company is proven, and only at proven companies", async () => {
  const lo = people();
  const r = await runSector("Manufacturing", { twoSource: true, roles: ["Founder"], leadocean: lo.adapter });
  assertEquals(r.plan.steps.map((s) => s.capability), ["apify.linkedin_company_search", "apify.linkedin_company_record", "apify.website_business_model", "leadocean.people_by_domain"]);
  assertEquals(r.run!.steps.map((s) => s.capability), r.plan.steps.map((s) => s.capability), "the run buys in the planned order");
  assertEquals(lo.calls.length, 1);
  const sent = JSON.stringify(lo.calls[0]);
  for (const x of CASES.Manufacturing) assertEquals([x.slug, sent.includes(`${x.slug}.example`)], [x.slug, ["oakridge", "harlan", "vesta"].includes(x.slug)]);

  const none = people();
  const companies = await runSector("Manufacturing", { twoSource: true, leadocean: none.adapter });
  assertEquals([companies.run!.status, none.calls.length, companies.run!.spend.leadoceanRecords], ["completed", 0, 0], "companies were asked for: no contact is bought");
});

Deno.test("contacts · nothing proven, or no authorised contact source: nobody is looked up", async () => {
  const lo = people();
  const r = await runSector("Manufacturing", { twoSource: true, roles: ["Founder"], leadocean: lo.adapter, cases: CASES.Manufacturing.filter((x) => !["oakridge", "harlan", "vesta"].includes(x.slug)) });
  assertEquals(lo.calls.length, 0);
  assertEquals(r.run!.steps.at(-1)!.status, "skipped");
  const blocked = await runSector("Manufacturing", { twoSource: true, roles: ["Founder"] });
  assertEquals([blocked.plan.status, blocked.calls.length], ["blocked", 0]);
});

Deno.test("company search rows without a website use the address on the company's own record", async () => {
  const lo = people();
  const r = await runSector("Manufacturing", { twoSource: true, roles: ["Founder"], leadocean: lo.adapter, searchHasWebsite: false });
  assertEquals(r.leads.filter((l) => l.verdict === "eligible").length, 3);
  assert(JSON.stringify(lo.calls[0]).includes("oakridge.example"));
});

Deno.test("own words · who the sentence is about decides", () => {
  assertEquals(says("manufacturing", "Acme Tools", "Acme Tools is a supplier to manufacturers across the Midwest."), "silent");
  assertEquals(says("manufacturing", "Acme Tools", "We help companies manufacture better products."), "silent");
  assertEquals(says("manufacturing", "Acme Tools", "We don't just build robots, we shape the future of manufacturing."), "silent");
  assertEquals(says("manufacturing", "Acme Tools", "We do not manufacture any product ourselves."), "no");
  assertEquals(says("manufacturing", "Standard Motor Products", "With over 100 years in business, SMP is a leading independent manufacturer and distributor of parts."), "yes");
  assertEquals(says("manufacturing", "WEBER Industries", "WEBER Industries is a manufacturer of pumps."), "yes");
  assertEquals(says("distribution", "Acme Tools", "Our tools are sold through distributors."), "silent");
  assertEquals(says("contracting", "Acme Tools", "Marketing for contractors that works."), "no");
  assertEquals(says("contracting", "Acme Tools", "The grant allowed Acme Tools to construct new buildings."), "silent");
  assertEquals(says("contracting", "R. Yoder Construction", "We are a full-service construction company located in Nappanee, IN."), "yes");
});

Deno.test("the rule needs both sources, an identity-proven record and a plain sector", () => {
  assertEquals(["manufacturers", "Manufacturing companies", "wholesale distribution", "Field Services", "contractors"].map(sectorOf), ["manufacturing", "manufacturing", "distribution", "field_services", "contracting"]);
  for (const v of ["industrial distribution", "software for manufacturers", "aerospace manufacturing", "B2B SaaS", ""]) assertEquals([v, sectorOf(v)], [v, null]);
  assertEquals([labelAgrees("manufacturing", "Wholesale"), labelAgrees("distribution", "Wholesale Machinery"), labelAgrees("contracting", null)], [false, true, false]);
  const now = new Date("2026-12-26T12:00:00Z"), page = [{ url: "https://acme.example/", text: "Acme Tools is a manufacturer of tools." }];
  const item = { evidence_id: "r1", company_key: null, dimension: "industry", value: "Machinery Manufacturing", status: "plausible", source: { provider: "apify", actor: "apify_linkedin_company_details", provider_call_id: null, url: null, excerpt: null },
    method: "provider_field", observed_at: "2026-12-26T00:00:00Z", valid_until: null, confidence: "low", derived_from: [], mission_id: null, origin: "provider" } as never;
  const rec = { item, identityProven: true, name: "Acme Tools", domain: "acme.example" };
  assertEquals(verifyIndustry(["Manufacturing"], rec, page, now).item?.status, "proven");
  assertEquals(verifyIndustry(["Manufacturing"], { ...rec, identityProven: false }, page, now).status, "unknown");
  assertEquals(verifyIndustry(["Manufacturing"], rec, [{ ...page[0], url: "https://elsewhere.example/" }], now).status, "record_only");
  assertEquals(verifyIndustry(["Manufacturing"], { ...rec, item: null }, page, now).status, "website_only");
  assertEquals(authorityForEvidence({ claim: "industry", source: "apify_linkedin_company_details", field: "industry_taxonomy", observed_at: "2026-12-26T00:00:00Z", now }).authority, "plausible", "the label alone still proves nothing");
});
