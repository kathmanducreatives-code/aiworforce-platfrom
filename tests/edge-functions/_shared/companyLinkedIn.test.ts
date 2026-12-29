// Company LinkedIn adapter — fixture tests. No provider runs.

import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { normalizeCompanyLinkedIn, enrichCompanyFromLinkedIn, isLinkedInCompanyUrl } from "../../../supabase/functions/_shared/companyBrainResearch/companyLinkedIn.ts";

const URL_ = "https://www.linkedin.com/company/cekura";

const fixture = {
  description: "AI SaaS for revenue teams",
  industry: "Software Development",
  website: "https://cekura.ai",
  employeeCount: "11-50",
  specialties: ["RevOps", "Outbound", "Pipeline"],
  followers: 4200,
  location: "San Francisco, CA",
};

Deno.test("1. fixture normalizes into CompanyLinkedInResearch", () => {
  const r = normalizeCompanyLinkedIn(fixture, URL_);
  assertEquals(r.linkedin_url, URL_);
  assertEquals(r.industry, "Software Development");
  assertEquals(r.employee_count, "11-50");
  assertEquals(r.website, "https://cekura.ai");
  assertEquals(r.followers, "4200");
  assert(r.specialties.includes("RevOps"));
  assert(r.locations.includes("San Francisco, CA"));
});

Deno.test("2. sparse row → low confidence + missing_evidence, nothing invented", () => {
  const r = normalizeCompanyLinkedIn({ description: "" }, URL_);
  assertEquals(r.confidence, "low");
  assert(r.missing_evidence.includes("industry"));
  assert(r.missing_evidence.includes("employee count"));
  assertEquals(r.industry, "");
  assertEquals(r.employee_count, "");
});

Deno.test("3. only linkedin.com/company/ URLs accepted", () => {
  assert(isLinkedInCompanyUrl(URL_));
  assert(!isLinkedInCompanyUrl("https://linkedin.com/in/jane"));
  assert(!isLinkedInCompanyUrl("https://example.com/company/x"));
});

Deno.test("4. LinkedIn is optional — absent URL skips without a provider call", async () => {
  let called = false;
  const r = await enrichCompanyFromLinkedIn({ companyUrl: "" }, { runApifyActor: async () => { called = true; return []; } });
  assertEquals(r.ok, false);
  assertEquals(r.reason, "no_company_linkedin_url");
  assertEquals(called, false);
});

Deno.test("5. one approved actor, its documented input, one company, one run", async () => {
  const calls: Array<{ actor: string; input: unknown }> = [];
  const read = (actorId?: (env: string, fb: string) => string) => enrichCompanyFromLinkedIn({ companyUrl: `${URL_}/?trk=x` }, {
    actorId, runApifyActor: async (actor, input) => { calls.push({ actor, input }); return [fixture]; },
  });
  assertEquals((await read()).ok, true);
  assertEquals(calls, [{ actor: "harvestapi/linkedin-company", input: { companies: [URL_] } }]);
  // An override whose input nobody here knows cannot be paid for on a guess.
  assertEquals((await read(() => "curious_coder/linkedin-company-scraper")).actor_used, "harvestapi/linkedin-company");
});

Deno.test("5b. a failed or empty read is not bought again", async () => {
  let n = 0;
  const empty = await enrichCompanyFromLinkedIn({ companyUrl: URL_ }, { runApifyActor: async () => { n++; return []; } });
  assertEquals([empty.ok, empty.error, n], [false, "no_company_returned", 1]);
  const threw = await enrichCompanyFromLinkedIn({ companyUrl: URL_ }, { runApifyActor: async () => { n++; throw new Error("apify_timeout"); } });
  assertEquals([threw.ok, threw.error, n], [false, "apify_timeout", 2]);
});

Deno.test("5c. company size is the declared band, never the member count", () => {
  const r = normalizeCompanyLinkedIn({ name: "Cekura", employeeCount: 48, employeeCountRange: { start: 11, end: 50 } }, URL_);
  assertEquals([r.company_size, r.employee_count], ["11-50", "48"]);
  assertEquals(normalizeCompanyLinkedIn({ name: "Cekura", employeeCount: 48 }, URL_).company_size, "");
});

Deno.test("6. unconfigured provider → honest skip", async () => {
  const r = await enrichCompanyFromLinkedIn({ companyUrl: URL_ }, {});
  assertEquals(r.reason, "apify_not_configured");
});
