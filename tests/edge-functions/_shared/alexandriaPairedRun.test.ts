// The runner of the 30-company test: both paths, one record of every cent, and no way to start without the truth. Every answer here is invented.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CAP, type Company, maximumCost, type Results, score, type Sheet, type Truth } from "../../../scripts/alexandria-bench/paired/paired.ts";
import { checkProfile, criteriaFor, type Io, type JudgeSheet, type Kept, main, nothing, plainSpent, type Profile, siteCheck } from "../../../scripts/alexandria-bench/paired/run.ts";
import { BENCHMARK, checkAutomated, MODE, taskFor } from "../../../scripts/alexandria-bench/paired/automated.ts";
import { compare, type Pass, type Reference, type Row } from "../../../scripts/reference-data/reference.ts";
import { dayOnPage, evaluate, onPage, paid, showEvaluation } from "../../../scripts/alexandria-bench/paired/evaluate.ts";
import { judgePage, unfinished } from "../../../scripts/alexandria-bench/paired/judge.ts";
import type { Follow } from "../../../scripts/reference-data/sameSite.ts";
import { type First, isKept, leadWithoutProof, type Replay, replay, type Row as ReplayRow, show, whyNothing } from "../../../scripts/research-replay/replay.ts";
import { bridge, reconcile, type Result, statedUsd } from "../../../scripts/research-replay/reconcile.ts";
import { sourceById } from "../../../supabase/functions/_shared/research/sources.ts";
import { answers, HARD_CAP_USD, type Io as RecoverIo, type Journal, main as recover, type Plan, planHash, planProblem, send } from "../../../scripts/research-replay/recover.ts";
import { spent } from "../../../scripts/alexandria-smoke/run.ts";

const read = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(`../../../scripts/alexandria-bench/paired/${f}`, import.meta.url)));
const profile = read("profile.proposed.json") as Profile, list = (read("companies.proposed.json") as { companies: Company[] }).companies.map((c, n): Company => ({ ...c, name: c.name || `Smallworks ${n}`, ...(n === 0 ? { board: { system: "greenhouse" as const, slug: "x1" }, check_filings: true } : {}) }));
const TERMS = "--terms-accepted=companyenrich,predictleads,greenhouse-io,sec-gov,hirebase,firecrawl-trends", TRUTH = "--truth=a.json,b.json,s.json";
const dom = (name: string) => `${name.toLowerCase().replace(/[^a-z0-9]/g, "")}.example`;
const DAY = "2026-12-20T00:00:00Z";

const row = (name: string, x: Record<string, unknown> = {}) => ({ id: dom(name), name, linkedinUrl: `https://www.linkedin.com/company/${dom(name).split(".")[0]}`, website: `https://${dom(name)}`, employeeCountRange: { start: 51, end: 200 }, industries: [{ id: "1", name: "Manufacturing" }], locations: [{ headquarter: true, city: "Austin", country: "US", parsed: { text: "Austin, Texas, United States", country: "United States", countryCode: "US" } }], ...x });
type Say = (url: string, body: Record<string, unknown>) => { status?: number; json?: unknown; throws?: boolean } | null;
/** Providers as they answer on a good day. `over` answers first. */
function world(over: Say = () => null) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const fetch: Io["fetch"] = (url, init) => {
    const body = JSON.parse(init.body ?? "{}"); sent.push({ url, body });
    const o = over(url, body); if (o?.throws) return Promise.reject(new Error("connection lost"));
    const ok = (json: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(json), { status }));
    if (o) return ok(o.json ?? {}, o.status ?? 200);
    if (url.includes("harvestapi~linkedin-company")) return ok([row(body.searches[0])]);
    if (url.includes("linkedin-jobs-scraper")) return ok([{ id: "77", title: "Plant Manager", companyName: "Rolemakers", link: "https://www.linkedin.com/jobs/view/77", postedAt: "2026-12-22", location: "Austin, TX" }]);
    if (url.endsWith("/v2/search")) return ok({ success: true, creditsUsed: 4, data: { news: [], web: [] } });
    const a = body.alexandria as { provider: string; capability: string; options: Record<string, string> } | undefined;
    if (!a) return ok({ success: true, data: { markdown: `Welcome to ${body.url}`, metadata: { statusCode: 200, url: body.url, title: "Home" } } });
    const x = (data: unknown, creditsCost: number) => ok({ success: true, data: { alexandria: [{ provider: a.provider, capability: a.capability, creditsCost, data }] } });
    switch (`${a.provider}/${a.capability}`) {
      case "companyenrich/companies/autocomplete": return x([{ name: a.options.query, domain: dom(a.options.query) }], 0);
      case "predictleads/companies/news-events": { const c = list.find((l) => dom(l.name) === a.options.company_id_or_domain)!; return x({ data: [{ id: "e1", type: "news_event", attributes: { category: "expands_facilities", found_at: DAY, article_sentence: `${c.name} opens a new manufacturing plant in Dayton, Ohio.`, summary: `${c.name} opens a new manufacturing plant in Dayton, Ohio.` }, relationships: { company1: { data: { id: "k", type: "company" } }, most_relevant_source: { data: { id: "n1", type: "news_article" } } } }], included: [{ id: "k", type: "company", attributes: { domain: a.options.company_id_or_domain, company_name: c.name } }, { id: "n1", type: "news_article", attributes: { url: `https://daily.example/${dom(c.name)}`, title: `${c.name} opens new manufacturing plant in Dayton, Ohio`, body: `${c.name} opens a new manufacturing plant in Dayton, Ohio.`, published_at: DAY } }] }, 10); }
      case "predictleads/companies/job-openings": return x({ data: [{ id: "j1", type: "job_opening", attributes: { title: "Plant Manager", url: "https://boards.greenhouse.io/x1/jobs/4001", first_seen_at: DAY, last_seen_at: "2026-12-30T00:00:00Z", posted_at: null, location: "Dayton, Ohio", recruiter_data: { name: "Pat Doe" } }, relationships: { company: { data: { id: "k", type: "company" } } } }], included: [{ id: "k", type: "company", attributes: { domain: a.options.company_id_or_domain } }] }, 10);
      case "greenhouse-io/jobs/jobs": return x({ total: 1, items: [{ id: 4001, internal_job_id: 1, title: "Plant Manager", absolute_url: "https://boards.greenhouse.io/x1/jobs/4001", first_published: DAY, updated_at: DAY, location: "Dayton, Ohio", company_name: list[0].name }] }, 5);
      case "sec-gov/filings/form_d_search": return x({ results: [{ accession_number: "0001234567-26-000001", cik: "1234567", issuer_name: list[0].name, issuers: [], filing_date: "2026-11-01", filing_index_url: "https://www.sec.gov/Archives/x-index.htm", is_amendment: false }] }, 5);
      case "sec-gov/filings/form_d": return x({ accession_number: "0001234567-26-000001", issuer_name: list[0].name, industry_group: "Manufacturing", total_offering_amount: 5000000, total_amount_sold: 4000000, date_of_first_sale: "2026-10-20" }, 5);
      case "hirebase/jobs/search": return x({ jobs: [{ _id: "h1", job_title: a.options.job_titles[0], company_name: "Hiremakers", company_link: "https://hiremakers.example", date_posted: "2026-12-21", application_link: "https://hiremakers.example/jobs/1", locations: [{ city: "Austin", country: "United States" }] }] }, 4);
      case "firecrawl-trends/trends/interest_over_time": { const last = Date.parse("2026-12-27T00:00:00Z"); return x({ averages: [], category: 0, data_status: "ok", geo: a.options.geo, keywords: a.options.keywords, observed_at_ms: Date.parse("2026-12-31T08:00:00Z"), property: "web", resolution: "WEEK", source_url: "https://trends.example/q", time: "today 12-m", warnings: [],
        points: Array.from({ length: 53 }, (_, n) => { const t = last - (52 - n) * 7 * 864e5; return { extends_beyond_range: false, has_data: [true], label: "x", partial: n === 52, time: new Date(t).toISOString().replace(".000", ""), timestamp: t / 1000, values: [n < 48 ? 40 : 80] }; }) }, 5); }
      default: return x({}, 5);
    }
  };
  return { fetch, sent };
}
const truth = (by = "S"): Truth[] => list.map((c) => ({ id: c.id, website: { value: `https://www.${dom(c.name)}`, link: `https://register.example/${by}` }, country: { value: c.outside_us ? "GB" : "US", link: `https://register.example/${by}` }, size: { value: c.under_20_people ? "1-10" : "51-200", link: `https://register.example/${by}` }, people: null, fits: !c.outside_us && !c.under_20_people, events: [], approved: true }));
const sheet = (by: string): Sheet => ({ filled_in_by: by, finished_on: "2026-12-30", saw_results: false, companies: truth(by) });
function desk(w = world(), files: Record<string, unknown> = {}) {
  let kept = JSON.stringify(nothing()), t = 0;
  const out: string[] = [], store: Record<string, unknown> = { "a.json": sheet("A"), "b.json": sheet("B"), "s.json": sheet("A and B"), ...files }, keys: string[] = [], asked: string[] = [];
  const io: Io = { fetch: w.fetch, say: (s) => out.push(s), key: (k) => { keys.push(k); return k === "apify" ? "apify_api_x" : "fc-x"; }, confirm: (_, a) => { asked.push(a); return true; }, load: () => JSON.parse(kept), save: (k) => { kept = JSON.stringify(k); }, read: (f) => { if (!(f in store)) throw new Error(`no file ${f}`); return store[f]; }, write: (n, v) => { store[`out/${n}`] = JSON.parse(JSON.stringify(v)); }, now: () => new Date("2026-12-31T10:00:00Z"), clock: () => (t += 500) };
  return { io, out, store, keys, asked, w, kept: () => JSON.parse(kept) as Kept, go: (...a: string[]) => main(a, list, profile, io), last: () => out.join("\n") };
}
const live = ["--live=first", TRUTH, TERMS];

Deno.test("nothing is sent or asked for until the list, the truth, the terms and a typed amount are all there", async () => {
  const d = desk();
  assertEquals(await d.go(), 0); assert(d.last().includes("Dry run")); assert(d.last().includes("can pass an approved limit"), "the whole test needs a higher Apify limit");
  assertEquals(await d.go("--live=first", TERMS), 1); assert(d.last().includes("Add --truth="));
  assertEquals(await d.go("--live=first", TRUTH), 1); assert(d.last().includes("Terms not marked as accepted"));
  const blind = desk(world(), Object.fromEntries(["a", "b", "s"].map((f) => [`${f}.json`, { ...sheet(f), companies: truth(f).map((t) => ({ ...t, website: { value: "unknown", link: null } })) }]))); assertEquals(await blind.go(...live), 1); assert(blind.last().includes("found evidence for website on only 0 of 10"));
  const late = desk(world(), { "a.json": { ...sheet("A"), saw_results: true } }); assertEquals(await late.go(...live), 1);
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1);
  const no = desk(); no.io.confirm = () => false; assertEquals(await no.go(...live), 1);
  assertEquals(await main(live, [{ ...list[0], name: "" }, ...list.slice(1)], profile, d.io), 1);
  for (const x of [d, blind, late, no]) assertEquals([x.w.sent.length, x.keys.length], [0, 0]);
  assertEquals([await d.go("--live=all"), await d.go("--spend"), await d.go("--rebuild", "--live=first")], [2, 2, 2]);
});

Deno.test("the first ten: both paths, today's answers bought once, inside both approved limits", async () => {
  const d = desk(); assertEquals(await d.go(...live), 0, d.last());
  const k = d.kept(), cost = await maximumCost(list), a = k.done.c01;
  assertEquals(Object.keys(k.done), list.slice(0, 10).map((c) => c.id));
  assertEquals(d.asked, [`SPEND ${cost.first_part} CREDITS AND $${cost.first_part_apify_usd.toFixed(2)}`]);
  assertEquals(d.w.sent.filter((s) => s.url.includes("linkedin-company")).length, 10, "one lookup per company, used by both paths");
  assertEquals(d.w.sent.filter((s) => s.url.endsWith("/v2/search")).length, 10);
  assert(d.w.sent.every((s) => !s.url.includes("jobs-scraper") && (s.body.alexandria as { provider?: string } | undefined)?.provider !== "hirebase"), "role searches belong to the second part");
  assertEquals([a.today.website, a.today.fits, a.today.claims.length], [dom(list[0].name), true, 0]);
  assertEquals([a.with_alexandria.website, a.with_alexandria.why, a.with_alexandria.fits], [dom(list[0].name), "same_as_today", true]);
  assertEquals(a.statements.map((s) => [s.kind, s.dated, s.tools]).sort(), [["event", true, ["predictleads/companies/news-events"]], ["filing", true, ["sec-gov/filings/form_d_search"]], ["opening", true, ["greenhouse-io/jobs/jobs", "predictleads/companies/job-openings"]]], "one vacancy from two tools is one line, and both are named");
  // c01: 20 PredictLeads + 5 board + 10 SEC + 4 search. The others: 20 + 4. No site check was needed.
  assertEquals([spent(k.ledger), plainSpent(k.plain)], [35 + 9 * 20, { credits: 40, usd: 0.0405 }]);
  // The other nine are asked the same, and one of them is outside the customer profile only if its record says so.
  const small = desk(world((u, b) => u.includes("linkedin-company") ? { json: [row((b.searches as string[])[0], { employeeCountRange: { start: 2, end: 10 } })] } : null)); await small.go(...live);
  assertEquals([small.kept().done.c02.today.fits, small.kept().done.c02.with_alexandria.fits], [false, false]);
  assert(!JSON.stringify(k).includes("Pat Doe"), "a recruiter's name is not stored");
  assert(!JSON.stringify(k).includes("fc-x") && !JSON.stringify(k).includes("apify_api_x"), "keys are never stored");
});

Deno.test("run again, or stopped halfway: nothing is bought twice, and a rebuild gives the same results for free", async () => {
  let n = 0; const w = world((u) => u.includes("linkedin-company") && ++n === 4 ? { status: 429, json: {} } : null), d = desk(w);
  assertEquals(await d.go(...live), 1); assert(d.last().includes("STOPPED: Apify answered 429")); assertEquals(Object.keys(d.kept().done).length, 3);
  const before = w.sent.length; assertEquals(await d.go(...live), 0); const all = JSON.stringify(d.kept().done);
  const bodies = w.sent.map((s) => s.url + JSON.stringify(s.body)), again = bodies.filter((x, i) => bodies.indexOf(x) !== i);
  assertEquals(again.length, 1, "only the refused lookup is asked again"); assert(w.sent.length > before);
  const sent = w.sent.length, ledger = JSON.stringify(d.kept().ledger);
  assertEquals([await d.go(...live), await d.go("--rebuild")], [0, 0]);
  assertEquals([w.sent.length, JSON.stringify(d.kept().done), JSON.stringify(d.kept().ledger)], [sent, all, ledger]);
});

Deno.test("a rebuild never writes down a purchase that was not made", async () => {
  const d = desk(); await d.go(...live); const k = d.kept(); k.ledger = k.ledger.filter((x) => !x.capability.includes("news-events")); d.io.save(k);
  assertEquals(await d.go("--rebuild"), 0); assert(d.last().includes("c01: 1 answers are not stored"));
  assertEquals(d.kept().ledger, k.ledger); assertEquals(d.kept().done.c01.missing, 1);
});

Deno.test("lost answers are held at the highest price, never sent again, and the second one ends the test", async () => {
  let n = 0; const w = world((u) => u.endsWith("/v2/search") && ++n <= 2 ? { throws: true } : null), d = desk(w);
  assertEquals(await d.go(...live), 1); assert(d.last().includes("2 charges are unclear"));
  assertEquals(plainSpent(d.kept().plain).credits, 8); const sent = w.sent.length;
  assertEquals(await d.go(...live), 1); assertEquals(w.sent.length, sent);
  // A site Firecrawl cannot open is its own clear answer: free, and no reason to stop.
  const blocked = desk(world((u, b) => u.endsWith("/v2/search") ? { status: 500, json: { success: false, error: "x" } } : null)); assertEquals(await blocked.go(...live), 0);
  assertEquals(plainSpent(blocked.kept().plain).credits, 0);
  let lose = true; const oneLost = world((_, b) => lose && (b.alexandria as { capability?: string } | undefined)?.capability === "companies/news-events" ? { throws: true } : null), e = desk(oneLost);
  assertEquals(await e.go(...live), 1); assert(/UNCLEAR: predictleads\/companies\/news-events.*--recover=alx_/.test(e.last()));
  // It is fetched under the same id first. Only then does the test go on, and that company has no hole.
  const n1 = oneLost.sent.length; assertEquals(await e.go(...live), 1); assert(e.last().includes("First settle the unclear request")); assertEquals(oneLost.sent.length, n1);
  lose = false; const id = e.kept().ledger.find((x) => x.state !== "settled")!.key;
  assertEquals([await e.go(`--recover=${id}`), await e.go(`--recover=${id}`, "--terms-accepted=predictleads"), await e.go(...live)], [1, 0, 0]);
  assertEquals([e.kept().done.c01.failures, e.kept().done.c01.statements.length], [[], 3]);
});

Deno.test("a wrong price, a rejected key or the approved limit stops everything", async () => {
  const dear = desk(world((_, b) => (b.alexandria as { capability?: string } | undefined)?.capability === "companies/job-openings" ? { json: { success: true, data: { alexandria: [{ creditsCost: 50, data: { data: [], included: [] } }] } } } : null));
  assertEquals(await dear.go(...live), 1); assert(dear.last().includes("price was higher than approved")); assertEquals(Object.keys(dear.kept().done).length, 0);
  const key = desk(world((u) => u.endsWith("/v2/search") ? { status: 401, json: {} } : null)); assertEquals(await key.go(...live), 1); assertEquals(key.w.sent.length, 2);
  const d = desk(), k = d.kept(); k.plain.push({ key: "old", about: "x", path: "today", state: "answered", max: { credits: 0, usd: 0.15 }, credits: 0, usd: 0.15, ms: 1, http: 200, body: "[]" }); d.io.save(k);
  assertEquals(await d.go(...live), 1); assert(d.last().includes("it will not start")); assertEquals(d.w.sent.length, 0);
  assert(CAP.credits === 1300 && CAP.apify_usd === 0.3, "the approved limits");
});

Deno.test("the website: a second company of the name, a disagreement and an unread site are questions, not answers", async () => {
  const name = list[0].name, one = async (over: Say) => { const d = desk(world(over)); await d.go(...live); return d.kept().done.c01; }, enrich = (rows: unknown) => (b: Record<string, unknown>) => { const a = b.alexandria as { provider?: string; options?: { query?: string } } | undefined; return a?.provider === "companyenrich" && a.options?.query === name ? { json: { success: true, data: { alexandria: [{ creditsCost: 0, data: rows }] } } } : null; };
  const lookup = (rows: unknown[]) => (u: string, b: Record<string, unknown>) => u.includes("linkedin-company") && (b.searches as string[])[0] === name ? { json: rows } : null;
  const differ = await one((_, b) => enrich([{ name, domain: "another.example" }])(b) ?? (b.url === "https://another.example/" ? { json: { success: true, data: { markdown: `${name} makes things`, metadata: { statusCode: 200, url: "https://another.example/" } } } } : null));
  assertEquals([differ.today.website, differ.with_alexandria.website, differ.with_alexandria.why, differ.with_alexandria.fits, differ.with_alexandria.claims], [dom(name), null, "two_different_addresses", "unknown", []]);
  const unread = await one((u, b) => lookup([])(u, b) ?? enrich([{ name, domain: "maybe.example" }])(b));
  assertEquals([unread.today.website, unread.with_alexandria.website, unread.with_alexandria.why], [null, null, "not_confirmed_on_site"]);
  // Two pages of one name: today cannot tell them apart. A website confirmed on its own site can, with the records already bought.
  const twin = row(name, { id: "2", linkedinUrl: "https://www.linkedin.com/company/twin", website: "https://twin.example" }), settled = await one((u, b) => lookup([row(name), twin])(u, b) ?? (b.url === `https://${dom(name)}/` ? { json: { success: true, data: { markdown: `About ${name}`, metadata: { statusCode: 200, url: `https://${dom(name)}/` } } } } : null));
  assertEquals([settled.today.website, settled.today.why, settled.today.fits, settled.with_alexandria.website, settled.with_alexandria.fits], [null, "ambiguous", "unknown", dom(name), true]);
  const got = (x: Record<string, unknown>) => siteCheck("Acme Tools", "acme.example", { key: "", about: "c", path: "site_check", state: "answered", max: { credits: 1, usd: 0 }, credits: 1, usd: 0, ms: 1, http: 200, body: JSON.stringify({ data: x }) });
  assertEquals([got({ markdown: "nothing", metadata: { statusCode: 200, title: "Acme Tools Inc." } }).names_company, got({ markdown: "hello", metadata: { statusCode: 200 } }).names_company, got({ markdown: "", metadata: { statusCode: 404 } }).names_company, got({ markdown: "Acme Tools", metadata: { statusCode: 200, url: "https://parked.example/" } }).redirects_to, siteCheck("A", "a.example", null).names_company], [true, null, false, "parked.example", null]);
});

const answer = (s: JudgeSheet, by: string, f: (c: JudgeSheet["claims"][number]) => Partial<JudgeSheet["claims"][number]> = () => ({})): JudgeSheet => ({ ...s, judged_by: by, claims: s.claims.map((c) => ({ ...c, supported: true, would_act: true, ...f(c) })) });
Deno.test("the judges see no path, tool or price; both must answer; one is enough to call a repeat", async () => {
  const d = desk(); await d.go(...live); const s = d.store["out/judge.json"] as JudgeSheet;
  assertEquals(Object.keys(s.claims[0]).sort(), ["about", "date", "id", "link", "quote", "same_as", "says", "supported", "would_act"]);
  assert(!/predictleads|hirebase|firecrawl|alexandria|apify|credits/i.test(JSON.stringify(s)));
  d.store["j.json"] = answer(s, "J"); d.store["half.json"] = { ...answer(s, "K"), claims: answer(s, "K").claims.slice(1) };
  assertEquals([await d.go("--collect=j.json"), await d.go("--collect=j.json,half.json")], [1, 1]); assert(d.last().includes("not answered by both judges: 1 lines"));
  const c01 = s.claims.filter((c) => c.id.startsWith("c01-"));
  d.store["k.json"] = answer(s, "K", (c) => c.id === c01[0].id ? { same_as: c01[1].id } : c.id.startsWith("c02-") ? { would_act: false } : {});
  assertEquals(await d.go("--collect=j.json,k.json"), 0, d.last());
  const r = d.store["out/results.json"] as Results, of = (id: string) => r.results.find((x) => x.id === id && x.arm === "with_alexandria")!, today = r.results.find((x) => x.id === "c01" && x.arm === "today")!;
  assertEquals([r.results.length, r.judges.length, of("c01").claims.filter((c) => c.repeats).length, of("c02").claims.every((c) => !c.useful)], [20, 2, 1, true]);
  assertEquals([today.credits, today.usd, today.seconds, of("c01").credits, of("c01").usd], [4, 0.01205, 1, 39, 0.08205]);
  assertEquals([r.credits_by_tool["predictleads/companies/news-events"], of("c01").bought_twice], [100, 0]);
  const v = score(truth(), r); assertEquals(v.problems, []); assertEquals([v.lines[0].with_alexandria, v.events_alone!.companies_gained], ["0", 9]);
});

Deno.test("the rest starts only after the first ten are scored, and never past the approved Apify limit", async () => {
  const d = desk(); await d.go(...live); const n = d.w.sent.length;
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1); assert(d.last().includes("can pass an approved limit")); assertEquals(d.w.sent.length, n);
  // With a higher limit it would still ask for the score first: same command, cheaper lookups already on record.
  const k = d.kept(); for (const x of k.plain) x.usd = -0.05; d.io.save(k);
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1); assert(d.last().includes("not scored yet"));
  const s = d.store["out/judge.json"] as JudgeSheet; d.store["j.json"] = answer(s, "J", () => ({ supported: false })); d.store["k.json"] = answer(s, "K"); await d.go("--collect=j.json,k.json");
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1); assert(d.last().includes("The test ends here")); assertEquals(d.w.sent.length, n);
  d.store["j.json"] = answer(s, "J"); await d.go("--collect=j.json,k.json");
  // A website that differs from the known one is looked at first. Until then it is neither forgiven nor held against a path.
  const got = d.store["out/results.json"] as Results, right = got.results[0].website!, renamed = structuredClone(got); for (const x of renamed.results) if (x.id === got.results[0].id) x.website = "https://old-name.example"; d.store["out/results.json"] = renamed;
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1); assert(d.last().includes("websites.ts") && d.last().includes("old-name.example")); assertEquals(d.w.sent.length, n);
  d.store["w.json"] = [{ id: got.results[0].id, answer: "old-name.example", right: right.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, ""), same: true, proof: "leads_there", seen: "", checked_on: "2026-12-31" }];
  assertEquals(await d.go("--live=rest", TRUTH, TERMS, "--websites=w.json"), 0, d.last());
  const done = d.kept().done; assertEquals(Object.keys(done).length, 42);
  assertEquals([done["role-1"].today.claims.length, done["role-1"].with_alexandria.claims.length], [1, 1]);
  // The judges answer only the new lines; what they said about the first ten still counts.
  const later = d.store["out/judge.json"] as JudgeSheet, seen = new Set(s.claims.map((c) => c.id)), added = (by: string): JudgeSheet => { const x = answer(later, by); return { ...x, claims: x.claims.map((c) => seen.has(c.id) ? { ...c, supported: null, would_act: null } : c) }; };
  d.store["j2.json"] = added("J"); d.store["k2.json"] = added("K"); assertEquals(await d.go("--collect=j2.json,j.json,k2.json,k.json"), 0, d.last());
  assertEquals((d.store["out/results.json"] as Results).results.length, 60); assertEquals((d.store["out/results.json"] as Results).asides!.map((x) => [x.question, x.arm, x.claims]), [["companies_by_role", "today", 1], ["companies_by_role", "with_alexandria", 6], ["search_topics", "with_alexandria", 6]], "the invented LinkedIn job fits one of the six roles");
  assert(/web search/i.test(later.claims.find((c) => c.id === "topic-1-web")!.says), later.claims.find((c) => c.id === "topic-1-web")!.says);
});

Deno.test("the customer profile must be one that the product's own compiler reads as written", () => {
  assertEquals(checkProfile(profile), []);
  assertEquals(criteriaFor(profile).filter((c) => c.kind === "hard").map((c) => [c.dimension, c.value]), [["geography", "United States"], ["company_size", { min: 20, max: 500 }]]);
  assert(checkProfile({ ...profile, watch_titles: [] }).length > 0); assert(checkProfile({ ...profile, topics: [...profile.topics, profile.topics[0]] }).length > 0);
});

const calls = (b: Record<string, unknown>, c: string) => (b.alexandria as { capability?: string } | undefined)?.capability === c;
Deno.test("a plain request is on file before it leaves, a lost one is not repeated, and a rebuild never sends one", async () => {
  let before: string | null = null, n = 0;
  const w = world((u, b) => {
    if (u.includes("linkedin-company") && before === null) before = d.kept().plain[0]?.state ?? "nothing on file";
    if (u.endsWith("/v2/search")) return ++n === 1 ? { throws: true } : null;
    return calls(b, "companies/news-events") && n === 1 ? { status: 401 } : null;
  }), d = desk(w);
  assertEquals(await d.go(...live), 1); assertEquals(before, "sent"); assertEquals([n, Object.keys(d.kept().done).length], [1, 0], "stopped inside the first company");
  n = 1; await d.go(...live); const c01 = w.sent.filter((s) => s.url.endsWith("/v2/search") && JSON.stringify(s.body).includes(list[0].name));
  assertEquals(c01.length, 1, "the lost search is not asked again");
  const e = desk(); await e.go(...live); const k = e.kept(), sent = e.w.sent.length; k.plain = k.plain.filter((x) => !(x.about === "c02" && x.key.includes("/v2/search"))); e.io.save(k);
  assertEquals(await e.go("--rebuild"), 0); assertEquals([e.w.sent.length, e.kept().done.c02.missing], [sent, 1]);
});

Deno.test("a search that costs more than its highest price stops the test", async () => {
  const d = desk(world((u) => u.endsWith("/v2/search") ? { json: { success: true, creditsUsed: 9, data: { news: [], web: [] } } } : null));
  assertEquals(await d.go(...live), 1); assert(d.last().includes("a price was higher than approved: 9 instead of 4")); assertEquals(Object.keys(d.kept().done).length, 0);
});

Deno.test("site checks are paid by the path that needs them; three judges or nine companies are not the agreed test", async () => {
  // Today knows no website for c01, so only the Alexandria path reads a site to confirm one.
  const d = desk(world((u, b) => u.includes("linkedin-company") && (b.searches as string[])[0] === list[0].name ? { json: [] } : null)); assertEquals(await d.go(...live), 0, d.last());
  const s = d.store["out/judge.json"] as JudgeSheet; for (const j of ["j", "k", "l"]) d.store[`${j}.json`] = answer(s, j);
  assertEquals(await d.go("--collect=j.json,k.json,l.json"), 1); assert(d.last().includes("two judges are needed"));
  assertEquals(await d.go("--collect=j.json,k.json"), 0, d.last());
  const r = d.store["out/results.json"] as Results, of = (arm: string) => r.results.find((x) => x.id === "c01" && x.arm === arm)!;
  assertEquals(d.kept().plain.filter((x) => x.path === "site_check").length, 1);
  assertEquals([of("today").credits, of("with_alexandria").credits], [4, 5]);
  const k = d.kept(); for (const x of k.plain) x.usd = -0.05; d.io.save(k);
  d.store["out/results.json"] = { ...r, results: r.results.filter((x) => x.id !== "c10") }; const n = d.w.sent.length;
  assertEquals(await d.go("--live=rest", TRUTH, TERMS), 1); assert(d.last().includes("not scored yet")); assertEquals(d.w.sent.length, n);
});

/** What two finished passes would hand over: every quote already found on its page. */
async function reference(change: (r: Row, n: number) => Row = (r) => r): Promise<Reference> {
  const pass = (n: 1 | 2): Pass => ({ kind: "automated_research_pass", pass: n, benchmark: BENCHMARK, finished_on: "2026-12-30", answers: list.map((c, i) => {
    const ev = [{ url: `https://${n === 1 ? "news" : "register"}.example/${c.id}`, excerpt: "invented", source: "news" as const, published: "2026-11-30", read_on: "2026-12-30", check: { result: "confirmed" as const, why: "", page_sha256: "x" } }], people = c.under_20_people ? 6 : 120;
    return change({ id: c.id, website: { value: dom(c.name), evidence: ev }, country: { value: c.outside_us ? "GB" : "US", evidence: ev }, people: { value: { at_least: people, at_most: people, about: false }, evidence: ev } }, i);
  }) });
  return (await compare(taskFor(list, { country: "US", min: 20, max: 500 }, {}), [pass(1), pass(2)], "2026-12-30")).reference;
}
const AUTO = ["--live=first", "--automated=ref.json", TERMS];

Deno.test("the automated mode has the same gates, says what it is, and never mixes with people's truth sheets", async () => {
  const good = await reference(); assertEquals(good.problems, []);
  const d = desk(world(), { "ref.json": good }); assertEquals(await d.go(...AUTO), 0); assert(d.last().includes(MODE)); assertEquals(d.kept().measured_against, "automated_reference"); assertEquals(d.asked.length, 1, "the amount is still typed by a person");
  for (const [begun, args] of [["automated_reference", live], ["human_truth", AUTO]] as const) { const x = desk(world(), { "ref.json": good }); x.io.save({ ...nothing(), measured_against: begun }); assertEquals(await x.go(...args), 1); assert(x.last().includes("cannot change halfway"), x.last()); assertEquals(x.w.sent.length, 0); }
  const h = desk(world(), { "ref.json": good }); assertEquals(await h.go(...live), 0); assertEquals(h.kept().measured_against, "human_truth"); assert(!h.last().includes("AUTOMATED"));
  const both = desk(world(), { "ref.json": good }); assertEquals(await both.go(...live, "--automated=ref.json"), 2); assertEquals(both.w.sent.length, 0);
  const sheets = desk(world(), { "ref.json": sheet("A") }); assertEquals(await sheets.go(...AUTO), 1); assert(sheets.last().includes("not an automated reference")); assertEquals(sheets.w.sent.length, 0);
  // And the other way round: a reference cannot pass for a person's sheet.
  await desk(world(), { "a.json": good, "b.json": good, "s.json": good }).go(...live).then((x) => assertEquals(x, 1), () => {});
  for (const [ref, why] of [
    [await reference((r, n) => n < 3 ? { ...r, website: { value: null, evidence: [], note: "nothing" } } : r), "found evidence for website on only 7 of 10"],
    [{ ...good, human_reviewed: true }, "not an automated reference"], [{ ...good, made_on: "2027-06-01" }, "made after the test"], [{ ...good, items: good.items.slice(0, 10) }, "not researched"],
  ] as const) { const x = desk(world(), { "ref.json": ref }); assertEquals(await x.go(...AUTO), 1, why); assert(x.last().includes(why), x.last()); assertEquals([x.w.sent.length, x.keys.length], [0, 0]); }
});

Deno.test("results of the automated mode carry its name to the score", async () => {
  const good = await reference(), d = desk(world(), { "ref.json": good }); await d.go(...AUTO);
  const mark = (by: string) => { const j = structuredClone(d.store["out/judge.json"]) as JudgeSheet; j.judged_by = by; for (const c of j.claims) { c.supported = true; c.would_act = true; } return j; };
  const f = d.store["out/failures.json"] as { failures: { right: boolean | null }[] }; for (const x of f.failures) x.right = true;
  d.store["j1.json"] = mark("Pat"); d.store["j2.json"] = mark("Sam"); assertEquals(await d.go("--collect=j1.json,j2.json"), 0, d.last());
  const r = d.store["out/results.json"] as Results; assertEquals(r.measured_against, "automated_reference"); const v = score(checkAutomated(list, good, { country: "US", min: 20, max: 500 }, r.tested_on).truth, r); assertEquals(v.problems, []);
});

// ── reading the saved answers, before anybody judges ──

/** Public pages, as the evaluation opens them. */
const web = (pages: Record<string, { to?: string; text?: string }>): Follow => (u) => { const h = new URL(u).hostname.replace(/^www\./, ""), p = pages[u] ?? pages[h]; return Promise.resolve(!p ? { status: 403, hosts: [h], text: "" } : { status: 200, hosts: p.to ? [h, p.to] : [h], text: p.text ?? "" }); };
const noKeys = (d: ReturnType<typeof desk>) => d.w.sent.length;

Deno.test("a website only today has: one company with two addresses is our defect, another company is a right refusal", async () => {
  const name = list[0].name, ref = await reference(), other = (o: string, lands = o) => desk(world((_, b) => { const a = b.alexandria as { provider?: string; options?: { query?: string } } | undefined; return a?.provider === "companyenrich" && a.options?.query === name ? { json: { success: true, data: { alexandria: [{ creditsCost: 0, data: [{ name, domain: o }] }] } } } : b.url === `https://${o}/` ? { json: { success: true, data: { markdown: `${name} makes things`, metadata: { statusCode: 200, url: `https://${lands}/` } } } } : null; }), { "ref.json": ref });
  const see = async (d: ReturnType<typeof desk>, pages: Record<string, { to?: string }>) => { assertEquals(await d.go(...AUTO), 0, d.last()); const n = noKeys(d), e = await evaluate(d.kept(), list, ref, profile, web(pages), "2027-01-01"); assertEquals(noKeys(d), n, "nothing is bought"); return e; };
  const moved = await see(other("newname.example"), { "newname.example": { to: dom(name) }, [dom(name)]: {} });
  assertEquals(moved.lost.map((l) => [l.id, l.we_said, l.cause, l.other_named_the_company, l.redirect_was_recorded]), [["c01", "two_different_addresses", "one_company_two_addresses", true, false]]); assertEquals([moved.websites[0].today, moved.websites[0].with_alexandria], ["right", "none"]);
  const stranger = await see(other("stranger.example"), { "stranger.example": {}, [dom(name)]: {} }); assertEquals(stranger.lost.map((l) => l.cause), ["other_address_not_proven"]);
  // When the paid page read already said where it led, the address is not taken, and today's stays: nothing is lost.
  const told = await see(other("newname.example", dom(name)), { "newname.example": { to: dom(name) }, [dom(name)]: {} }); assertEquals([told.lost, told.websites[0].with_alexandria], [[], "right"]);
  // The known address is the other one. Then today's path is the one in doubt, unless its address leads there too.
  const swapped = structuredClone(ref); swapped.items[0].website.value = "newname.example"; const e = async (pages: Record<string, { to?: string }>) => { const d = other("newname.example"); d.store["ref.json"] = swapped; await d.go(...AUTO); return (await evaluate(d.kept(), list, swapped, profile, web(pages), "2027-01-01")).lost[0].cause; };
  assertEquals([await e({ "newname.example": {}, [dom(name)]: {} }), await e({ "newname.example": {}, [dom(name)]: { to: "newname.example" } })], ["todays_address_not_proven", "one_company_two_addresses"]);
});

Deno.test("the shared report holds nothing a provider said, and the record of every cent adds up", async () => {
  const ref = await reference(), d = desk(world(), { "ref.json": ref }); await d.go(...AUTO); const k = d.kept(), s = k.done.c01.statements.find((x) => x.kind === "event")!;
  const article = `<title>${s.says}</title><p>20 December 2026</p><p>${list[0].name}</p><p>${s.quote}</p>`, e = await evaluate(k, list, ref, profile, web({ [s.link!]: { text: article } }), "2027-01-01", [], { before: 8053, after: 8053 - 255, apify_used: 0.04 });
  k.done.c02.failures = ["nothing for danuser.example", "rate_limited"].map((code, n) => ({ id: `c02-alexandria-${n}`, about: "c02", path: "with_alexandria", asked: "predictleads/companies/news-events", http: 500, code, we_called_it: "provider_failed" })); const f = await evaluate(k, list, ref, profile, web({}), "2027-01-01"); assertEquals(f.failures.map((x) => [x.asked, x.code]), [["predictleads/companies/news-events", "other_text"], ["predictleads/companies/news-events", "rate_limited"]]); assert(!showEvaluation(f).join().includes("danuser.example"));
  const { proven: _, ...safe } = e, text = JSON.stringify(safe) + showEvaluation(e).join("\n");
  for (const x of k.done.c01.statements) for (const secret of [x.says, x.link!, x.quote]) assert(!secret || !text.includes(secret), secret); assert(!/daily\.example|boards\.greenhouse|Dayton|opens new/i.test(text));
  const c = e.claims.find((x) => x.id === s.id)!; assertEquals([c.shown, c.day, c.paths, c.company_fits, c.names_company], ["shown", "on_page", "only_alexandria", true, true]); assertEquals(e.claims.filter((x) => x.about === "c02").map((x) => x.shown), ["not_readable", "not_readable"], "a page that refuses is not a page that contradicts");
  assertEquals([e.spending.credits, e.spending.held, e.spending.firecrawl_agrees, e.spending.apify_agrees], [spent(k.ledger) + plainSpent(k.plain).credits, 0, true, true]); assertEquals(e.spending.credits, 255);
  k.ledger.find((x) => x.capability.startsWith("predictleads"))!.state = "uncertain"; k.plain.find((x) => x.key.includes("/v2/search"))!.state = "released";
  const one = (after: number) => evaluate(k, list, ref, profile, web({}), "2027-01-01", [], { before: 8053, after }).then((x) => [x.spending.credits, x.spending.held, x.spending.firecrawl_agrees]);
  assertEquals([await one(8053 - 251), await one(8053 - 241), await one(8053 - 240), await one(8053 - 252)], [[241, 10, true], [241, 10, true], [241, 10, false], [241, 10, false]]); assertEquals(paid(k).find((p) => p.what === "firecrawl search")!.not_charged, 1);
});

/** The size of the real first ten: 3, 1 and 1 findings today, and 2 and 1 more with Alexandria. All invented. */
async function firstTen(todayCredits = 29) {
  const ref = await reference(), d = desk(world(), { "ref.json": ref }); await d.go(...AUTO); const k = d.kept(), say = (id: string, n: number, tool: string) => ({ id: `${id}-${n}`, about: id, kind: "event" as const, says: `Finding ${n} number${n} about thing${n}`, date: "2026-12-20", dated: true, link: `https://daily.example/${id}/${n}`, quote: "", tools: [tool] });
  for (const x of Object.values(k.done)) { const [a, b] = ({ c02: [3, 2], c04: [1, 1], c07: [1, 0] } as Record<string, number[]>)[x.id] ?? [0, 0]; x.statements = [...Array.from({ length: a }, (_, n) => say(x.id, n, "today")), ...Array.from({ length: b }, (_, n) => say(x.id, a + n, "predictleads/companies/news-events"))]; x.today.claims = x.statements.slice(0, a).map((s) => s.id); x.with_alexandria.claims = x.statements.map((s) => s.id); }
  const rows = k.plain.filter((x) => x.key.includes("/v2/search")); for (const r of rows) r.credits = todayCredits / rows.length; const bought = k.ledger.filter((x) => x.capability.startsWith("predictleads")); for (const r of bought) r.actual = (169 - todayCredits) / bought.length;
  return { k, ref };
}
Deno.test("what the judges can still change is worked out with the real score, and no answer is kept", async () => {
  const { k, ref } = await firstTen(), before = JSON.stringify(k), e = await evaluate(k, list, ref, profile, web({}), "2027-01-01"); assertEquals(JSON.stringify(k), before);
  assertEquals([e.reach!.combinations, e.reach!.most_companies_gained, e.reach!.most_companies_lost], [3 ** 8, 2, 0]); assert(!e.reach!.possible.includes("go_on")); assert(e.reach!.possible.includes("stop")); assert(showEvaluation(e).some((l) => l.includes("out of reach")));
  assertEquals(e.tools.find((t) => t.tool === "predictleads/companies/news-events"), { tool: "predictleads/companies/news-events", credits: 70, asked: 10, empty: 0, extra_claims: 3, only_from_it: 3, shown_on_page: 0, about_a_fitting_company: 3 - (list[3].outside_us ? 1 : 0), companies: ["c02", "c04"] });
  // Six companies that only Alexandria has something for would be enough. The same code then says so.
  for (const id of ["c01", "c03", "c05", "c06", "c08", "c09"]) { const x = k.done[id], s = { ...k.done.c02.statements[4], id: `${id}-9`, about: id }; x.statements = [s]; x.with_alexandria.claims = [s.id]; } for (const id of ["c02", "c04"]) { const x = k.done[id]; x.statements = x.statements.slice(0, 1); x.with_alexandria.claims = x.today.claims = [x.statements[0].id]; } for (const r of k.ledger) if (r.actual) r.actual = 0.5;
  const six = (await evaluate(k, list, ref, profile, web({}), "2027-01-01")).reach!; assertEquals([six.most_companies_gained, six.possible.includes("go_on")], [6, true]);
});

Deno.test("a quote, a headline and a day are looked for word for word; near is not the same", () => {
  const p = (text: string, status = 200) => ({ status, hosts: [], text: `${text} <p>${"More words about the town and its people. ".repeat(3)}</p>` }), s = { kind: "event" as const, says: "Acme Tools opens second plant in Dayton", quote: "Acme Tools will open a second plant. It hires forty people in Dayton." };
  assertEquals(onPage(s, "Acme Tools, Inc.", p("<h1>News</h1>Acme Tools will open a second plant.<img> It hires forty people in Dayton.")), { shown: "shown", names_company: true });
  assertEquals(onPage(s, "Acme Tools", p("<h1>Acme Tools opens second plant in Dayton</h1>")).shown, "shown"); assertEquals(onPage(s, "Acme Tools", p("Acme Tools will open a second plant.")).shown, "partly"); assertEquals(onPage(s, "Acme Tools", p("Another firm opens a second plant in Dayton")).shown, "not_shown");
  assertEquals([onPage(s, "Acme Tools", p("", 403)).shown, onPage(s, "Acme Tools", { status: 200, hosts: [], text: "Just a moment" }).shown], ["not_readable", "not_readable"]);
  const job = { kind: "opening" as const, says: "Acme Tools is hiring: Plant Manager", quote: "Acme Tools was advertising a Plant Manager role, first seen on 2026-12-20." }; assertEquals([onPage(job, "Acme Tools", p("Plant Manager. Acme Tools is hiring now")).shown, onPage(job, "Acme Tools", p("Acme Tools: this vacancy is closed")).shown], ["shown", "not_shown"]);
  for (const t of ["December 20, 2026", "Dec 20, 2026", "20 December 2026", "12/20/2026", "20.12.2026", '<meta content="2026-12-20T09:00">']) assert(dayOnPage("2026-12-20", `<p>x ${t} y</p>`), t); for (const t of ["December 2, 2026", "December 20, 2025", "120 December 2026"]) assert(!dayOnPage("2026-12-20", `<p>x ${t} y</p>`), t);
});

Deno.test("the judging page fills in nothing and gives nothing away; what it saves is what the collection reads", async () => {
  const d = desk(); await d.go(...live); const s = d.store["out/judge.json"] as JudgeSheet, html = judgePage({ ...s, claims: [{ ...s.claims[0], says: "</script><script>alert(1)</script>" }, ...s.claims.slice(1)] }, { country: "United States", min: 20, max: 500 }, "judge-a.json");
  assertEquals(html.split("</script>").length, 2, "a claim cannot end the script"); assert(!/predictleads|hirebase|firecrawl|alexandria|apify|credits|not_shown/i.test(html)); assert(html.includes("default-src 'none'"));
  assertEquals(unfinished(s), ["your name", `${s.claims.length} of ${s.claims.length} lines`]); assertEquals([unfinished(answer(s, "J")), unfinished(answer(s, "J", (c) => c.id === s.claims[0].id ? { would_act: null } : {}))], [[], [`1 of ${s.claims.length} lines`]]);
});

// ── the new shared-research rules on the same saved answers ──

const noNames = (text: string) => { for (const c of list.slice(0, 10)) for (const w of [c.name, dom(c.name)]) assert(!text.includes(w), w); };
Deno.test("replay: the new rules read the saved answers, buy nothing, and leave the old result alone", async () => {
  const small = new Set(list.filter((c) => c.outside_us || c.under_20_people).map((c) => c.name)), asked = (b: Record<string, unknown>) => (b.searches as string[] | undefined)?.[0] ?? "";
  const ref = await reference(), d = desk(world((_, b) => small.has(asked(b)) ? { json: [row(asked(b), { employeeCountRange: { start: 2, end: 10 } })] } : null), { "ref.json": ref }); await d.go(...AUTO); const k = d.kept(), was = JSON.stringify(k), sent = d.w.sent.length;
  const x = await replay(k, list, ref, profile, { today: "2027-01-01" }); assertEquals([x.problems, x.rows.length, d.w.sent.length, JSON.stringify(k)], [[], 10, sent, was]);
  const c = x.rows[0]; assertEquals([c.website.now, c.website.with_alexandria, c.fit.now], ["right", "right", "right"]); const no = x.rows.find((r) => r.fit.truth === "does_not_fit")!; assertEquals([no.fit.now, no.fit.because], ["right", ["size_outside_the_ideal_customer"]]);
  // Openings were bought for every company then. Nobody asked about hiring here, so they are not asked now.
  assert(x.rows.every((r) => r.asked.every((a) => !a.source.includes("job-openings")))); assert(c.not_bought_again.some((t) => t.tool === "predictleads/companies/job-openings"));
  // A company that is known not to fit gets one cheap look at the public news, and never the dear source.
  assertEquals([no.stop, no.asked.filter((a) => a.source.includes("news")).map((a) => a.source)], ["not_a_fit", ["firecrawl/company_news"]]);
  assert(x.rows.every((r) => r.second_agent.asked === 0 && r.second_agent.usd === 0), "ATLAS reads what LISA found");
  const text = show(x).join("\n"); noNames(text + JSON.stringify(x)); for (const w of ["Nothing was bought", "stays as it was", "development set", "not reviewed by people"]) assert(text.includes(w), w);
});
Deno.test("replay: a question nobody asked then is named and never answered with a guess", async () => {
  const ref = await reference(), d = desk(world((_, b) => (b.searches as string[] | undefined)?.[0] === list[0].name ? { json: [] } : null), { "ref.json": ref }); await d.go(...AUTO);
  const k = d.kept(); k.ledger = k.ledger.filter((r) => r.missionId !== "paired-c01"); const [r] = (await replay(k, list, ref, profile, { today: "2027-01-01" })).rows;
  assertEquals([r.website.now, r.fit.now], ["none", "not_decided"]); assert(r.lacking.some((l) => l.source === "firecrawl/find_website" || l.source.startsWith("alexandria/companyenrich")), JSON.stringify(r.lacking)); assert(r.asked.every((a) => a.source === "apify/company_record" || a.source === "firecrawl/company_news"));
});
Deno.test("replay: another address of unproven standing no longer removes a website, and a wrong one is not called verified", async () => {
  const name = list[0].name, ref = await reference(), ask = (b: Record<string, unknown>) => b.alexandria as { provider?: string; options?: { query?: string; company_id_or_domain?: string } } | undefined;
  // The old runner blanked the website when the second tool named a different one.
  const d = desk(world((_, b) => ask(b)?.provider === "companyenrich" && ask(b)?.options?.query === name ? { json: { success: true, data: { alexandria: [{ provider: "companyenrich", capability: "companies/autocomplete", creditsCost: 0, data: [{ name, domain: "other-works.example" }] }] } } } : b.url === "https://other-works.example/" ? { json: { success: true, data: { markdown: `${name} makes things`, metadata: { statusCode: 200, url: b.url, title: name } } } } : null), { "ref.json": ref });
  await d.go(...AUTO); const [r] = (await replay(d.kept(), list, ref, profile, { today: "2027-01-01" })).rows; assertEquals([r.website.today, r.website.with_alexandria, r.website.now], ["right", "none", "right"]);
  // And when the company record itself is a namesake's: its address may still be shown, but never as verified.
  const wrong = desk(world((_, b) => (b.searches as string[] | undefined)?.[0] === name ? { json: [row(name, { website: "https://namesake.example" })] } : ask(b)?.provider === "predictleads" && ask(b)?.options?.company_id_or_domain === "namesake.example" ? { json: { success: true, data: { alexandria: [{ provider: "predictleads", capability: "x", creditsCost: 0, data: { data: [] } }] } } } : null), { "ref.json": ref }); assertEquals(await wrong.go(...AUTO), 0, wrong.last());
  const follow: Follow = (u) => Promise.resolve(u.includes("namesake") ? { status: 200, hosts: ["namesake.example"], text: `<title>${name}</title><p>${name} sells pet food. ${"More about our food. ".repeat(20)}</p>` } : { status: 404, hosts: [], text: "" });
  const [w] = (await replay(wrong.kept(), list, ref, profile, { today: "2027-01-01", follow })).rows; assert(w.website.status !== "verified", w.website.status); assertEquals([w.website.now, w.pages_read_free > 0], ["WRONG", true]); assert(w.findings.every((f) => f.step !== "buying_intent_evidence")); assertEquals([w.who.right_one_was_stated, w.website.status], [true, w.website.status]);
});

/** One company of the ten with everything that can go wrong on the way to a finding. `hits`: what the news search brought. */
const story = (name: string, url: string, o: Record<string, unknown> = {}) => ({ url, title: `${name} opens new manufacturing plant in Dayton, Ohio`, description: `${name} opens a new manufacturing plant in Dayton, Ohio.`, snippet: `${name} opens a new manufacturing plant in Dayton, Ohio.`, date: "Dec 20, 2026", ...o });
const newsFor = (name: string, hits: unknown[]): Say => (url, b) => url.endsWith("/v2/search") && String(b.query).includes(name) ? { json: { success: true, creditsUsed: 2, data: { news: hits, web: [] } } } : null;
const first = (...says: Say[]): Say => (u, b) => { for (const s of says) { const x = s(u, b); if (x) return x; } return null; };
/** Alexandria has nothing about this company. */
const silent = (name: string): Say => (_, b) => { const a = b.alexandria as { provider: string; capability: string; options: Record<string, unknown> } | undefined; return a && [a.options.query, a.options.company_id_or_domain].some((x) => x === name || x === dom(name)) ? { json: { success: true, data: { alexandria: [{ provider: a.provider, capability: a.capability, creditsCost: 0, data: a.provider === "predictleads" ? { data: [] } : [] }] } } } : null; };
async function replayed(say: Say, o: Parameters<typeof replay>[4] = { today: "2027-01-01" }) { const ref = await reference(), d = desk(world(say), { "ref.json": ref }); assertEquals(await d.go(...AUTO), 0, d.last()); const sent = d.w.sent.length, x = await replay(d.kept(), list, ref, profile, o); assertEquals(d.w.sent.length, sent); return x; }

Deno.test("replay: two records of one name are told apart by the company's own announcement, and its news comes back as news", async () => {
  const name = list[0].name, twins: Say = (_, b) => (b.searches as string[] | undefined)?.[0] === name ? { json: [row(name), row(name, { id: "other", linkedinUrl: "https://www.linkedin.com/company/other-one", website: "https://other-one.example", employeeCountRange: { start: 2, end: 10 } })] } : null;
  const x = await replayed(first(twins, newsFor(name, [story(name, `https://${dom(name)}/news/plant`)]))), [r] = x.rows;
  assertEquals([r.website.now, r.website.status, r.website.why, r.website.open], ["right", "supported", "more_independent_sources_name_it", 1]); assertEquals([r.who.records, r.who.right_one_was_stated], [2, true]);
  assertEquals(r.findings.map((f) => [f.step, f.lacks]), [["relevant_development", ["another_company_may_be_meant"]]]); assert(r.findings.every((f) => f.step !== "qualified_opportunity" && f.step !== "buying_intent_evidence"));
  // Another independent source that names one of them does the same, if it is free.
  const [free] = (await replayed(first(twins, newsFor(name, [story(name, "https://daily.example/plant")])))).rows; assertEquals([free.website.now, free.website.status, free.website.open, free.asked.every((a) => !a.source.includes("autocomplete") || a.usd === 0)], ["right", "supported", 1, true]);
  // Without any such source nobody is picked. The news stays, as "not certain which company".
  const [none] = (await replayed(first(silent(name), twins, newsFor(name, [story(name, "https://daily.example/plant")])))).rows; assertEquals([none.website.now, none.website.status, none.fit.now], ["none", "ambiguous", "not_decided"]); assertEquals(none.findings.map((f) => f.lacks), [["it_is_not_clear_which_company_this_is"]]); noNames(show(x).join("\n") + JSON.stringify(x));
});
Deno.test("replay: a development at a company that is no customer is kept as market news, and one without a day as reported", async () => {
  const at = list.findIndex((c, n) => n < 10 && (c.outside_us || c.under_20_people)), name = list[at].name, small: Say = (_, b) => (b.searches as string[] | undefined)?.[0] === name ? { json: [row(name, { employeeCountRange: { start: 2, end: 10 } })] } : null;
  const r = (await replayed(first(small, newsFor(name, [story(name, "https://daily.example/plant")])))).rows[at]; assertEquals([r.fit.now, r.stop, r.findings.map((f) => [f.step, f.dated, f.lacks])], ["right", "not_a_fit", [["relevant_development", true, ["the_company_is_not_proven_to_be_the_one_meant", "does_not_fit", "only_one_source"]]]]);
  const plain = list[0].name, undated = (await replayed(first(silent(plain), newsFor(plain, [story(plain, `https://${dom(plain)}/news/plant`, { date: undefined })])))).rows[0]; assertEquals(undated.findings.map((f) => [f.step, f.dated, f.lacks]), [["reported", false, ["no_source_gives_a_day", "the_company_is_not_proven_to_be_the_one_meant"]]]); assertEquals(undated.missing.find((m) => m.fact === "developments"), { fact: "developments", state: "found_but_not_settled", why: "no_source_gives_a_day" });
});
Deno.test("replay: an article that was read then is read again from the file, and the site it links to is one more voice", async () => {
  const name = list[0].name, url = "https://daily.example/plant", twins: Say = (_, b) => (b.searches as string[] | undefined)?.[0] === name ? { json: [row(name), row(name, { id: "other", linkedinUrl: "https://www.linkedin.com/company/other-one", website: "https://other-one.example" })] } : null;
  const page: Say = (u, b) => u.endsWith("/v2/scrape") && b.url === url ? { json: { success: true, data: { markdown: `${name} opens new manufacturing plant in Dayton, Ohio\n\nDecember 20, 2026\n\n[${name}](https://${dom(name)}) opens a new manufacturing plant in Dayton, Ohio.`, metadata: { statusCode: 200, url, title: "News" } } } } : null;
  const [r] = (await replayed(first(silent(name), twins, page, newsFor(name, [story(name, url)])))).rows; assertEquals([r.asked.filter((a) => a.source === "firecrawl/read_article").length, r.website.now, r.website.status, r.findings.map((f) => f.step)], [1, "right", "supported", ["relevant_development"]], JSON.stringify([r.website, r.lacking, r.findings]));
});
Deno.test("replay: a search that was asked with a website in it is no independent word for that website", async () => {
  const name = list[0].name, r = (await replayed(first(silent(name), newsFor(name, [story(name, `https://${dom(name)}/news/plant`)])))).rows[0]; assertEquals([r.website.now, r.website.status, r.who.voices], ["right", "supported", 1]);
});
Deno.test("replay: why the first version showed nothing is read from its own record, one reason for each company", async () => {
  const r = (o: Partial<First["rows"][number]>): First["rows"][number] => ({ id: "c01", stop: "answered", website: { now: "right", status: "supported", why: "t" }, fit: { now: "right" }, asked: [], lacking: [], events: { company_development: 0 }, not_shown: {}, ...o }), news = (outcome: string) => [{ source: "firecrawl/company_news", outcome, usd: 0.004 }];
  assertEquals([whyNothing(r({ stop: "identity_unclear" })), whyNothing(r({ stop: "not_a_fit" })), whyNothing(r({ stop: "nothing_worth_asking", lacking: [{ source: "firecrawl/company_news", usd: 0.008 }] })), whyNothing(r({ asked: news("answered"), not_shown: { undated: 2 } })), whyNothing(r({ asked: news("nothing") })), whyNothing(r({ asked: news("nothing"), lacking: [{ source: "alexandria/predictleads/companies/news-events", usd: 0.02 }] })), whyNothing(r({ asked: news("answered"), events: { company_development: 1 } }))], ["identity", "stop_rule", "answer_not_saved", "event_filter", "nothing_in_the_answer", "answer_not_saved", null]);
  const x = await replayed(() => null), then: First = { method: "shared-research-1, replayed on saved answers", rows: x.rows.map((y, n) => r({ id: y.id, stop: n % 2 ? "not_a_fit" : "identity_unclear" })) }, text = show(x, then).join("\n");
  for (const w of ["BEFORE AND AFTER", "WHY THE FIRST VERSION SHOWED NOTHING", "together: identity 5, stop_rule 5", "WHAT BECAME OF THE OLD FINDINGS", "QUESTIONS WITHOUT A SAVED ANSWER", "first version"]) assert(text.includes(w), w); noNames(text); assert(show(x).join("\n").includes("No file of the first version was found"));
  // Every old finding is accounted for exactly once, and what nobody has is priced and not guessed.
  for (const y of x.rows) { assertEquals(new Set(y.old_claims.map((c) => c.id)).size, y.old_claims.length); for (const c of y.old_claims) assert(c.because && !/[A-Z ]/.test(c.because), c.because); assertEquals(y.old.with_alexandria.claims <= y.old_claims.length, true); for (const l of y.lacking) assert(l.usd >= 0); for (const m of y.missing) assert(m.state !== undefined && m.why); }
});

Deno.test("replay: a link with www and tracking parts is still the same article, and what is gone names the step where it was lost", async () => {
  const name = list[0].name, say = newsFor(name, [story(name, "https://www.daily.example/plant/?utm_source=feed")]), [r] = (await replayed(say)).rows, c = r.old_claims.find((x) => x.path === "today")!;
  // The benchmark kept the cleaned link. Compared letter by letter this finding read as "gone", although it is shown.
  assertEquals([isKept(c), c.dated_then, c.dated_now, r.findings.some((f) => f.known_before)], [true, true, true, true]); assert(show(await replayed(say)).some((l) => l.includes("the same article is still shown: ")));
  const ref = await reference(), d = desk(world(say), { "ref.json": ref }); await d.go(...AUTO); const at = async (link: string) => { const k = d.kept(), x = k.done.c01.statements.find((y) => y.id === c.id)!; x.link = link; x.date = "2026-06-01"; return (await replay(k, list, ref, profile, { today: "2027-01-01" })).rows[0].old_claims.find((y) => y.id === c.id)!; };
  const other = await at("https://elsewhere.example/a"); assertEquals([other.now, other.because, isKept(other)], ["gone", "its_link_is_not_in_the_saved_news_answer", false]);
  // Another article about such an event at that time is no proof that it is the same one, so it does not count as kept.
  const k = d.kept(); k.done.c01.statements.find((y) => y.id === c.id)!.link = "https://elsewhere.example/a"; const maybe = (await replay(k, list, ref, profile, { today: "2027-01-01" })).rows[0].old_claims.find((y) => y.id === c.id)!; assertEquals([maybe.now, isKept(maybe)], ["maybe", false]);
});

// ── the targeted recovery: the open questions of replay 2, once, for real ──

/** The first company has two records, no address from Alexandria, and an article nobody opened. */
async function recovery(say: Say, o: { fetch?: RecoverIo["fetch"]; kept?: (k: Kept) => void; before?: (x: Replay) => void; agree?: boolean } = {}) {
  const name = list[0].name, twins: Say = (_, b) => (b.searches as string[] | undefined)?.[0] === name ? { json: [row(name), row(name, { id: "other", linkedinUrl: "https://www.linkedin.com/company/other-one", website: "https://other-one.example" })] } : null, ref = await reference(), d = desk(world(first(silent(name), twins, say)), { "ref.json": ref }); assertEquals(await d.go(...AUTO), 0, d.last());
  // Only this company has open questions; the others stay out of the way.
  const k = d.kept(); o.kept?.(k); const before = await replay(k, list, ref, profile, { today: "2027-01-01" }); for (const r of before.rows) if (r.id !== "c01") r.lacking = []; o.before?.(before);
  const files: Record<string, string> = { "replay-2": JSON.stringify({ ...before, method: "shared-research-2, replayed on saved answers" }), "recovery-result": "the second version's result" }, sent: { url: string; body: string }[] = [], said: string[] = [], asked: string[] = [], was = JSON.stringify(k);
  const io: RecoverIo = { read: (n) => files[n] ? JSON.parse(files[n]) : null, write: (n, v) => { files[n] = JSON.stringify(v); }, follow: () => Promise.reject(new Error("closed")), say: (t) => said.push(t), key: (w) => { asked.push(w); return w === "apify" ? "apify_api_test" : "fc-test"; }, confirm: (_, a) => { asked.push(a); return o.agree !== false; }, now: () => new Date("2027-01-02T00:00:00Z"),
    fetch: (url, init) => { sent.push({ url, body: String(init.body) }); assert(files.recovery.includes('"state":"sent"'), "written down before it leaves"); return o.fetch ? o.fetch(url, init) : answerTo(name)(url, init); } };
  const f = { kept: k, companies: list, reference: ref, profile, proven: [] }, go = async (...a: string[]) => { said.length = 0; asked.length = 0; const code = await recover(["--reference=r.json", ...a], f, io); return { code, text: said.join("\n"), asked: [...asked] }; };
  return { go, files, sent, name, before, plan: () => JSON.parse(files["recovery-plan"]) as Plan, journal: () => JSON.parse(files.recovery) as Journal, print: async () => /Fingerprint of this list: (\w+)/.exec((await go()).text)![1], untouched: () => assertEquals(JSON.stringify(k), was) };
}
/** The company's own page names its LinkedIn page; the other address does not open; the article and the web search know the site. */
const answerTo = (name: string): RecoverIo["fetch"] => (_, init) => {
  const b = JSON.parse(String(init.body)), ok = (v: unknown) => Promise.resolve(Response.json({ success: true, ...v as object }));
  if (b.query) return ok({ creditsUsed: 2, data: { news: [], web: [{ url: `https://${dom(name)}/`, title: name, description: `${name} makes things` }] } });
  if (String(b.url).includes("other-one")) return Promise.resolve(Response.json({ success: false, error: "could not be opened" }, { status: 500 }));
  return ok({ data: { markdown: `${name} opens a new manufacturing plant in Dayton, Ohio.\n\nDecember 20, 2026\n\n[${name}](https://${dom(name)})`, links: [`https://www.linkedin.com/company/${dom(name).split(".")[0]}`], metadata: { statusCode: 200, url: b.url, title: name } } });
};
const NEWS = (name: string) => newsFor(name, [story(name, "https://www.daily.example/plant/?utm_source=feed")]), noName = (t: string) => { for (const w of [list[0].name, dom(list[0].name), "daily.example", "other-one"]) assert(!t.includes(w), w); };

Deno.test("recovery: the list holds the open questions of replay 2 and nothing else, and making it sends nothing", async () => {
  const r = await recovery(NEWS(list[0].name)), x = await r.go(), open = r.before.rows[0].lacking; assertEquals([x.code, r.sent.length, x.asked], [0, 0, []]); assert(open.length >= 2, JSON.stringify(open));
  assertEquals(r.plan().items.map((i) => [i.id, i.source, i.most_usd]).sort(), open.map((l) => ["c01", l.source, l.usd]).sort()); assertEquals([r.plan().not_the_benchmark, r.plan().not_the_sealed_evaluation, r.plan().cap_usd], [true, true, HARD_CAP_USD]); noName(x.text); r.untouched();
  // The rules think of more than replay 2 printed: named, not on the list.
  const less = await recovery(NEWS(list[0].name), { before: (b) => { b.rows[0].lacking = b.rows[0].lacking.slice(0, 1); } }); const y = await less.go(); assertEquals(less.plan().items.length, 1); assert(y.text.includes("not_one_of_the_open_questions_of_replay_2"));
  const none = await recovery(NEWS(list[0].name)); delete none.files["replay-2"]; assertEquals((await none.go()).code, 1); assertEquals(none.files["recovery-plan"], undefined);
});
Deno.test("recovery: what was sent then without a clear answer, or answered then, is not bought again", async () => {
  const plainRow = (key: string, state: "unclear" | "answered"): Kept["plain"][number] => ({ key, about: "c01", path: "site_check", state, max: { credits: 1, usd: 0 }, credits: 1, usd: 0, ms: 1, http: state === "answered" ? 200 : null, body: "" }), page = (u: string) => `https://api.firecrawl.dev/v2/scrape\n${JSON.stringify({ url: u, formats: ["markdown"], onlyMainContent: true })}`;
  const r = await recovery(NEWS(list[0].name), { kept: (k) => { k.plain.push(plainRow(page(`https://www.${dom(list[0].name)}`), "unclear")); } }), x = await r.go(); assert(x.text.includes("sent_then_without_a_clear_answer"), x.text); assert(r.plan().items.every((i) => i.source !== "firecrawl/company_page"));
  const q = (await recovery(NEWS(list[0].name))); await q.go(); const find = q.plan().items.find((i) => i.source === "firecrawl/find_website")!; assert(find);
  const again = await recovery(NEWS(list[0].name), { kept: (k) => { k.plain.push(plainRow(`https://api.firecrawl.dev/v2/search\n${JSON.stringify({ query: find.options.query, limit: 3 })}`, "answered")); } }); assert((await again.go()).text.includes("answered_then"));
});
Deno.test("recovery: it sends the approved list once, under the cap, and a second start sends nothing", async () => {
  const r = await recovery(NEWS(list[0].name)), id = await r.print();
  for (const a of [["--live"], ["--live", "--plan=000000000000"], ["--live", "--result"], ["--live", `--plan=${id}`, "--limit=5"]]) { const x = await r.go(...a); assert(x.code !== 0 && x.text.includes(a.includes("--result") ? "not both" : "Nothing was sent"), x.text); } assertEquals(r.sent.length, 0);
  const x = await r.go("--live", `--plan=${id}`), items = r.plan().items; assertEquals(x.code, 0, x.text); assertEquals([r.sent.length, new Set(r.sent.map((s) => s.url + s.body)).size], [items.length, items.length]); noName(x.text);
  assertEquals(x.asked, [`SPEND UP TO $${items.reduce((n, i) => n + i.most_usd, 0).toFixed(3)}`, "firecrawl"]); const spent = r.journal().rows.reduce((n, y) => n + y.held_usd, 0); assert(spent > 0 && spent <= HARD_CAP_USD); assert(r.journal().rows.every((y) => y.state === "settled")); assert(!r.files.recovery.includes("fc-test"));
  const again = await r.go("--live", `--plan=${id}`); assertEquals([again.code, r.sent.length, again.asked], [0, items.length, []]); assertEquals((await r.go()).code, 1, "no new list after money was spent"); r.untouched();
  const no = await recovery(NEWS(list[0].name), { agree: false }); assertEquals((await no.go("--live", `--plan=${await no.print()}`)).code, 1); assertEquals([no.sent.length, no.files.recovery], [0, undefined]);
});
Deno.test("recovery: an unclear charge, a higher price or a refusal ends it", async () => {
  const cases: [string, RecoverIo["fetch"], number][] = [["charge_unclear", () => Promise.reject(new Error("timeout")), 1], ["the_provider_refused", () => Promise.resolve(Response.json({ success: false }, { status: 402 })), 1], ["a_price_was_higher_than_approved", (_, i) => Promise.resolve(Response.json(JSON.parse(String(i.body)).query ? { success: true, creditsUsed: 9, data: { news: [], web: [] } } : { success: false }, { status: JSON.parse(String(i.body)).query ? 200 : 500 })), -1]];
  for (const [why, fetch, n] of cases) {
    const r = await recovery(NEWS(list[0].name), { fetch }), id = await r.print(), x = await r.go("--live", `--plan=${id}`); assertEquals(x.code, 1); assert(x.text.includes(`STOPPED: ${why}`), x.text); const was = r.sent.length; if (n > 0) assertEquals(was, n);
    const row = r.journal().rows.at(-1)!; if (why === "charge_unclear") assertEquals([row.state, row.held_usd], ["sent", row.most_usd]); if (why === "the_provider_refused") assertEquals(row.held_usd, 0);
    if (why === "the_provider_refused") continue;
    const again = await r.go("--live", `--plan=${id}`); assertEquals([again.code, r.sent.length], [1, was]); assert(again.text.includes("Nothing was sent"));
    // A higher price than approved is a new decision, whatever was looked up.
    if (why !== "charge_unclear") { assertEquals([(await r.go("--live", `--plan=${id}`, "--charge-checked")).code, r.sent.length], [1, was]); }
  }
});
Deno.test("recovery: after a look at the usage page the others go on, and the unclear one counts in full and is never sent again", async () => {
  let n = 0; const r = await recovery(NEWS(list[0].name), { fetch: (u, i) => ++n === 1 ? Promise.reject(new Error("timeout")) : answerTo(list[0].name)(u, i) }), id = await r.print(), items = r.plan().items; await r.go("--live", `--plan=${id}`); assertEquals(r.sent.length, 1);
  const x = await r.go("--live", `--plan=${id}`, "--charge-checked"); assertEquals([x.code, r.sent.length], [0, items.length], x.text); assertEquals(x.asked[0], `SPEND UP TO $${items.slice(1).reduce((a, i) => a + i.most_usd, 0).toFixed(3)}`);
  assertEquals(new Set(r.sent.map((s) => s.url + s.body)).size, items.length); assertEquals([r.journal().rows[0].state, r.journal().rows[0].held_usd, r.journal().halt], ["sent", items[0].most_usd, null]); assert((await r.go("--result")).text.includes("NO CLEAR ANSWER"));
});
Deno.test("recovery: a mistyped key buys nothing, so the same request may go at the next start", async () => {
  let n = 0; const r = await recovery(NEWS(list[0].name), { fetch: (u, i) => ++n === 1 ? Promise.resolve(Response.json({ success: false }, { status: 401 })) : answerTo(list[0].name)(u, i) }), id = await r.print(), items = r.plan().items; await r.go("--live", `--plan=${id}`); assertEquals([r.sent.length, r.journal().rows[0].state, r.journal().rows[0].held_usd], [1, "refused_unpaid", 0]);
  const x = await r.go("--live", `--plan=${id}`); assertEquals([x.code, r.sent.length, x.asked.length], [0, items.length + 1, 2], x.text); assertEquals(r.journal().rows.filter((y) => y.state === "settled").length, items.length);
});
Deno.test("recovery: a list that was changed after it was approved sends nothing, and an unknown request never leaves", async () => {
  const r = await recovery(NEWS(list[0].name)), id = await r.print(), change = (f: (p: Plan) => void) => { const p = r.plan(); f(p); r.files["recovery-plan"] = JSON.stringify(p); }, was = r.files["recovery-plan"];
  for (const f of [(p: Plan) => { p.items[0].options = { url: "https://elsewhere.example/" }; }, (p: Plan) => { p.items[0].most_usd = 0.02; }, (p: Plan) => { p.cap_usd = 5; }, (p: Plan) => { for (let n = 0; n < 9; n++) p.items.push({ ...p.items[0], question: `x${n}` }); }]) { change(f); const x = await r.go("--live", `--plan=${id}`); assertEquals([x.code, r.sent.length, x.asked], [1, 0, []], x.text); r.files["recovery-plan"] = was; }
  // Approved by its own fingerprint, but the request it would make is another one than the one that was written down.
  change((p) => { p.items[0].http = "0".repeat(64); }); const now = /list on this computer \((\w+)\)/.exec((await r.go("--live", "--plan=x")).text)![1], x = await r.go("--live", `--plan=${now}`); assertEquals([x.code, r.sent.length], [1, 0]); assert(x.text.includes("STOPPED"));
});
Deno.test("recovery: each limit holds on its own, also for a list with a matching fingerprint", async () => {
  const r = await recovery(NEWS(list[0].name)), id = await r.print(), good = r.plan(), was = r.files["recovery-plan"];
  for (const [why, f] of [["the most for one list", (p: Plan) => { for (let n = 0; n < 9; n++) p.items.push({ ...p.items[0], question: `x${n}`, most_usd: 0 }); }], ["more than the cap", (p: Plan) => { p.items[0].most_usd = 0.03; }], ["another cap", (p: Plan) => { p.cap_usd = 5; }]] as [string, (p: Plan) => void][]) {
    const p = structuredClone(good); f(p); assert(planProblem(p), why); r.files["recovery-plan"] = JSON.stringify(p); const x = await r.go("--live", `--plan=${await planHash(p)}`); assertEquals([x.code, r.sent.length, x.asked], [1, 0, []], why); assert(x.text.includes("no usable plan"), x.text);
  }
  r.files["recovery-plan"] = was; const book = (rows: Journal["rows"], plan = id): Journal => ({ kind: good.kind, plan, rows, ledger: [], halt: null }), row = (question: string, held_usd: number): Journal["rows"][number] => ({ question, id: "c01", source: "firecrawl/company_page", state: "settled", most_usd: held_usd, held_usd, outcome: "nothing", detail: null, http: 200, body: "{}", sent_at: "2027-01-01T00:00:00Z" });
  // Money that was spent before counts: what is left of the cap is not enough for the next one.
  r.files.recovery = JSON.stringify(book([row("earlier", 0.031)])); const full = await r.go("--live", `--plan=${id}`); assertEquals([full.code, r.sent.length], [1, 0]); assert(full.text.includes("the_cap_would_be_passed"));
  // It was interrupted after the first one: only the second one leaves.
  r.files.recovery = JSON.stringify(book([row(good.items[0].question, 0.002)])); const rest = await r.go("--live", `--plan=${id}`); assertEquals([rest.code, r.sent.length], [0, good.items.length - 1], rest.text);
  r.files.recovery = JSON.stringify(book([row("x", 0)], "another")); for (const a of [["--live", `--plan=${id}`], ["--result"]]) assert((await r.go(...a)).text.includes("belongs to another list"));
  const j = book([row(good.items[0].question, 0.002)]); await send({ ...good, items: [good.items[0]] }, j, "", { firecrawl: "k", apify: "" }, { write: () => {}, now: () => new Date(), fetch: () => { throw new Error("sent twice"); } } as unknown as RecoverIo); assertEquals([j.rows.length, j.halt], [1, null]);
});
Deno.test("recovery: one search of a company still answers when the question is worded differently later, a page never does", async () => {
  const r = await recovery(NEWS(list[0].name)), id = await r.print(); await r.go("--live", `--plan=${id}`); const used = new Set<string>(), a = await answers(r.journal(), r.plan(), used), find = sourceById("firecrawl/find_website")!, page = sourceById("firecrawl/company_page")!;
  assert(a("c01", find, { options: { query: "in other words" }, usd: 0.004 })); assertEquals(used.size, 1); assertEquals([a("c01", page, { options: { url: "https://elsewhere.example/" }, usd: 0.002 }), a("c02", find, { options: { query: "in other words" }, usd: 0.004 })], [null, null]);
});
Deno.test("recovery: an Alexandria question needs its terms, also in our own test workspace", async () => {
  const name = list[0].name, r = await recovery(() => null, { kept: (k) => { k.ledger = k.ledger.filter((y) => y.missionId !== "paired-c01"); }, fetch: (_, i) => { const b = JSON.parse(String(i.body)); return b.alexandria ? Promise.resolve(Response.json({ success: true, data: { creditsCost: 0, alexandria: [{ creditsCost: 0, data: [{ name, domain: dom(name) }] }] } })) : answerTo(name)("", i); } });
  const id = await r.print(); assert(r.plan().items.some((i) => i.source.startsWith("alexandria/companyenrich"))); const no = await r.go("--live", `--plan=${id}`); assertEquals([no.code, r.sent.length, no.asked], [1, 0, []]); assert(no.text.includes("Terms not marked as accepted: companyenrich"));
  const yes = await r.go("--live", `--plan=${id}`, "--terms-accepted=companyenrich"); assertEquals(yes.code, 0, yes.text); assertEquals(r.sent.length, r.plan().items.length);
});
Deno.test("recovery: the result compares before and after with the same rules, is labelled, and leaves the benchmark alone", async () => {
  const r = await recovery(NEWS(list[0].name)); assertEquals((await r.go("--result")).code, 1); const id = await r.print(); await r.go("--live", `--plan=${id}`); const n = r.sent.length, x = await r.go("--result"); assertEquals([x.code, r.sent.length, x.asked], [0, n, []], x.text); noName(x.text); r.untouched();
  for (const w of ["development set", "Not the benchmark of 2026-12-31", "Not the sealed evaluation", "not reviewed by people", "1 WHICH COMPANY IS IT", "2 DID IT HAPPEN", "3 IS IT A CUSTOMER", "4 WHAT IS THE EVIDENCE WORTH", "5 WHAT DID IT COST", "STILL OPEN"]) assert(x.text.includes(w), w);
  assertEquals(r.files["recovery-result"], "the second version's result", "an earlier result is never written over"); const saved = JSON.parse(r.files["recovery-result-3"]) as { before: Replay; after: Replay; not_the_benchmark: boolean }, [b, a] = [saved.before.rows[0], saved.after.rows[0]]; assertEquals([b.website.now, b.website.status, b.findings.map((f) => f.step)], ["none", "ambiguous", ["reported"]]); assertEquals([a.website.now, a.findings[0].dated, a.old_claims.filter(isKept).length > 0], ["right", true, true]); assert(a.website.status === "verified" || a.website.status === "supported"); assert(x.text.includes("c01  website none, ambiguous  ->  website right"), x.text);
  assertEquals(JSON.parse(r.files["replay-2"]).rows.length, 10); assertEquals(saved.after.rows.map(leadWithoutProof).filter((n) => n > 0), []); assert(x.text.includes("a lead without a proven company (must be 0)"));
});
Deno.test("replay: a lead without proof is counted whatever it is called, and the counter reads 0 on every saved answer", async () => {
  const x = await replayed(first(newsFor(list[0].name, [story(list[0].name, "https://daily.example/plant")]))); assertEquals(x.rows.map(leadWithoutProof).filter((n) => n > 0), []); assert(show(x).some((l) => /A LEAD WITHOUT A PROVEN COMPANY \(must be 0\).* 0$/.test(l)), show(x).join("\n"));
  const f = (step: string, lacks: string[]) => ({ step, lacks }), at = (status: string, open: number, ...findings: ReturnType<typeof f>[]) => leadWithoutProof({ website: { status, open }, findings } as unknown as ReplayRow);
  // The case that was found: "qualified opportunity" beside "not proven to be the one meant" and "only one source".
  assertEquals(at("supported", 0, f("qualified_opportunity", ["the_company_is_not_proven_to_be_the_one_meant", "only_one_source"])), 1); assertEquals([at("supported", 0, f("qualified_opportunity", [])), at("verified", 1, f("buying_intent_evidence", [])), at("verified", 0, f("buying_intent_evidence", ["only_one_source"]))], [1, 1, 1]);
  assertEquals([at("verified", 0, f("qualified_opportunity", ["not_a_trigger_the_customer_named"]), f("buying_intent_evidence", [])), at("supported", 0, f("relevant_development", ["only_one_source"]))], [0, 0]);
});
Deno.test("reconciliation: from what was paid to what is estimated, every dollar has a line, and what has none is printed", async () => {
  const r = await recovery(NEWS(list[0].name)), id = await r.print(); await r.go("--live", `--plan=${id}`); await r.go("--result"); const j = r.journal(), res = JSON.parse(r.files["recovery-result-3"]) as Result, kept = { ledger: [], plain: [] as unknown[] } as unknown as Kept, text = (o: Partial<Parameters<typeof reconcile>[0]> = {}) => reconcile({ journal: j, plan: r.plan(), kept, results: [["recovery-result-3", res]], ...o }).join("\n");
  const b = bridge(j, res, kept), paid = j.rows.reduce((n, x) => n + x.held_usd, 0); assert(b.bought > 0); assertEquals(b.not_explained, 0); assert(Math.abs(b.bought + b.outside.reduce((n, x) => n + x.held_usd, 0) - paid) < 1e-9); assert(text().includes("NOT EXPLAINED") && /NOT EXPLAINED\s+\$0\.0000/.test(text())); noName(text());
  // A front page that was read free is in the estimate, because the product would pay for it, and it was not paid.
  const more = structuredClone(res), row = more.after.rows[0]; row.asked.push({ source: "firecrawl/company_page", outcome: "answered", usd: 0.002 }); row.pages_read_free++; const c = bridge(j, more, kept); assertEquals([c.read_free, c.not_explained, +(c.after - b.after).toFixed(5)], [0.002, 0, 0.002]);
  // Two amounts in one file that do not belong together: said, and never smoothed over.
  const odd = { ...res, before: { ...res.before, rows: res.before.rows.map((y) => ({ ...y })) }, spent_usd: 1 }; assert(text({ results: [["x", odd]] }).includes("PROBLEM: the file states $1.0000"));
  // Asked for now as well: explained when the benchmark's own file has such an answer for this company, and otherwise said to be unexplained.
  const moved = structuredClone(res); moved.after.rows[1].asked.push({ source: "firecrawl/read_article", outcome: "answered", usd: 0.002 }); const gone = moved.after.rows[2].asked.pop()!, m = bridge(j, moved, kept); assertEquals([m.on_file, m.not_asked_any_more, m.not_explained, m.unknown.map((y) => y.id)], [0, gone.usd, 0.002, ["c02"]]); assert(text({ results: [["x", moved]] }).includes("NOT EXPLAINED: c02 firecrawl/read_article"));
  const on = (about: string, key: string) => ({ ledger: [], plain: [{ about, state: "answered", key }] }) as unknown as Kept; assertEquals([on("c02", "https://api.firecrawl.dev/v2/scrape\n{}"), on("c03", "https://api.firecrawl.dev/v2/scrape\n{}"), on("c02", "https://api.firecrawl.dev/v2/search\n{}")].map((k) => bridge(j, moved, k).not_explained), [0, 0.002, 0.002]);
  const dearer = structuredClone(res); dearer.after.rows[0].asked.find((y) => y.source === "firecrawl/find_website")!.usd += 0.004; assert(bridge(j, dearer, kept).not_explained > 0, "an amount that is not the one that was paid is not explained by it");
  // The provider's own number is compared with ours, and a difference is said out loud.
  const dear = structuredClone(j), s = dear.rows.find((x) => JSON.parse(x.body).creditsUsed === 2)!; s.body = JSON.stringify({ creditsUsed: 7 }); assertEquals(statedUsd(s), 0.014); assert(text({ journal: dear }).includes("DIFFERENT") && text({ journal: dear }).includes("1 amounts differ")); assert(!text().includes("DIFFERENT"));
  assertEquals([statedUsd({ source: "x", body: "no json" }), statedUsd({ source: "x", body: '{"data":{"metadata":{"creditsUsed":5}}}' }), statedUsd({ source: "x", body: '{"data":{"metadata":{}}}' })], [null, 0.01, null]);
  // Unclear is never free.
  const open = structuredClone(j); open.rows[0].state = "sent"; open.rows[0].held_usd = open.rows[0].most_usd; assert(text({ journal: open }).includes("charge unclear, held in full")); assert(text({ results: [] }).includes("There is no result file yet"));
});
