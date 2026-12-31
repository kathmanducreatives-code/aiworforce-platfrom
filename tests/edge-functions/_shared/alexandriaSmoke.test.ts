// The script a person runs for the first real calls. Every answer here is invented.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CAP, contextFor, type Inputs, type Io, main, plans, shape, websiteCheck } from "../../../scripts/alexandria-smoke/run.ts";
import { overlaps } from "../../../scripts/alexandria-smoke/quality.ts";
import { pilots, SENT } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/contract.ts";
import { byId, CATALOGUE, providerOf } from "../../../supabase/functions/_shared/discoveryProviders/alexandria/catalogue.ts";

const inputs = JSON.parse(await Deno.readTextFile(new URL("../../../scripts/alexandria-smoke/inputs.example.json", import.meta.url))) as Inputs;
const TERMS = `--terms-accepted=${[...new Set(pilots().map((c) => providerOf(c.id)))].join(",")}`;
type Call = { provider: string; capability: string; options: Record<string, unknown> };
function io(reply: (c: Call, n: number) => unknown | "lost", o: { yes?: boolean; journal?: string } = {}) {
  const w = { sent: [] as { id: string; call: Call; journal: string }[], said: [] as string[], keys: 0, journal: o.journal ?? "[]", report: null as unknown, asked: [] as string[] };
  const x: Io = {
    say: (s) => { w.said.push(s); }, key: () => { w.keys++; return "fc-SECRETKEY"; }, confirm: (_q, a) => { w.asked.push(a); return o.yes ?? true; },
    load: () => JSON.parse(w.journal), save: (r) => { w.journal = JSON.stringify(r); }, report: (r) => { w.report = r; }, now: () => new Date("2026-12-30T10:00:00Z"),
    fetch: (_u, i) => { const call = JSON.parse(i.body!).alexandria as Call; w.sent.push({ id: i.headers["x-request-id"], call, journal: w.journal }); const r = reply(call, w.sent.length); return r === "lost" ? Promise.reject(new Error("lost")) : Promise.resolve(new Response(JSON.stringify(r))); },
  };
  return { w, x };
}
const ok = (c: Call) => { const k = byId(`${c.provider}/${c.capability}`)!, n = k.unit === "record" ? Number(c.options.limit) : 1; return { data: { alexandria: [{ creditsCost: k.credits * n, data: { data: [{ id: "PRIVATE VALUE", when: "2026-01-02" }] } }] } }; };

Deno.test("dry run by default: shows the cost, sends nothing, asks for no key", async () => {
  const { w, x } = io(() => { throw new Error("must not send"); });
  assertEquals(await main([], inputs, x), 0);
  assertEquals([w.sent.length, w.keys, w.asked.length, w.journal], [0, 0, 0, "[]"]);
  assert(w.said.some((s) => s.startsWith("At most 64 more credits")));
});

Deno.test("the plan uses every pilot tool once and fits the cap", async () => {
  const p = await plans(inputs, "all");
  assertEquals(p.flatMap((x) => x.capabilities).sort(), pilots().map((c) => c.id).sort());
  assertEquals([p.reduce((n, x) => n + x.maxCredits, 0), p.flatMap((x) => x.skipped).length, CAP], [64, 0, 80]);
  assertEquals((await plans(inputs, "first"))[0].maxCredits, 1);
});

Deno.test("nothing is spent without the terms, the typed confirmation, or with an unknown option", async () => {
  for (const [args, yes] of [[["--live=all"], true], [["--live=all", TERMS], false], [["--live=everything", TERMS], true], [["--live=all", TERMS, "--max=500"], true], [["--live"], true]] as [string[], boolean][]) {
    const { w, x } = io(() => { throw new Error("must not send"); }, { yes });
    assert(await main(args, inputs, x) !== 0, args.join(" "));
    assertEquals([w.sent.length, w.journal], [0, "[]"]);
  }
});

Deno.test("contract check: free lookups only, and any difference stops", async () => {
  const page = (c: Call, change = 0) => ({ data: { alexandria: [{ creditsCost: 0, data: { items: CATALOGUE.filter((k) => providerOf(k.id) === (c.options.providers as string[])[0]).map((k) => ({ execute: { provider: providerOf(k.id), capability: k.id.slice(providerOf(k.id).length + 1) }, creditsCost: k.credits + change, perRecord: k.unit === "record", options: Object.fromEntries((SENT[k.id] ?? []).map((o) => [o, {}])) })) } }] } });
  const a = io((c) => page(c)); assertEquals(await main(["--contract"], inputs, a.x), 0);
  assert(a.w.sent.every((s) => s.call.provider === "firecrawl" && s.call.capability === "find-tools"));
  assertEquals(await main(["--contract"], inputs, io((c) => page(c, 1)).x), 1);
  const down = io(() => "lost"); assertEquals(await main(["--contract"], inputs, down.x), 1);
  assert(!down.w.said.some((s) => s.startsWith("missing")) && down.w.said.some((s) => s.startsWith("not_checked")));
  // The answer of 30 December: Hirebase says it is not per record. Known, counted at the higher price, not a stop.
  const real = (c: Call, change = 0) => { const p = page(c, change); for (const i of p.data.alexandria[0].data.items) i.perRecord = false; return p; };
  const known = io((c) => real(c)); assertEquals(await main(["--contract"], inputs, known.x), 0);
  assert(known.w.said.some((s) => s.startsWith("unit_disputed") && s.includes("hirebase")) && known.w.said.at(-1)!.startsWith("All 12 are safe to use: 11 are the same, 1 has"));
  assertEquals(await main(["--contract"], inputs, io((c) => real(c, 1)).x), 1);
  // Tools on the second page are found, and a page pointing at a paid tool is not followed.
  const two = (c: Call, next: unknown) => { const p = page(c.options.p ? { ...c, options: { providers: [c.options.p] } } : c); if (!c.options.p) p.data.alexandria[0].data = { items: [{ id: "other" }], next } as never; return p; };
  const paged = io((c) => two(c, { provider: "firecrawl", capability: "find-tools", options: { p: (c.options.providers as string[])?.[0] } })); assertEquals(await main(["--contract"], inputs, paged.x), 0);
  const lured = io((c) => two(c, { provider: "hirebase", capability: "jobs/search", options: { limit: 10 } })); assertEquals(await main(["--contract"], inputs, lured.x), 1);
  assert(lured.w.sent.every((s) => s.call.provider === "firecrawl"));
  const b = io(() => ({ data: { alexandria: [{ creditsCost: 2, data: { items: [] } }] } })); assertEquals([await main(["--contract"], inputs, b.x), b.w.sent.length], [1, 1]);
});

Deno.test("live: written down before each request, one first credit, then the rest, and a rerun is free", async () => {
  const a = io(ok); assertEquals(await main(["--live=first", TERMS], inputs, a.x), 0);
  assertEquals([a.w.sent.length, a.w.asked], [2, ["SPEND 1"]]);
  for (const s of a.w.sent) assert(s.journal.includes(s.id), "the id is on disk before the request leaves");
  const b = io(ok, { journal: a.w.journal }); assertEquals(await main(["--live=all", TERMS], inputs, b.x), 0);
  assertEquals(b.w.asked, ["SPEND 63"], "the question names what is still to be spent, not what already was");
  assertEquals([b.w.sent.length, (b.w.report as { used_or_held: number }).used_or_held], [10, 64]);
  const c = io(ok, { journal: b.w.journal }); assertEquals([await main(["--live=all", TERMS], inputs, c.x), c.w.sent.length], [0, 0]);
  const shared = JSON.stringify(b.w.report) + b.w.said.join("\n");
  assert(!shared.includes("PRIVATE VALUE") && !shared.includes("SECRETKEY") && !b.w.journal.includes("SECRETKEY"));
});

Deno.test("live: a price above the reviewed one, or a lost answer, ends the test; recovery repeats the same id", async () => {
  const a = io((c) => c.provider === "predictleads" ? { data: { alexandria: [{ creditsCost: 60, data: { data: [1] } }] } } : ok(c));
  assertEquals([await main(["--live=all", TERMS], inputs, a.x), a.w.sent.length, (a.w.report as { used_or_held: number }).used_or_held], [1, 3, 61]);
  const again = io(ok, { journal: a.w.journal }); assertEquals(await main(["--live=all", TERMS], inputs, again.x), 1);
  assertEquals([again.w.sent.length, again.w.asked.length], [0, 0], "61 used and 53 to come would pass 80, so nothing starts");
  assert(again.w.said.at(-1)!.includes(String(CAP)));
  const b = io((c, n) => n === 2 ? "lost" : ok(c)); assertEquals([await main(["--live=all", TERMS], inputs, b.x), b.w.sent.length], [1, 2]);
  const id = b.w.sent[1].id; assert(b.w.said.some((s) => s.includes(`--recover=${id}`)));
  const r = io(ok, { journal: b.w.journal }); assertEquals([await main([`--recover=${id}`, TERMS], inputs, r.x), r.w.sent[0].id], [0, id]);
  assertEquals(await main([`--recover=${id}`], inputs, io(ok, { journal: b.w.journal }).x), 1);
  assertEquals(await main(["--recover=alx_unknown"], inputs, io(ok).x), 1);
});

Deno.test("live, the billing question: Hirebase alone, two jobs, and a lower stated cost is shown, not trusted", async () => {
  const jobs = (creditsCost: number) => () => ({ data: { alexandria: [{ creditsCost, records: 2, data: { jobs: [{ _id: "1" }, { _id: "2" }] } }] } });
  const flat = io(jobs(4)); assertEquals(await main(["--live=unit", "--terms-accepted=hirebase"], inputs, flat.x), 0);
  const line = (flat.w.report as { used_or_held: number; lines: Record<string, unknown>[] });
  assertEquals([flat.w.sent.length, flat.w.asked, line.used_or_held, line.lines[0].credits, line.lines[0].stated_credits, line.lines[0].returned], [1, ["SPEND 8"], 8, 8, 4, 2]);
  assert(flat.w.said.some((s) => s.startsWith("CHECK: Firecrawl stated 4 credits for 2 records")));
  const per = io(jobs(8)); await main(["--live=unit", "--terms-accepted=hirebase"], inputs, per.x);
  assert(!per.w.said.some((s) => s.startsWith("CHECK")));
  const all = io(ok, { journal: per.w.journal }); await main(["--live=all", TERMS], inputs, all.x);
  assert(all.w.sent.every((s) => s.call.provider !== "hirebase"), "not bought twice");
});

Deno.test("after C1 and C2: at most 55 more, 64 together, and C2 is explained by its folded duplicate", async () => {
  // C2 as it went on 31 December: one job with one duplicate inside it, 8 credits. Invented values.
  const c2 = { jobs: [{ _id: "PRIVATE1", job_title: "Plant Manager", company_name: "PRIVATE2", company_link: "private3.example", "company_data.linkedin_link": "https://linkedin.com/company/private4", company_data: { size_range: { min: 51, max: 200 }, industries: ["PRIVATE5"], services: [] }, company_logo: null, application_link: "https://private3.example/1", date_posted: "2026-12-20", locations: [{ country: "United States" }], duplicates: [{ _id: "PRIVATE6" }] }] };
  const reply = (c: Call) => c.provider === "hirebase" ? { data: { alexandria: [{ creditsCost: 8, data: c2 }] } } : ok(c);
  const one = io(reply); await main(["--live=first", TERMS], inputs, one.x);
  const two = io(reply, { journal: one.w.journal }); await main(["--live=unit", TERMS], inputs, two.x);
  const line = (two.w.report as { lines: Record<string, unknown>[] }).lines[0];
  assertEquals([line.credits, line.returned, line.folded_duplicates, line.stated_credits, line.companies], [8, 2, 1, null, 1]);
  const re = io(reply, { journal: two.w.journal }); await main(["--reread"], inputs, re.x);
  const read = (re.w.report as { lines: Record<string, unknown>[] }).lines.find((l) => l.capability === "hirebase/jobs/search")!;
  assertEquals([read.recorded_credits, read.billing], [8, { listed: 1, folded: 1, price: 4, expected: 8, asked_for: 2 }]);
  assertEquals(read.company_fields, ["company_data.industries", "company_data.linkedin_link", "company_data.size_range", "company_link", "company_name"], "names of filled-in fields only");
  assert(re.w.said.some((s) => s.includes("1 listed + 1 folded duplicates, times 4 = 8 credits; 2 asked for")));
  assert(!/PRIVATE|private/.test(JSON.stringify(re.w.report) + re.w.said.join("\n")));
  const dry = io(reply, { journal: two.w.journal }); await main([], inputs, dry.x);
  assert(dry.w.said.some((s) => s === "At most 55 more credits ($0.110). Already used or held: 9. Together at most 64. Hard limit: 80 ($0.160)."));
  assertEquals(dry.w.said.filter((s) => s.startsWith("kept")).map((s) => s.split(/ +/)[2]), ["companyenrich/companies/autocomplete", "lever-co/jobs/postings", "hirebase/jobs/search"]);
  const all = io(reply, { journal: two.w.journal }); assertEquals(await main(["--live=all", TERMS], inputs, all.x), 0);
  assertEquals([all.w.asked, all.w.sent.length, (all.w.report as { used_or_held: number }).used_or_held], [["SPEND 55"], 9, 64]);
  // Ten days later the Lever and Hirebase answers have expired: they cost again, the question says so, and 80 still holds.
  const late = io(reply, { journal: two.w.journal }); late.x.now = () => new Date("2027-01-09T10:00:00Z");
  await main([], inputs, late.x); assert(late.w.said.some((s) => s.startsWith("At most 64 more credits") && s.includes("Together at most 73")));
});

// ── What the first real answers showed (30 December): invented rows in the same shape ──
const LEVER = [["Senior Product Manager", "2026-12-02"], ["Billing Supervisor", "2026-12-04"], ["Account Executive", "2026-10-19"], ["Staff Software Engineer", "2024-09-24"]]
  .map(([title, d], n) => ({ id: `job-${n}`, title, created_at: `${d}T09:28:15Z`, hosted_url: `https://jobs.lever.co/outreach/job-${n}` }));
const NAMES = [{ name: "GitLab", domain: "gitlab.com" }, { name: "GitLab Pages", domain: "pages.example" }, { name: "Gitlab Inc.", domain: "gitlab.example" }];
const first = (c: Call) => ({ data: { alexandria: [c.provider === "lever-co" ? { creditsCost: 1, data: { postings: LEVER } } : { creditsCost: 0, data: NAMES }] } });

Deno.test("each answer is read as its own company, with roles to look for", async () => {
  const steps = (await plans(inputs, "all")).flatMap((p) => p.steps);
  const about = Object.fromEntries(steps.map((s) => [s.capability, contextFor(s, inputs).about?.domain ?? null]));
  assertEquals([about["lever-co/jobs/postings"], about["ashbyhq-com/jobs/jobs"], about["greenhouse-io/jobs/jobs"], about["sec-gov/filings/form_d_search"]], ["outreach.io", "ashbyhq.com", "gitlab.com", "anduril.com"]);
  for (const s of steps) if ("domain" in s.need) assertEquals(contextFor(s, inputs).about?.domain, s.need.domain, s.capability);
  assert(inputs.watch_titles.length > 0);
  const a = io(first); await main(["--live=first", TERMS], inputs, a.x);
  const [web, jobs] = (a.w.report as { lines: Record<string, unknown>[] }).lines;
  assertEquals([jobs.records, jobs.left_out], [1, { not_a_watched_role: 1, outside_date_window: 2 }]);
  assertEquals(web.website, { why: "several_companies", right: null, suggestions: 3, with_this_exact_name: 2, different_addresses: 2, expected_position: 1, others_inside_expected: 0, others_same_word_other_ending: 1 });
});

Deno.test("reread: the stored answers again, with no key, no request and no change", async () => {
  const a = io(first); await main(["--live=first", TERMS], inputs, a.x);
  const later = io(() => { throw new Error("must not send"); }, { journal: a.w.journal }); later.x.now = () => new Date("2027-03-01T00:00:00Z");
  assertEquals([await main(["--reread"], inputs, later.x), later.w.sent.length, later.w.keys, later.w.asked.length, later.w.journal === a.w.journal], [0, 0, 0, 0, true]);
  const pick = (r: unknown) => (r as { lines: Record<string, unknown>[] }).lines.map((l) => [l.capability, l.records, l.left_out, l.website]);
  assertEquals(pick(later.w.report), pick(a.w.report), "the same counts, whatever the day");
  assert(!/GitLab|Billing|job-|example/.test(JSON.stringify(later.w.report) + later.w.said.join()));
  assertEquals(await main(["--reread"], inputs, io(ok).x), 1);
  assertEquals(await main(["--reread", "--live=all"], inputs, later.x), 2);
  const other = io(ok, { journal: a.w.journal }); await main(["--reread"], { ...inputs, website_name: "Other" }, other.x);
  assert(other.w.said.some((s) => s.startsWith("skipped")));
  // One lost answer has nothing to read, and does not stop the others.
  const lost = io((c, n) => n === 2 ? "lost" : first(c)); await main(["--live=first", TERMS], inputs, lost.x);
  assertEquals(await main(["--reread"], inputs, lost.x), 0);
});

Deno.test("website check: position of the known address, without choosing it", () => {
  assertEquals(websiteCheck("GitLab", "gitlab.com", [{ name: "GitLab", domain: "gitlab.com" }]).right, true);
  assertEquals(websiteCheck("GitLab", "gitlab.com", [{ name: "GitLab", domain: "gitlab.example" }]).right, false);
  const none = websiteCheck("GitLab", "gitlab.com", [{ name: "GitLab Pages", domain: "x.example" }]);
  assertEquals([none.why, none.right, none.expected_position], ["no_exact_name", null, null]);
});

Deno.test("live: a price that is too high on the last request of one part also stops the next part", async () => {
  const a = io((c) => c.provider === "sec-gov" && c.capability.endsWith("form_d") ? { data: { alexandria: [{ creditsCost: 9, data: {} }] } } : ok(c));
  assertEquals(await main(["--live=all", TERMS], inputs, a.x), 1);
  assert(a.w.sent.every((s) => s.call.provider !== "firecrawl-trends"));
});

Deno.test("shape: names and types, never values", () => {
  assertEquals(shape({ a: "secret", d: "2026-01-02", n: null, l: [{ b: 1 }, { b: 2 }], "Jane Doe": 1 }), { a: "string", d: "date text", n: "null", l: { rows: 2, row: { b: "number" } }, "(key)": "number" });
});

Deno.test("reread after C3: quality in counts, the same vacancy from two tools once, and no value leaves", async () => {
  const gl = "gitlab.com", id = "4d5ac23c-5824-427d-96c6-4e8d50a4241a", co = { id: "c", type: "company", attributes: { domain: gl } };
  const pl = (n: number, url: string, x: Record<string, unknown> = {}) => ({ id: `${id.slice(0, -1)}${n}`, type: "job_opening", attributes: { title: `PRIVATE role ${n}`, url, first_seen_at: "2026-12-20T00:00:00Z", last_seen_at: "2026-12-29T00:00:00Z", posted_at: null, location: "PRIVATE town", recruiter_data: { name: "PRIVATE person", title: null, contact: null }, ...x }, relationships: { company: { data: { id: "c", type: "company" } } } });
  const answers: Record<string, unknown> = {
    "predictleads/companies/job-openings": { data: [pl(1, "https://job-boards.greenhouse.io/gitlab/jobs/1111111"), pl(2, "https://gitlab.com/jobs/private"), pl(3, "https://gitlab.com/jobs/old", { last_seen_at: "2026-09-01T00:00:00Z" })], included: [co] },
    "greenhouse-io/jobs/jobs": { total: 243, items: [1111111, 2222222].map((n) => ({ id: n, internal_job_id: n, title: `PRIVATE job ${n}`, company_name: "GitLab", location: "PRIVATE town", absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${n}`, first_published: "2026-11-01T00:00:00Z" })) },
    "predictleads/companies/news-events": { data: [1, 2].map((n) => ({ id: `e${n}`, type: "news_event", attributes: { article_sentence: "GitLab will open a new office in Dublin, Ireland. PRIVATE", contact: "PRIVATE" }, relationships: { company1: { data: { id: "c", type: "company" } }, most_relevant_source: { data: { id: "a", type: "news_article" } } } })), included: [co, { id: "a", type: "news_article", attributes: { url: "https://private.example/a", title: "PRIVATE", author: "PRIVATE", published_at: "2026-12-01T00:00:00Z" } }] },
    "sec-gov/filings/form_d_search": { results: [{ accession_number: "x", cik: "1", issuer_name: "PRIVATE VC Anduril Industries-I, LLC", filing_date: "2022-08-17", filing_index_url: "https://www.sec.gov/private" }] },
  };
  const a = io((c) => { const k = `${c.provider}/${c.capability}`; return k === "sec-gov/filings/form_d" ? { data: { alexandria: [{ creditsCost: 0, error: { code: "notice_not_found" } }] } } : answers[k] ? { data: { alexandria: [{ creditsCost: byId(k)!.credits, data: answers[k] }] } } : ok(c); });
  await main(["--live=all", TERMS], inputs, a.x);
  assert(a.w.said.some((s) => s.startsWith("provider_failed") && s.includes("(notice_not_found)")), "the reason for a failure is shown");
  assert(!/PRIVATE person/.test(a.w.journal), "a recruiter's name is not even stored");
  // An answer kept before the recruiter's block was on the list still holds the name. The reread counts it.
  const old = JSON.parse(a.w.journal); for (const r of old) if (r.capability === "predictleads/companies/job-openings") r.result.data = answers[r.capability];
  const re = io(ok, { journal: JSON.stringify(old) }); await main(["--reread"], inputs, re.x);
  const rep = re.w.report as { lines: { capability: string; quality: Record<string, never> }[]; same_company_two_tools: unknown }, q = (c: string) => rep.lines.find((l) => l.capability === c)!.quality as Record<string, unknown>;
  const jobs = q("predictleads/companies/job-openings");
  assertEquals([jobs.readable, jobs.not_seen_for_30_days, jobs.date_is, jobs.address, jobs.people_fields_kept], [3, 1, { first_seen: 3 }, { employers_job_system: 1, employers_site: 2 }, 3]);
  const news = q("predictleads/companies/news-events") as { events: number; articles: number; usable_as: { expansion: number } };
  assertEquals([news.events, news.articles, news.usable_as.expansion], [2, 1, 1]);
  assertEquals((q("sec-gov/filings/form_d_search") as { left_out: unknown }).left_out, { fund_named_after_company: 1 });
  assertEquals(rep.same_company_two_tools, [{ tools: "predictleads + greenhouse-io", counts: { first: 3, second: 2, first_unread_on_further_pages: 0, second_unread_on_further_pages: 241, same_vacancy: 1, how_we_know: { same_job_number: 1 }, first_from_last_30_days: 3, second_from_last_30_days: 0 } }]);
  // Ashby and Workable boards were asked too, about other companies: not compared. Two adverts inside one tool are not an overlap.
  const about = { name: "GitLab", domain: gl }, steps = (await plans(inputs, "all")).flatMap((p) => p.steps), of = (c: string) => steps.find((s) => s.capability === c)!;
  const board = { items: [1, 2].map((n) => ({ id: 5000 + n, internal_job_id: 7, title: "x", company_name: "GitLab", absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/500${n}` })) }, at = () => new Date("2026-12-30T00:00:00Z");
  const two = overlaps([{ step: of("greenhouse-io/jobs/jobs"), data: board, about }, { step: of("predictleads/companies/job-openings"), data: { data: [pl(1, "https://gitlab.com/y")] }, about }, { step: of("ashbyhq-com/jobs/jobs"), data: { items: [{ id, title: "x", job_url: "https://job-boards.greenhouse.io/gitlab/jobs/5001" }] }, about: { name: "Ashby", domain: "ashbyhq.com" } }], at);
  assertEquals(two.map((t) => [t.tools, t.counts.same_vacancy]), [["greenhouse-io + predictleads", 0]]);
  assert(!/private/i.test(JSON.stringify(re.w.report) + re.w.said.join("\n")));
  assert(re.w.said.some((s) => s.startsWith("same company, two tools: predictleads + greenhouse-io: ") && s.includes("same_vacancy 1")));
});

Deno.test("the full Form D is asked for with a number from SEC's register and the issuer's own number", async () => {
  const step = (await plans(inputs, "all")).flatMap((p) => p.steps).find((s) => s.need.need === "filing_detail")!;
  assertEquals(step.options, { accession_number: "0002015593-26-000004", cik: "0002015593" });
});
