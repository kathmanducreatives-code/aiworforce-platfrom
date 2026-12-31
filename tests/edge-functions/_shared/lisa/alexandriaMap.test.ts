// Provider answers become LISA records without gaining anything the provider did not say.
// Shapes follow the published examples; every company here is invented.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { chooseWebsite, companiesFromOpenings, filingDifference, mapFormD, mapNewsEvents, mapOpenings, observeOpenings } from "../../../../supabase/functions/_shared/lisa/alexandriaMap.ts";
import { firecrawlSearchCredits } from "../../../../supabase/functions/_shared/lisa/costModel.ts";
import { unitsToRecord } from "../../../../supabase/functions/_shared/lisa/pipeline.ts";
import { POSTING_WINDOW_DAYS } from "../../../../supabase/functions/_shared/lisa/extract.ts";
import type { Observation } from "../../../../supabase/functions/_shared/lisa/types.ts";
import { eventInstance, verify } from "../../../../supabase/functions/_shared/lisa/verify.ts";

const ABOUT = { name: "Tarn Valley Machining", domain: "tarnvalley.example" };
const NOW = new Date("2026-12-30T00:00:00Z");
const event = (attributes: Record<string, unknown>, article: Record<string, unknown> | null = {}, owner = ABOUT.domain) => ({
  data: [{ id: "e", type: "news_event", attributes, relationships: { company1: { data: { id: "c", type: "company" } }, most_relevant_source: { data: article ? { id: "a", type: "news_article" } : null } } }],
  included: [{ id: "c", type: "company", attributes: { domain: owner } }, ...(article ? [{ id: "a", type: "news_article", attributes: { url: "https://www.ohiobuilds.example/x", title: "", published_at: "2026-12-06T10:00:00Z", ...article } }] : [])],
});
const OPENS = "Tarn Valley Machining will open a new plant in Dayton, Ohio next spring.";
const ctx = { watchTitles: ["Account Executive"], now: NOW, windowDays: 60 };

Deno.test("website: one exact name only, and a bad address is not an address", () => {
  assertEquals(chooseWebsite("Tarn Valley", [{ name: "Tarn Valley, Inc.", domain: "tarnvalley.example" }]), { website: "tarnvalley.example", why: "exact_name" });
  assertEquals(chooseWebsite("Tarn Valley", [{ name: "Tarn Valley", domain: "a.example" }, { name: "Tarn Valley LLC", domain: "b.example" }]).why, "several_companies");
  assertEquals(chooseWebsite("Tarn Valley", [{ name: "Tarn Valley Foods", domain: "a.example" }]).why, "no_exact_name");
  for (const bad of [null, {}, "x", [null], [{ name: "Tarn Valley", domain: "not a site" }], [{ name: "Tarn Valley" }]]) assertEquals(chooseWebsite("Tarn Valley", bad).website, null);
  assertEquals(chooseWebsite("", [{ name: "", domain: "a.example" }]).website, null);
});

Deno.test("website: a page of the same site is not a second company, another address still is", () => {
  const n = "Tarn Valley", at = (...d: string[]) => chooseWebsite(n, d.map((domain) => ({ name: n, domain })));
  assertEquals(at("about.tarnvalley.example", "tarnvalley.example", "https://www.tarnvalley.example/x").website, "tarnvalley.example");
  for (const two of [["tarnvalley.example", "tarnvalley.test"], ["tarnvalley.example", "nottarnvalley.example"], ["a.tarnvalley.example", "b.tarnvalley.example"]]) assertEquals(at(...two), { website: null, why: "several_companies" });
});

Deno.test("openings: live but old, closed, unwatched and 'no roles given' are four different reasons", () => {
  const post = (id: string, title: string, created_at: string) => ({ id, title, hosted_url: `https://jobs.lever.co/t/${id}`, created_at });
  const rows = mapOpenings("lever", { postings: [post("1", "Senior Account Executive", "2026-12-15T09:28:15Z"), post("2", "Account Executive", "2026-10-19T00:00:00Z"), post("3", "Forklift Driver", "2026-12-15T00:00:00Z"), post("4", "Account Executive", "2026-11-30T23:59:00Z"), post("5", "Account Executive", "2026-11-29T00:00:00Z")] }, { ...ABOUT, board_confirmed: true }).rows;
  const at = { now: NOW, windowDays: POSTING_WINDOW_DAYS };
  const got = observeOpenings([...rows, { ...rows[0], provider_job_id: "6", closed: true }], { ...at, watchTitles: ["Account Executive"] });
  assertEquals([got.rows.map((o) => o.attributes.provider_job_id), got.kept.map((o) => o.provider_job_id), got.left_out], [["1", "4"], ["1", "4"], { outside_date_window: 2, not_a_watched_role: 1, closed: 1 }]);
  assertEquals(observeOpenings(rows, { ...at, watchTitles: [] }).left_out, { outside_date_window: 2, no_watched_roles_given: 3 });
});

Deno.test("events: the article is the source, and its date is not the date the provider found it", () => {
  const m = mapNewsEvents(event({ category: "expands_facilities", article_sentence: OPENS, found_at: "2026-12-20T00:00:00Z", planning: true, confidence: 1 }), ABOUT, "expansion");
  assertEquals(m.left_out, {});
  const o = m.rows[0];
  assertEquals([o.source_domain, o.event_date, o.company_domain, o.source_type], ["ohiobuilds.example", "2026-12-06", ABOUT.domain, "news"]);
  assertEquals([o.attributes.provider_seen_at, o.attributes.planned, o.attributes.facility], ["2026-12-20", "true", "plant"]);
  const undated = mapNewsEvents(event({ article_sentence: OPENS, found_at: "2026-12-20T00:00:00Z" }, { published_at: null }), ABOUT, "expansion").rows[0];
  assertEquals(undated.event_date, null);
});

Deno.test("events: missing parts are counted, never guessed, and a provider category decides nothing", () => {
  const why = (d: unknown, c: "expansion" | "funding" = "expansion") => mapNewsEvents(d, ABOUT, c).left_out;
  assertEquals(why(event({ article_sentence: OPENS }, null)), { no_article: 1 });
  assertEquals(why(event({ article_sentence: OPENS }, {}, "partner.example")), { about_another_company: 1 });
  assertEquals(why(event({ category: "expands_facilities" })), { no_sentence: 1 });
  assertEquals(why(event({ category: "receives_financing", article_sentence: "Tarn Valley Machining held its summer picnic." }), "funding"), { not_an_event: 1 });
  assertEquals(why(event({ article_sentence: "Tarn Valley Machining may open a new plant in Dayton, Ohio." })), { speculative: 1 });
  for (const bad of [null, [], {}, { data: "x" }, { data: [null] }]) assertEquals(mapNewsEvents(bad, ABOUT, "expansion").rows, []);
});

Deno.test("events: another company's plant in the same article is not ours", () => {
  const m = mapNewsEvents(event({ article_sentence: "The county approved two projects." }, { body: "Tarn Valley Machining sponsored the event. Hask Tooling will open a new plant in Toledo, Ohio." }), ABOUT, "expansion");
  assertEquals(m.rows, []);
});

Deno.test("events: a cancellation reaches the signal it cancels, and only that one", () => {
  const signal = mapNewsEvents(event({ article_sentence: OPENS }), ABOUT, "expansion").rows[0];
  const off = event({ article_sentence: "Tarn Valley Machining has scrapped the Dayton project, a spokesperson said." }, { url: "https://solarbrief.example/y" });
  const hit = mapNewsEvents(off, ABOUT, "expansion", signal).rows;
  assertEquals(hit.length, 1);
  const v = verify([signal, hit[0]]);
  assertEquals([v.level, v.retracted], ["contradicted", true]);
  assertEquals(eventInstance(hit[0], "2026-12-30"), eventInstance(signal, "2026-12-30"));
  assertEquals(mapNewsEvents(off, ABOUT, "expansion").rows, []);
  const elsewhere = { ...signal, attributes: { ...signal.attributes, location: "Toledo, Ohio" } };
  assertEquals(mapNewsEvents(off, ABOUT, "expansion", elsewhere).rows, []);
});

Deno.test("openings: each board's own fields; an edit date is not a posting date", () => {
  const gh = (x: Record<string, unknown>) => ({ items: [{ id: 7, title: "Account Executive", company_name: "Tarn Valley Machining", location: "Dayton", absolute_url: "https://boards.greenhouse.io/t/7", first_published: "2026-12-10T09:00:00-05:00", updated_at: "2026-12-29T09:00:00-05:00", ...x }] });
  const g = mapOpenings("greenhouse", gh({}), ABOUT).rows[0];
  assertEquals([g.posted_at, g.provider_job_id, g.date_basis], ["2026-12-10", "7", "posted"]);
  assertEquals(mapOpenings("greenhouse", gh({ first_published: null }), ABOUT).rows[0].posted_at, null);
  assertEquals(mapOpenings("greenhouse", gh({ company_name: "Someone Else" }), { ...ABOUT, board_confirmed: true }).left_out, { other_company: 1 });

  const yes = { ...ABOUT, board_confirmed: true };
  const lever = { postings: [{ id: "l", title: "Account Executive", hosted_url: "https://jobs.lever.co/t/l", created_at: "2026-12-01T00:00:00Z", location: "Dayton", commitment: "Full-time" }] };
  assertEquals(mapOpenings("lever", lever, ABOUT).left_out, { board_not_confirmed: 1 });
  assertEquals(mapOpenings("lever", lever, yes).rows[0].employment_type, "Full-time");
  const ashby = (is_listed: boolean) => ({ items: [{ id: "a", title: "Account Executive", job_url: "https://jobs.ashbyhq.com/t/a", published_at: "2026-12-01T00:00:00+00:00", is_listed }] });
  assertEquals([mapOpenings("ashby", ashby(true), yes).rows.length, mapOpenings("ashby", ashby(false), yes).left_out.not_public], [1, 1]);
  const w = mapOpenings("workable", { items: [{ id: 5, title: "Account Executive", url: "https://apply.workable.com/t/j/5/", published_at: "2026-12-01T00:00:00.000Z", state: "closed", location: { city: "Athens", country: "Greece" } }] }, yes).rows[0];
  assertEquals([w.closed, w.location], [true, "Athens, Greece"]);
  // A board of 243 jobs answered with one page: the jobs not read are counted.
  assertEquals([mapOpenings("ashby", { ...ashby(true), total: 243 }, yes).left_out, mapOpenings("ashby", { ...ashby(true), total: 1 }, yes).left_out], [{ on_further_pages: 242 }, {}]);
});

Deno.test("openings: 'first seen' is never told as 'posted', and closed or foreign rows do not count", () => {
  const pl = (attributes: Record<string, unknown>, owner = ABOUT.domain) => ({ data: [{ id: "p", type: "job_opening", attributes: { title: "Account Executive", url: "https://tarnvalley.example/jobs/1", first_seen_at: "2026-12-12T00:00:00Z", posted_at: null, status: null, ...attributes }, relationships: { company: { data: { id: "c", type: "company" } } } }], included: [{ id: "c", type: "company", attributes: { domain: owner } }] });
  const seen = observeOpenings(mapOpenings("predictleads", pl({}), ABOUT).rows, ctx).rows[0];
  assertStringIncludes(seen.description, "first seen on 2026-12-12");
  assert(!/posted/.test(seen.description));
  assertEquals([seen.date_precision, seen.attributes.posted_at, seen.attributes.first_seen_at], ["approximate", null, "2026-12-12"]);
  assertStringIncludes(observeOpenings(mapOpenings("predictleads", pl({ posted_at: "2026-12-11T00:00:00Z" }), ABOUT).rows, ctx).rows[0].description, "on 2026-12-11");
  assertEquals(observeOpenings(mapOpenings("predictleads", pl({ status: "closed" }), ABOUT).rows, ctx).left_out, { closed: 1 });
  assertEquals(mapOpenings("predictleads", pl({}, "other.example"), ABOUT).left_out, { other_company: 1 });
  assertEquals(observeOpenings(mapOpenings("predictleads", pl({ title: "Forklift Driver" }), ABOUT).rows, ctx).left_out, { not_a_watched_role: 1 });
});

Deno.test("openings: similar titles are refused, and found companies carry no size", () => {
  const job = { _id: "h", job_title: "Account Executive", company_name: "Oakfin Payroll", company_link: "https://www.oakfin.example/", "company_data.linkedin_link": "https://linkedin.com/company/oakfin", company_size: "51-200", application_link: "https://oakfin.example/jobs/1", date_posted: "2026-12-15", expired: false, locations: ["Austin, TX"] };
  assertEquals(mapOpenings("hirebase", { jobs: [job], title_fallback: ["Sales"] }, null), { rows: [], left_out: { similar_title_only: 1 } });
  const m = mapOpenings("hirebase", { jobs: [job, { ...job, _id: "h2" }, { ...job, _id: "h3", company_link: null }] }, null);
  const found = companiesFromOpenings(m.rows, NOW.toISOString());
  assertEquals(found, [{ recordId: "h", retrievedAt: NOW.toISOString(), name: "Oakfin Payroll", domain: "oakfin.example", linkedinUrl: "https://linkedin.com/company/oakfin" }]);
});

// Hirebase's own API schema with the changes Firecrawl documents (flat LinkedIn link, `duplicates`, `expired`). Invented values.
const HIREBASE = {
  _id: "68a1", job_title: "Plant Manager", job_title_raw: "Plant Manager - 2nd Shift (m/f)", description: "<p>Run the <b>stamping</b> plant.</p><ul><li>Safety &amp; quality</li></ul>",
  application_link: "https://careers.oakfin.example/jobs/77", company_name: "Oakfin Metals", company_slug: "oakfin-metals", company_link: "oakfin.example", company_logo: "https://cdn.example/o.png", "company_data.linkedin_link": "https://www.linkedin.com/company/oakfin-metals",
  company_data: { description_summary: "Makes parts.", size_range: { min: 201, max: 500 }, industries: ["Manufacturing"], subindustries: [], type: null, is_recruiting_agency: false, is_3rd_party_agency: null },
  job_type: "Full Time", location_type: "In-Person", location_raw: "Multiple",
  locations: [{ city: "Toronto", region: "Ontario", country: "Canada", coordinates: { type: "Point", coordinates: [-79, 43] }, bbox: [1, 2, 3, 4], address: "x" }, { city: null, region: "Ohio", country: "United States" }, { city: "Dayton", region: "Ohio", country: "United States" }],
  salary_range: null, salary_range_rejected: { min: 1 }, salary_flags: [], yoe_range: null, recruiter_agency: false, date_posted: "2026-12-20", job_board: "greenhouse", expired: false,
  duplicates: [{ _id: "68a2", locations: [{ city: "Dayton", region: "Ohio", country: "United States" }] }],
};
const hire = (x: Record<string, unknown> = {}, root: Record<string, unknown> = {}, country?: string) => mapOpenings("hirebase", { jobs: [{ ...HIREBASE, ...x }], total_count: 1, page: 1, ...root }, null, country);

Deno.test("Hirebase as it is documented: one opening, one company, the right place, no markup", () => {
  const m = hire({}, {}, "United States"), o = m.rows[0];
  assertEquals([m.rows.length, m.left_out], [1, {}], "a folded duplicate is not a second opening");
  assertEquals([o.company, o.company_domain, o.company_linkedin, o.title, o.url, o.posted_at, o.employment_type, o.provider_job_id, o.closed],
    ["Oakfin Metals", "oakfin.example", "https://www.linkedin.com/company/oakfin-metals", "Plant Manager", "https://careers.oakfin.example/jobs/77", "2026-12-20", "Full Time", "68a1", false]);
  assertEquals([o.location, hire().rows[0].location, hire({}, {}, "Brazil").rows[0].location], ["Ohio, United States", "Toronto, Ontario, Canada", "Toronto, Ontario, Canada"]);
  assertEquals([hire({ locations: ["Toronto, Canada", "Austin, TX, United States"] }, {}, "united states").rows[0].location, hire({ locations: [] }).rows[0].location, hire({ locations: null }).rows[0].location], ["Austin, TX, United States", null, null]);
  assertEquals(o.description, "Run the stamping plant. Safety & quality");
  const seen = observeOpenings(m.rows, { ...ctx, watchTitles: ["Plant Manager"] });
  assertEquals([seen.rows.length, seen.rows[0].source_type], [1, "provider_structured"]);
  assert(!/201|500|Manufacturing|Makes parts/.test(JSON.stringify([m, seen, companiesFromOpenings(seen.kept, NOW.toISOString())])), "what Hirebase says about the company is not carried over");
});

Deno.test("Hirebase: an agency's advert is not the company hiring; an empty fallback is not a fallback", () => {
  for (const x of [{ recruiter_agency: true }, { "company_data.is_recruiting_agency": true }, { company_data: { is_recruiting_agency: true } }]) assertEquals(hire(x).left_out, { recruiting_agency: 1 });
  for (const v of [false, null, undefined]) assertEquals(hire({ recruiter_agency: v }).rows.length, 1);
  assertEquals([hire({}, { title_fallback: [] }).rows.length, hire({}, { title_fallback: ["Manager"] }).left_out], [1, { similar_title_only: 1 }]);
  assertEquals(hire({ "company_data.linkedin_link": null, company_data: { linkedin_link: "https://www.linkedin.com/company/o" } }).rows[0].company_linkedin, "https://www.linkedin.com/company/o");
});

Deno.test("filing: the company's own word, joined to its raise, with no officer and no false contradiction", () => {
  const search = { results: [{ accession_number: "1", issuer_name: "Tarn Valley Machining, Inc.", filing_date: "2026-11-24", filing_index_url: "https://www.sec.gov/x", business_state: "OH" }, { accession_number: "2", issuer_name: "Tarn Valley Fund I LP", filing_date: "2026-11-24", filing_index_url: "https://www.sec.gov/y" }] };
  const notice = { accession_number: "1", industry_group: "Manufacturing", date_of_first_sale: "2026-11-18", total_offering_amount: 5_000_000, total_amount_sold: 3_000_000, related_persons: [{ name: "Jordan Placeholder" }], issuer: { phone: "555-0100" } };
  const news = { category: "funding", company_name: ABOUT.name, attributes: { round: "series-a", amount_usd_m: 12 }, source_type: "news", source_domain: "n.example", negation: null, event_date: "2026-11-20" } as unknown as Observation;
  const m = mapFormD(search, ABOUT, news, notice);
  assertEquals([m.rows.length, m.left_out], [1, { other_company: 1 }]);
  const f = m.rows[0], v = verify([news, f]);
  assertEquals([v.level, v.independent_sources], ["self_reported", 1]);
  assertEquals(eventInstance(f, "2026-12-30"), eventInstance(news, "2026-12-30"));
  assertEquals([f.event_date, f.date_precision, f.attributes.amount_usd_m], ["2026-11-18", "day", null]);
  assert(!/Placeholder|555/.test(JSON.stringify(f)));
  assertStringIncludes(filingDifference(news, f)!, "may be another filing");
  assertEquals(mapFormD(search, ABOUT, news).rows[0].date_precision, "approximate");
  assertEquals(mapFormD(search, ABOUT, news, { ...notice, industry_group: "Pooled Investment Fund" }).left_out, { fund_not_company: 1, other_company: 1 });
  assertEquals(mapFormD(search, ABOUT, news, { ...notice, accession_number: "9" }).rows[0].attributes.filing_offered_usd_m, null);
});

Deno.test("cost cap: a request that broke after sending counts at its maximum, not as free", () => {
  const worst = firecrawlSearchCredits(5, 2);
  for (const e of ["timeout", "transport_error", "provider_threw", "http_502", "http_408", "invalid_response"]) assertEquals(unitsToRecord(0, worst, e), worst, e);
  for (const e of ["http_429", "unauthorized", "payment_required", "not_configured", "http_404", null]) assertEquals(unitsToRecord(0, worst, e), 0, String(e));
  assertEquals(unitsToRecord(2, worst, "invalid_response"), 2);
});
