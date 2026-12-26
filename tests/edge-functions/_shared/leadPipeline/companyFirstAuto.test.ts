// AUTO IS COMPANY-FIRST (quality audit, 2026-12-26). The real planner, no provider: whatever the request
// and whichever flags are on, Agentory never buys a contact before that contact's company is checked.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { routing } from "../../../../scripts/dev/quality-benchmark/atlas.ts";

const rows = routing();
const at = (request: string, companySearch: boolean, reviewOnly: boolean) => rows.find((r) => r.request === request && r.companySearch === companySearch && r.reviewOnly === reviewOnly)!;

Deno.test("auto · no combination of request, flag and review-only buys contacts before companies are checked", () => {
  assertEquals(rows.length, 16);
  for (const r of rows) assertFalse(r.contactsBeforeCheck, JSON.stringify(r));
});

Deno.test("auto · founders at manufacturers: company search → record → LeadOcean by domain, once company search is on", () => {
  assertEquals(at("founders", true, true).steps, ["apify.linkedin_company_search", "apify.linkedin_company_record", "leadocean.people_by_domain"]);
});

Deno.test("auto · company search off: the plan is blocked, nothing is priced, and the user is asked", () => {
  const r = at("founders", false, true);
  assertEquals([r.status, r.usd, r.records], ["blocked", 0, 0]);
  assert(r.question?.includes("buys contacts before their companies are checked"), String(r.question));
});
