// The 30-company test's own rules: a fair list, truth written first, one cap, and a verdict nobody can talk round. Invented results.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { page, type Links, rowsFor } from "../../../scripts/alexandria-bench/paired/review.ts";
import { bandSatisfies } from "../../../supabase/functions/_shared/companySize.ts";
import { answerProblems, CAP, checkCompanies, checkTruth, checkTwo, draftSettled, fitFrom, type People, showParts, type Claim, type Company, maximumCost, type Result, type Results, score, type Sheet, signTest, template, type Truth } from "../../../scripts/alexandria-bench/paired/paired.ts";

const proposed = (JSON.parse(await Deno.readTextFile(new URL("../../../scripts/alexandria-bench/paired/companies.proposed.json", import.meta.url))) as { companies: Company[] }).companies;
const full = proposed.map((c, n): Company => ({ ...c, name: c.name || `Small ${n}`, ...(n < 10 ? { board: { system: "greenhouse" as const, slug: "x1" }, check_filings: true } : {}) }));

Deno.test("the proposed list has the agreed mix and all its names; a missing name is reported", () => {
  assertEquals(checkCompanies(proposed), []); assertEquals(checkCompanies(proposed.map((c) => c.id === "c05" ? { ...c, name: "" } : c)), ["no name yet: c05"]);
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
/** What two careful people would write: the list's own mix, each with their own links. */
const known = (c: Company, by: string): Truth => ({ id: c.id, website: { value: `https://www.${c.id}.example/`, link: `https://register.example/${by}` }, country: { value: c.outside_us ? "GB" : "US", link: `https://register.example/${by}` }, size: { value: c.under_20_people ? "1-10" : "51-200", link: `https://register.example/${by}` }, people: null, fits: !c.outside_us && !c.under_20_people, events: [], approved: true });
type Change = (t: Truth, n: number) => Partial<Truth>;
const sheet = (by: string, change: Change = () => ({}), x: Partial<Sheet> = {}): Sheet => ({ filled_in_by: by, finished_on: "2027-01-05", saw_results: false, companies: full.map((c, n) => { const t = known(c, by); return { ...t, ...change(t, n) }; }), ...x });
const NOBODY = { value: "unknown", link: null } as const, US = { country: "US", min: 20, max: 500 };
const checked = (a = sheet("A"), b = sheet("B"), s = sheet("A and B")) => checkTruth(full, a, b, s, US, "2027-01-06"), go = (...x: Parameters<typeof checked>) => checked(...x).problems, says = (ps: string[], what: string) => assert(ps.some((p) => p.includes(what)), `${what}\n${ps.join("\n")}`);

Deno.test("truth: two people, before the test, with links, checked by themselves, and agreeing enough to measure against", () => {
  assertEquals(go(), []);
  says(go(sheet("A"), sheet(" a ")), "one person");
  says(go(sheet("A", undefined, { saw_results: true })), "after seeing results");
  says(go(sheet("A", undefined, { finished_on: "2027-01-07" })), "after the test");
  says(go(sheet("A", undefined, { companies: sheet("A").companies.slice(1) })), "not there once: c01");
  says(go(sheet("A", (_, n) => n ? {} : { website: { value: "https://c0.example", link: "" } })), "first c01: website has no link");
  says(go(sheet("A"), sheet("B", (t) => ({ website: { value: `${t.id}.other.example`, link: "https://x.example/1" } }))), "agree on website for only 0 of 10");
  // Nobody signs for a person, and one sheet handed in twice is not two people.
  says(go(sheet("A", (_, n) => ({ approved: n > 1 }))), "first: not yet checked and approved by that person: 2 of 30 (c01, c02)");
  says(go(sheet("A"), sheet("A", undefined, { filled_in_by: "B" })), "exactly the same answers, links and quotes");
  says(go(sheet("A"), sheet("B"), sheet("S", undefined, { finished_on: "2027-01-04" })), "finished before both people were done");
});

Deno.test("coverage: two people who both know nothing agree on nothing", () => {
  const blank: Change = () => ({ website: NOBODY, country: NOBODY, size: NOBODY, fits: "unknown" }), none = checked(sheet("A", blank), sheet("B", blank), sheet("S", blank));
  assertEquals(none.parts.map((p) => Object.values(p.fields).map((f) => [f.both, f.same, f.neither])), [Array(4).fill([0, 0, 10]), Array(4).fill([0, 0, 30])]);
  says(none.problems, "first ten: both people found evidence for website on only 0 of 10; 8 are needed"); says(none.problems, "all: only 0 companies are shown not to fit");
  assert(!none.problems.some((p) => p.includes("agree on")), "nothing to compare is not a disagreement either"); assert(showParts(none.parts).join("\n").includes("nothing to compare"));
  // Three shared blanks and seven answers with two differences: 80% before, now 5 of 7 is 71%.
  const some: Change = (_, n) => n < 3 ? { website: NOBODY } : {}, two = checked(sheet("A", some), sheet("B", (t, n) => ({ ...some(t, n), ...(n === 3 || n === 4 ? { website: { value: "other.example", link: "https://x.example/1" } } : {}) })), sheet("S", some));
  assertEquals([two.parts[0].fields.website.both, two.parts[0].fields.website.same], [7, 5]); says(two.problems, "agree on website for only 5 of 7"); says(two.problems, "website on only 7 of 10; 8 are needed");
  // One person alone is no independent evidence.
  const one = checked(sheet("A"), sheet("B", (_, n) => n < 3 ? { country: NOBODY, fits: n === 2 ? "unknown" : "unknown" } : {})); assertEquals([one.parts[0].fields.country.both, one.parts[0].fields.country.one], [7, 3]); says(one.problems, "country on only 7 of 10");
  // The first ten can fail although all thirty are fine.
  assertEquals([one.parts[1].fields.country.both, one.problems.some((p) => p.startsWith("all: both people found evidence for country"))], [27, false]);
});

const staff = (count: number, x: Partial<People> = {}): People => ({ count, kind: "company_says", link: "https://www.maker.example/about", quote: `We are a team of ${count} people.`, as_of: "2026-12-20", ...x }), band = (people: People | null, size = "11-50"): Truth => ({ ...known(full[0], "A"), size: { value: size, link: "https://www.linkedin.com/company/x" } as Truth["size"], people });
Deno.test("11-50 people: the band alone never shows 20, only a dated number with its words does", () => {
  const fit = (p: People | null, size?: string) => fitFrom(band(p, size), US);
  assertEquals([fit(null), fit(staff(19)), fit(staff(20)), fit(staff(35)), fit(null, "51-200"), fit(null, "1-10"), fit(null, "501-1000")], ["unknown", false, true, true, true, false, false]);
  // The product itself gives the same answers for every band: the test measures against the product's rule, not a softer one.
  for (const [size, min, max] of [["1-10", 1, 10], ["11-50", 11, 50], ["51-200", 51, 200], ["201-500", 201, 500], ["501-1000", 501, 1000], ["over_1000", 1001, null]] as const) assertEquals(fit(null, size), { pass: true, fail: false, unknown: "unknown" }[bandSatisfies({ min: 20, max: 500 }, { min, max }).verdict], size);
  const bad = (p: People | null, fits: Truth["fits"], size?: string) => answerProblems({ ...band(p, size), fits }, US, "2027-01-05", fitFrom);
  assertEquals([bad(staff(35), true), bad(staff(14), false), bad(null, "unknown")], [[], [], []]);
  says(bad(null, true), "11-50 does not show whether it has 20 people"); says(bad(null, false), "11-50 does not show"); says(bad(staff(14), true), "the fit is no, not yes"); says(bad(staff(35), "unknown"), "the fit is yes, not unknown");
  for (const site of ["www.linkedin.com/company/x", "leadiq.com/c/x", "builtin.com/company/x", "www.builtinchicago.org/company/x", "en.wikipedia.org/wiki/X", "uk.indeed.com/cmp/x"]) says(bad(staff(35, { link: `https://${site}` }), true), "guesses or counts profiles");
  assertEquals(bad(staff(35, { link: "https://notlinkedin.example/team" }), true), []);
  says(bad(staff(35, { quote: "35" }), true), "copy the words"); says(bad(staff(35, { as_of: "2025-06-01" }), true), "last 12 months"); says(bad(staff(35, { as_of: "2027-02-01" }), true), "last 12 months"); says(bad(staff(35, { as_of: "" }), true), "no date"); says(bad(staff(35, { link: "http://x.example/a" }), true), "no link");
  // A team page may leave people out: twenty names show twenty, twelve names show nothing.
  assertEquals([fit(staff(24, { kind: "named_staff" })), fit(staff(12, { kind: "named_staff" }))], [true, "unknown"]); says(bad(staff(12, { kind: "named_staff" }), "unknown"), "cannot show fewer than 20");
  says(bad(staff(64), true), "64 people is not in the size band 11-50"); assertEquals(fitFrom({ ...band(staff(35)), country: { value: "GB", link: "https://x.example/1" } }, US), false);
  const mixed = checked(sheet("A", (t, n) => n ? {} : { size: band(null).size, people: staff(35) }), sheet("B", (t, n) => n ? {} : { size: band(null).size, fits: "unknown" }), sheet("S", (t, n) => n ? {} : { size: band(null).size, people: staff(35) }));
  assertEquals([mixed.problems, mixed.parts[0].on_both_sides, mixed.parts[0].fields.fits.both], [[], { companies: 1, shown: 1 }, 9]);
});

Deno.test("settling: agreed answers stay, new ones need a reason, and the draft approves nothing", () => {
  const gone = sheet("S", (_, n) => n ? {} : { website: { value: "other.example", link: "https://x.example/1" } });
  says(go(undefined, undefined, gone), "settled c01: website: both people agreed on something else"); gone.companies[0].why = "Both had the old address; it moved in December."; assertEquals(go(undefined, undefined, gone), []);
  const open: Change = (_, n) => n ? {} : { website: NOBODY }; says(go(sheet("A", open), sheet("B", open)), "nobody had found this on their own"); says(go(undefined, undefined, sheet("S", open)), "it was dropped");
  // The list must be what it says it is.
  says(go(...["A", "B", "S"].map((by) => sheet(by, (t, n) => n === 4 ? { size: { value: "51-200", link: `https://x.example/${by}` }, fits: true } : {})) as [Sheet, Sheet, Sheet]), "c05: listed as under 20 people, but the evidence says otherwise");
  says(go(...["A", "B", "S"].map((by) => sheet(by, (t, n) => n === 0 ? { country: { value: "DE", link: `https://x.example/${by}` }, fits: false } : {})) as [Sheet, Sheet, Sheet]), "c01: listed as US, but the settled country is DE");
  const a = sheet("A", (t, n) => n === 1 ? { website: { value: "https://a.example", link: "https://x.example/1" } } : n === 2 ? { country: { value: "United Kingdom", link: "https://x.example/1" } } : {}), b = sheet("B", (t, n) => n === 3 ? { size: NOBODY } : {}), d = draftSettled(full, a, b, US);
  assertEquals([d.problems, Object.entries(d.open).map(([id, o]) => [id, o.fields])], [[], [["c02", ["website"]], ["c04", ["size"]]]]);
  assertEquals([d.sheet.filled_in_by, d.sheet.companies.filter((t) => t.approved).length, d.sheet.companies[1].website.value, d.sheet.companies[2].country.value], ["", 0, "unknown", "GB"]);
  // 18 and 35 people are two different answers about the minimum; 30 and 35 are not.
  const count = (by: string, n: number) => sheet(by, (_, i) => i ? {} : { size: band(null).size, people: staff(n), fits: n >= 20 }), sides = (m: number) => { const x = draftSettled(full, count("A", 35), count("B", m), US); return [x.sheet.companies[0].people?.count ?? null, x.sheet.companies[0].fits, x.open.c01?.fields ?? []]; };
  assertEquals([sides(18), sides(30)], [[null, "unknown", ["people"]], [35, true, []]]);
  const early = draftSettled(full, sheet("A", (_, n) => ({ approved: n > 0 })), b, US); says(early.problems, "Neither person may see the other's answers"); assertEquals(early.open, {});
  assertEquals(checkTruth(full, template(full), template(full), template(full), US).problems.length > 0, true, "an empty template is not a truth sheet");
});

Deno.test("before settling: both sheets are measured by counts, and nobody sees the other's answers", () => {
  const b = sheet("B", (_, n) => ({ approved: n < 10 })), ten = checkTwo(full.slice(0, 10), sheet("A"), b, US);
  assertEquals(ten.problems, []); assertEquals(ten.lines.length, 6); assert(ten.lines[2].includes("10 of 10 (100%)"), ten.lines[2]);
  assertEquals(checkTwo(full, sheet("A"), b, US).problems, ["second: not yet checked and approved by that person: 20 of 30"]);
  assert(!/example|settled/.test(ten.lines.join()), ten.lines.join("\n")); says(checkTwo(full, sheet("A"), sheet("B", () => ({ website: NOBODY })), US).problems, "first ten: both people found evidence for website on only 0 of 10");
});

Deno.test("the review page: links for every company, no answers, nothing approved, no way to call out", () => {
  const read = (f: string) => JSON.parse(Deno.readTextFileSync(new URL(`../../../scripts/alexandria-bench/paired/${f}`, import.meta.url))), links = read("evidence.links.json") as Links, rows = rowsFor(full, links);
  assertEquals(rows.length, 30); for (const r of rows) { assert(r.links.length >= 2, r.id); for (const l of r.links) assert(l.url.startsWith("https://"), l.url); }
  assertEquals(proposed.filter((c) => c.name && !links.companies[c.name]).map((c) => c.name), []);
  assert(!/\b\d[\d,.]*\+? (people|employees|staff)/i.test(JSON.stringify(Object.values(links.companies).map((c) => [c.which, c.links.map((l) => l.what)]))), "the links never say what the answer is");
  const html = page(rowsFor([{ ...full[0], name: "</script><script>alert(1)" }, ...full.slice(1)], links), template(full), US, "truth-a.json");
  assertEquals(html.split("</script>").length, 2, "a name cannot end the script"); assert(html.includes("default-src 'none'"));
  assertEquals(template(full).companies.filter((t) => t.approved || t.fits !== "unknown" || t.website.link).length, 0);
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
  // What the truth does not know cannot count against a path, so it is counted apart.
  assertEquals(score(truth.map((t, n) => n < 4 ? { ...t, website: NOBODY, fits: "unknown" as const } : t), results()).b!.not_checkable, { websites: 4, called_a_fit: 2 });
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
