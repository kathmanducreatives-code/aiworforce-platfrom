// The 30-company test's own rules: a fair list, truth written first, one cap, and a verdict nobody can talk round. Invented results.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { CAP, checkCompanies, checkTruth, type Claim, type Company, maximumCost, type Result, type Results, score, type Sheet, signTest, template, type Truth } from "../../../scripts/alexandria-bench/paired/paired.ts";

const proposed = (JSON.parse(await Deno.readTextFile(new URL("../../../scripts/alexandria-bench/paired/companies.proposed.json", import.meta.url))) as { companies: Company[] }).companies;
const full = proposed.map((c, n): Company => ({ ...c, name: c.name || `Small ${n}`, ...(n < 10 ? { board: { system: "greenhouse" as const, slug: "x1" }, check_filings: true } : {}) }));

Deno.test("the proposed list has the agreed mix; only six names are still to be filled in", () => {
  assertEquals(checkCompanies(proposed), ["no name yet: c05, c10, c15, c20, c25, c30"]);
  assertEquals(checkCompanies(full), []);
  assert(!/https?:|\.com/.test(JSON.stringify(proposed)), "no website is given away");
  assertEquals(checkCompanies([...full.slice(0, 29), { ...full[0] }]).length > 0, true);
  assert(checkCompanies(full.map((c) => ({ ...c, outside_us: false })))[0].startsWith("outside_us: 0"));
});

Deno.test("the most it can cost, with ten boards and ten filing searches, stays inside the cap", async () => {
  const c = await maximumCost(full);
  assertEquals([c.alexandria, c.other_firecrawl, c.credits, c.usd, c.fits_cap], [1025, 270, 1295, 3.31, true]);
  // Today's lookup buys up to five candidates per name. The first ten fit the approved $0.30, all thirty do not.
  assertEquals([c.apify_usd, c.first_part_apify_usd, c.first_part, c.apify_needs_approval], [0.7215, 0.2005, 415, true]);
  assert(c.credits <= CAP.credits && c.first_part < c.credits / 2);
  assertEquals((await maximumCost(full.map((x) => ({ ...x, board: { system: "greenhouse", slug: "x1" } })))).fits_cap, false, "one board for every company is too much");
});

const truthOf = (n: number): Truth => ({ id: full[n].id, website: { value: `https://www.c${n}.example/`, link: "https://register.example/1" }, country: { value: "US", link: "https://register.example/1" }, size: { value: "51-200", link: "https://register.example/1" }, fits: n % 2 === 0, events: [] });
const sheet = (by: string, x: Partial<Sheet> = {}): Sheet => ({ filled_in_by: by, finished_on: "2027-01-05", saw_results: false, companies: full.map((_, n) => truthOf(n)), ...x });

Deno.test("truth: two people, before the test, with links, and agreeing enough to measure against", () => {
  const go = (a = sheet("A"), b = sheet("B"), s = sheet("A and B")) => checkTruth(full, a, b, s, "2027-01-06").problems;
  assertEquals(go(), []);
  assertEquals(checkTruth(full, sheet("A"), sheet("B", { companies: sheet("B").companies.map((t) => ({ ...t, website: { value: `c${t.id}.example`, link: "https://x.example" } })) }), sheet("S")).agreement.website, 0);
  assert(go(sheet("A"), sheet(" a "))[0].includes("one person"));
  assert(go(sheet("A", { saw_results: true }))[0].includes("after seeing results"));
  assert(go(sheet("A", { finished_on: "2027-01-07" }))[0].includes("after the test"));
  assert(go(sheet("A", { companies: sheet("A").companies.slice(1) })).some((p) => p.includes("not there once: c01")));
  assert(go(sheet("A", { companies: sheet("A").companies.map((t, n) => n ? t : { ...t, website: { value: "https://c0.example", link: "" } as never }) })).some((p) => p.includes("no link")));
  const eight = sheet("B", { companies: sheet("B").companies.map((t, n) => n < 7 ? { ...t, fits: "unknown" as const } : t) });
  assert(go(sheet("A"), eight).some((p) => p.includes("agree on fits for only 77%")));
  assertEquals(checkTruth(full, template(full), template(full), template(full)).problems.length > 0, true, "an empty template is not a truth sheet");
});

const claim = (x: Partial<Claim> = {}): Claim => ({ id: "k", dated: true, supported: true, useful: true, repeats: null, tools: ["predictleads/companies/news-events"], ...x });
const row = (n: number, arm: Result["arm"], x: Partial<Result> = {}): Result => ({ id: full[n].id, arm, website: `https://c${n}.example`, fits: n % 2 === 0, claims: [claim()], credits: 5, held: 0, usd: 0.01, seconds: 20, bought_twice: 0, failures: { seen: 1, labelled_right: 1 }, ...x });
const truth = full.map((_, n) => truthOf(n));
/** Today finds something useful for the first ten only; the other twenty get one unsupported claim. */
const results = (change: (n: number) => Partial<Result> = () => ({}), x: Partial<Results> = {}): Results => ({ tested_on: "2027-01-06", judges: ["J", "K"], judges_saw_the_path: false, credits_by_tool: { "predictleads/companies/news-events": 300, "sec-gov/filings/form_d_search": 50 },
  results: full.flatMap((_, n) => [row(n, "today", n < 10 ? {} : { claims: [claim({ useful: false })] }), row(n, "with_alexandria", change(n))]), ...x });
const miss = (r: ReturnType<typeof score>) => r.lines.filter((l) => !l.passed).map((l) => l.measure);

Deno.test("verdict: go on only when every limit is met and the gain is larger than chance", () => {
  const r = score(truth, results());
  assertEquals([r.verdict, miss(r), r.paired], ["go_on", [], { companies_gained: 20, companies_lost: 0, chance: 0 }]);
  assertEquals(r.tools.map((t) => [t.tool.split("/")[0], t.only_from_it, t.keep]), [["predictleads", 30, true], ["sec-gov", 0, false]]);
  // Role searches are judged on their own, so they are not dropped here for bringing nothing about the 30 companies.
  assertEquals(score(truth, results(() => ({}), { credits_by_tool: { "hirebase/jobs/search": 240 } })).tools, []);
  // The same useful claim from two tools: neither is needed on its own.
  assertEquals(score(truth, results(() => ({ claims: [claim({ tools: ["predictleads/companies/news-events", "sec-gov/filings/form_d_search"] })] }))).tools.map((t) => t.keep), [false, false]);
  const close = score(truth, results((n) => n < 14 ? {} : { claims: n < 20 ? [] : [claim({ useful: false })] }));
  assertEquals([close.paired!.companies_gained, close.verdict !== "go_on"], [4, true]);
});

Deno.test("verdict: more coverage never makes up for wrong answers", () => {
  const wrong = (k: number) => score(truth, results((n) => n < k ? { website: "https://someone-else.example" } : {}));
  assertEquals([wrong(1).verdict, wrong(2).verdict, miss(wrong(2))], ["go_on", "stop", ["Wrong websites accepted"]]);
  assertEquals(score(truth, results((n) => n === 1 ? { fits: true } : {})).verdict, "stop");
  assertEquals(score(truth, results((n) => n < 4 ? { claims: [claim({ supported: false })] } : {})).verdict, "stop");
  assertEquals(score(truth, results((n) => n === 0 ? { website: null, fits: "unknown" } : {})).verdict, "go_on", "saying unknown is not a mistake");
});

Deno.test("verdict: cost, speed, repeats, dates, double buying and hidden failures each hold it back", () => {
  const one = (x: Partial<Result>) => { const r = score(truth, results((n) => n < 4 ? x : {})); return [r.verdict, miss(r)]; };
  assertEquals(one({ usd: 1 }), ["fix_and_repeat", ["Cost of one useful claim, $"]]);
  assertEquals(one({ seconds: 90 }), ["fix_and_repeat", ["Slowest 5%, seconds"]]);
  assertEquals(one({ bought_twice: 5 }), ["fix_and_repeat", ["Credits bought twice"]]);
  assertEquals(one({ failures: { seen: 2, labelled_right: 1 } }), ["fix_and_repeat", ["Failures labelled wrongly"]]);
  assertEquals(one({ claims: [claim(), claim({ id: "k2", repeats: "k" })] }), ["fix_and_repeat", ["The same thing shown twice"]]);
  assertEquals(miss(score(truth, results(() => ({ claims: [claim({ dated: false })] })))), ["Claims with a real date"]);
  // A repeated claim adds nothing to what is useful.
  assertEquals(score(truth, results(() => ({ claims: [claim(), claim({ id: "k2", repeats: "k" })] }))).b!.useful_count, 30);
});

Deno.test("results that cannot be compared are refused, not scored", () => {
  const r = results(), bad = (x: Partial<Results>) => score(truth, { ...r, ...x });
  for (const x of [{ results: r.results.slice(1) }, { judges_saw_the_path: true }, { judges: ["J", "j"] }, { results: [...r.results, ...r.results.slice(0, 2)] }]) { const s = bad(x); assertEquals([s.verdict, s.lines.length, s.problems.length > 0], ["not_usable", 0, true]); }
  assertEquals([signTest(5, 0), signTest(6, 0), signTest(8, 1), signTest(3, 3), signTest(0, 0)], [0.0625, 0.0313, 0.0391, 1, 1]);
});
