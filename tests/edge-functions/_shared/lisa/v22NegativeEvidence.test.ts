// LISA V2.2 · NEGATIVE EVIDENCE: a quotation that is GENUINE (found verbatim on the page) but does not
// support the normalised claim must not become that claim. (Fixtures here are short passages; the full
// verbatim Bayer / Framery announcements replace the reconstructed pages once supplied.)
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { companyHeadcount, parseEventFacts, validateFact } from "../../../../supabase/functions/_shared/lisa/eventFacts.ts";

const FRAMERY_TEXT = "Framery starts manufacturing in Zeeland, Michigan. Framery's US team currently numbers approximately 30 people " +
  "and is expected to grow to approximately 40 by the end of 2027. Framery expects its US team to grow to about 40 people by 2027. " +
  "Framery employs about 40 people in the US. The investment is less than EUR 1 million. The plant will employ 250 workers. " +
  "Bayer employs approximately 88,000 people worldwide. The announcement was made in 2024.";
const page = { text: FRAMERY_TEXT, url: "https://www.framery.com/en/news/x", host: "framery.com" };
const fact = (field: string, value: unknown, excerpt: string, o: Record<string, unknown> = {}) =>
  validateFact({ field, value, unit: null, scope: "global", precision: null, what: null, entity: null, excerpt, ...o }, page);

Deno.test("negative 1 · Framery's PROJECTED US workforce of 40 never becomes its current employee count — whatever scope the model claims", () => {
  for (const scope of ["global", "company", "country", "unspecified"]) {
    const r = fact("employee_count", 40, "Framery's US team currently numbers approximately 30 people and is expected to grow to approximately 40 by the end of 2027.", { scope });
    assertEquals(r, { ok: false, reason: "projected_not_current" }, `scope ${scope}`);
    const r2 = fact("employee_count", 40, "Framery expects its US team to grow to about 40 people by 2027.", { scope });
    assertEquals(r2, { ok: false, reason: "projected_not_current" }, `scope ${scope}`);
  }
});

Deno.test("negative 2 · the CURRENT 30 in the same sentence is kept — but as a partial scope, never the company's size", () => {
  const r = fact("employee_count", 30, "Framery's US team currently numbers approximately 30 people and is expected to grow to approximately 40 by the end of 2027.", { scope: "global" });
  assert(r.ok);
  assert(r.fact.scope !== "global" && r.fact.scope !== "company", `scope ${r.fact.scope}`);
  assertEquals(r.fact.qualifier, "approximate");
  const c = fact("employee_count", 30, "Framery's US team currently numbers approximately 30 people and is expected to grow to approximately 40 by the end of 2027.", { scope: "company" });
  assert(c.ok);
  assertEquals(c.fact.scope, "country", "a claimed 'company' scope on a US-team number is downgraded");
});

Deno.test("negative 3 · a US headcount claimed as 'company' is downgraded to country; companyHeadcount never returns it", () => {
  const r = fact("employee_count", 40, "Framery employs about 40 people in the US.", { scope: "company" });
  assert(r.ok);
  assertEquals(r.fact.scope, "country");
  const facts = parseEventFacts({ facts: [{ field: "employee_count", value: 40, unit: null, scope: "company", precision: null, what: null, entity: null,
    excerpt: "Framery employs about 40 people in the US." }] }, { ...page, truncated: false, source_class: "official_announcement", read_at: "2026-12-09T00:00:00Z", model: "t" });
  assertEquals(companyHeadcount(facts, "Framery"), null);
});

Deno.test("negative 4 · a planned plant workforce is not an employee count (it may be planned_jobs, marked planned)", () => {
  assertEquals(fact("employee_count", 250, "The plant will employ 250 workers.", { scope: "site" }), { ok: false, reason: "projected_not_current" });
  const pj = fact("planned_jobs", 250, "The plant will employ 250 workers.", { scope: "site" });
  assert(pj.ok, JSON.stringify(pj));
  assertEquals(pj.fact.qualifier, "planned");
});

Deno.test("negative 5 · comparators and precision survive: 'less than EUR 1 million' is an upper bound; a year is not a day", () => {
  const inv = fact("investment", 1_000_000, "The investment is less than EUR 1 million.", { unit: "EUR", scope: null });
  assert(inv.ok);
  assertEquals([inv.fact.qualifier, inv.fact.unit], ["less_than", "EUR"]);
  const d = fact("announcement_date", "2024-03-15", "The announcement was made in 2024.", { scope: null, precision: "day" });
  assert(!d.ok || d.fact.precision === "year", JSON.stringify(d));
});

Deno.test("negative 6 · a genuine global headcount keeps its scope and comparator (the positive control)", () => {
  const r = fact("employee_count", 88_000, "Bayer employs approximately 88,000 people worldwide.", { scope: "global" });
  assert(r.ok);
  assertEquals([r.fact.scope, r.fact.qualifier], ["global", "approximate"]);
  const site = fact("employee_count", 88_000, "Bayer employs approximately 88,000 people worldwide.", { scope: "site" });
  assert(site.ok && site.fact.scope === "unspecified", "a claimed site scope the passage does not state is not kept");
});
