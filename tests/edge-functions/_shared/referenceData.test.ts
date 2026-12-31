// Automated reference data: two passes, checked quotes, rules instead of judgement, and never a word that people reviewed it.
// Every company, page and number here is invented.
import { assert, assertEquals, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Answer, brief, compare, type Evidence, found, LABEL, mayOpen, type Open, type Pass, type People, type Review, type Row, show, sizeVerdict, type Task, verify } from "../../../scripts/reference-data/reference.ts";
import { BENCHMARK, checkAutomated, MODE, taskFor, THRESHOLDS } from "../../../scripts/alexandria-bench/paired/automated.ts";
import type { Company } from "../../../scripts/alexandria-bench/paired/paired.ts";

const DAY = "2027-01-10", US = { country: "US", min: 20, max: 500 };
const task = (n = 5): Task => ({ benchmark: "invented", customer: US, refused_hosts: ["tool.example"], thresholds: { coverage: 0.8, agreement: 0.8, first: 10, not_a_fit: { first: 0, all: 0 } }, entities: Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, name: `Acme${i + 1} Products`, which: "An invented maker." })) });
/** Pages of invented companies. Each is on two sites, so two passes can read different ones. */
const PAGES: Record<string, string> = {};
const page = (host: string, id: number, people: string, place = "Dayton, Ohio") => { PAGES[`https://${host}/${id}`] = `<html><script>var x=1</script><p>Acme${id} Products&nbsp;is at www.acme${id}.example. Our headquarters are in ${place}.</p><p>In 2026 ${people}.</p></html>`; return `https://${host}/${id}`; };
const open: Open = (u) => Promise.resolve(PAGES[u] !== undefined ? { status: 200, text: PAGES[u] } : { status: 404, text: "" });
const e = (url: string, excerpt: string, x: Partial<Evidence> = {}): Evidence => ({ url, excerpt, source: "news", published: "2026-06-30", read_on: DAY, ...x });
const no = <T>(): Answer<T> => ({ value: null, evidence: [], note: "looked at the site and the register" });
function row(id: number, host: string, count: number | null, iso = "US", place = "Dayton, Ohio"): Row {
  const url = page(host, id, count === null ? "we grew" : `we have ${count} employees`, place);
  return { id: `c${id}`, website: { value: `acme${id}.example`, evidence: [e(url, `Products is at www.acme${id}.example`)] }, country: { value: iso, evidence: [e(url, `Our headquarters are in ${place}`)] }, people: count === null ? no() : { value: { at_least: count, at_most: count, about: false }, evidence: [e(url, `we have ${count} employees`)] } };
}
const pass = (n: 1 | 2 | 3, answers: Row[]): Pass => ({ kind: "automated_research_pass", pass: n, benchmark: "invented", finished_on: DAY, answers });
const run = async (t: Task, ps: Pass[], decisions: Review[] = []) => compare(t, await Promise.all(ps.map((p) => verify(t, p, open))), DAY, decisions);
const rows = (host: string, counts: (number | null)[]) => counts.map((c, i) => row(i + 1, host, c));

Deno.test("a quote counts only when a script finds it, in one piece, on an allowed page, and it says the thing itself", async () => {
  const t = task(1), url = page("news.example", 1, "we have 1,250 employees in all offices, and 40 machines"), only = async (kind: "website" | "country" | "people", value: unknown, ev: Evidence) => { const r = { id: "c1", website: no(), country: no(), people: no(), [kind]: { value, evidence: [ev] } } as Row, p = await verify(t, pass(1, [r]), open); return p.answers[0][kind].evidence[0].check!; };
  const n = (a: number | null, b: number | null = a) => ({ at_least: a, at_most: b, about: false });
  assertEquals((await only("people", n(1250), e(url, "we have 1,250 employees"))).result, "confirmed");
  assertEquals((await only("people", n(1250), e(url, "WE HAVE 1250 employees in all offices"))).result, "confirmed", "spelling of the number and capitals do not matter");
  assertEquals((await only("people", n(1300), e(url, "we have 1300 employees"))).result, "not_on_page");
  for (const [kind, value, ev, why] of [
    ["people", n(1300), e(url, "we have 1,250 employees"), "the number is not in the quote"], ["people", n(40), e(url, "all offices, and 40 machines"), "does not say that the number is people"], ["people", n(9, 5), e(url, "we have 1,250 employees"), "not a number of people"],
    ["people", n(1250), e(url, "we have ... employees"), "one unbroken piece"], ["people", n(1250), e(url, "we have 1,250 employees", { published: "2019-05-01" }), "the year of that date"], ["people", n(1250), e(url, "we have 1,250 employees", { published: "2027-05-01" }), "dates cannot be right"], ["people", n(1250), e(url, "we have 1,250 employees", { source: "blog" as never }), "kind of source"],
    ["country", "GB", e(url, "Our headquarters are in Dayton, Ohio"), "does not name the country"], ["country", "US", e(url, "Products is at www.acme1.example"), "does not name the country"], ["website", "other.example", e(url, "Products is at www.acme1.example"), "does not give the address"],
    ["people", n(1250), e("https://www.linkedin.com/company/acme1", "we have 1,250 employees"), "a directory, or a tool under test"], ["people", n(1250), e("https://api.tool.example/1", "we have 1,250 employees"), "a directory, or a tool under test"], ["people", n(1250), e("http://news.example/1", "we have 1,250 employees"), "public https"],
  ] as const) { const c = await only(kind, value, ev); assertEquals(c.result, "refused", why); assert(c.why.includes(why), `${c.why} / ${why}`); }
  PAGES["https://news.example/other"] = "<p>Another firm in 2026: we have 1,250 employees</p>"; assert((await only("people", n(1250), e("https://news.example/other", "we have 1,250 employees"))).why.includes("does not name the company"));
  assertEquals((await only("people", n(1250), e("https://news.example/gone", "we have 1,250 employees"))).result, "unreadable");
  for (const u of ["https://127.0.0.1/x", "https://169.254.169.254/x", "https://10.0.0.1/", "https://localhost/x", "https://8.8.8.8/", "file:///etc/passwd"]) assert(!mayOpen(u, t), u);
});

Deno.test("a country needs its headquarters: a US state with an address, a British postcode or the name; an office is not enough", async () => {
  const t = task(1), check = async (iso: string, text: string, source: Evidence["source"] = "news") => { PAGES["https://news.example/p"] = `<p>Acme1 Products 2026. ${text}</p>`; const p = await verify(t, pass(1, [{ id: "c1", website: no(), people: no(), country: { value: iso, evidence: [e("https://news.example/p", text, { source })] } }]), open); return p.answers[0].country.evidence[0].check!.result; };
  for (const [iso, text] of [["US", "Its corporate office is at 12 Main Street, Dayton, OH 45402"], ["US", "The firm is based in Madison, Wisconsin"], ["GB", "Registered office: 4 Mill Lane, London, SW1A 1AA"], ["DE", "The company is headquartered in Essen, Germany"], ["FR", "Siège social : 12 rue X, 92300 Levallois-Perret, France"]]) assertEquals(await check(iso, text), "confirmed", text);
  for (const [iso, text] of [["US", "It opened a sales office in Madison, Wisconsin"], ["US", "The company is headquartered in Essen, Germany"], ["DE", "The firm is based in Madison, Wisconsin"]]) assertEquals(await check(iso, text), "refused", text);
  assertEquals(await check("US", "Business address: 12 Main Street, Dayton, OH 45402", "filing"), "confirmed", "an address in an official record is the headquarters on record");
  assertEquals(await check("FR", "Correspondence address 4 Quai X, Levallois-Perret, France, 92300", "government"), "refused", "a director's address is not the company's");
});

Deno.test("size by the product's rule: 11-50 settles nothing, and an old, undated or vague number needs room to spare", () => {
  const v = (at_least: number | null, at_most: number | null, published: string | null = "2026-06-30", about = false) => sizeVerdict({ at_least, at_most, about }, e("https://x.example", "", { published }), US, DAY);
  assertEquals([v(11, 50), v(35, 35), v(14, 14), v(20, 20), v(500, 500), v(501, 501), v(750, null), v(null, 15), v(200, null), v(null, 400)], ["unknown", "pass", "fail", "pass", "pass", "fail", "fail", "fail", "unknown", "unknown"]);
  assertEquals([v(21, 21, "2026-06-30", true), v(100, 100, "2026-06-30", true), v(480, 480, "2026-06-30", true)], ["unknown", "pass", "unknown"]);
  assertEquals([v(100, 100, "2025-02-01"), v(300, 300, "2025-02-01"), v(5000, 5000, "2025-02-01"), v(300, 300, null), v(5000, 5000, "2021-01-01"), v(100, 100, "2027-02-01")], ["pass", "unknown", "fail", "unknown", "unknown", "unknown"]);
});

Deno.test("two passes that agree make the answer; both unknown stays unknown and is never agreement", async () => {
  const { reference: r, review } = await run(task(), [pass(1, rows("news.example", [100, 5, 5000, 300, null])), pass(2, rows("press.example", [120, 5, 5200, 300, null]))]);
  assertEquals(review, []); assertEquals(r.items.map((i) => i.fits), [true, false, false, true, "unknown"]); assertEquals(r.items.map((i) => i.size.status), ["agreed", "agreed", "agreed", "agreed", "unknown"]);
  assertEquals([r.parts[0].questions.size.both, r.parts[0].questions.size.neither, r.parts[0].questions.size.same], [4, 1, 4]); assertEquals([r.problems, r.ready], [[], true]);
  assert(!("filled_in_by" in r) && !JSON.stringify(r).includes("approved")); assertEquals([r.label, r.human_reviewed, show(r)[0]], [LABEL, false, LABEL]);
  const thin = await run(task(), [pass(1, rows("news.example", [100, 5, null, null, null])), pass(2, rows("press.example", [100, 5, null, null, null]))]);
  assert(!thin.reference.ready); assert(thin.reference.problems.some((p) => p.includes("two passes found evidence for size on only 2 of 5; 4 are needed")), thin.reference.problems.join());
});

Deno.test("a quote that is not on its page counts as no answer at all", async () => {
  const lie = rows("press.example", [100, 5, 5000, 300, 40]); lie[4].people.evidence[0].excerpt = "we have a team of 40 people here"; const r = (await run(task(), [pass(1, rows("news.example", [100, 5, 5000, 300, 40])), pass(2, lie)])).reference;
  assertEquals([r.items[4].size.status, r.items[4].size.value, r.items[4].fits, r.passes[1].quotes.not_on_page], ["one_only", "unknown", "unknown", 1]);
});

Deno.test("a disagreement goes to a third pass with another page, and only what stays open goes to a person", async () => {
  const one = pass(1, rows("news.example", [100, 5, 5000, 300, 100])), two = pass(2, rows("press.example", [100, 5, 5000, 300, 900]));
  const a = await run(task(), [one, two]); assertEquals(a.review.map((v) => [v.id, v.question, v.decision, v.found.length]), [["c5", "size", null, 2]]); assert(!a.reference.ready); assertEquals(a.reference.items[4].fits, "unknown");
  const same = await run(task(), [one, two, pass(3, [row(5, "news.example", 100)])]); assertEquals(same.reference.items[4].size.status, "open", "the same page read again proves nothing new");
  const c = await run(task(), [one, two, pass(3, [row(5, "third.example", 100)])]); assertEquals([c.review.length, c.reference.items[4].size.status, c.reference.items[4].fits, c.reference.ready], [0, "two_of_three", true, true]);
  assertEquals(c.reference.parts[0].questions.size.same, 4, "a third pass never improves how well the first two agree");
  const three = await run(task(), [one, two, pass(3, [row(5, "third.example", 10)])]); assertEquals(three.reference.items[4].size.status, "open");
});

Deno.test("a third pass that only repeats the single source is neither proof nor a question for a person", async () => {
  const one = pass(1, rows("news.example", [100, 5, 5000, 300, 8])), two = pass(2, rows("press.example", [100, 5, 5000, 300, null])), third = (host: string, n: number, change: Partial<People> = {}) => { const r = row(5, host, n); r.people.value = { ...r.people.value!, ...change }; return run(task(), [one, two, pass(3, [r])]); };
  for (const change of [{}, { at_most: null }]) { const r = await third("news.example", 8, change); assertEquals([r.review.length, r.reference.items[4].size.status, r.reference.items[4].size.value, r.reference.items[4].fits], [0, "one_only", "unknown", "unknown"]); assertEquals(r.reference.parts[0].questions.size.covered, 4, "no coverage from it"); }
  assertEquals((await third("third.example", 8)).reference.items[4].size.status, "two_of_three", "another page is proof");
  assertEquals((await third("third.example", 8, { at_most: null })).reference.items[4].size.status, "open", "a second source that says something else is not waved through");
  assertEquals((await third("third.example", 300)).reference.items[4].size.status, "open", "another page that contradicts is a conflict");
  const at = pass(3, [row(5, "news.example", 300)]); PAGES[at.answers[0].people.evidence[0].url] += "<p>Acme5 Products, 2026-06-30: we have 8 employees</p>"; assertEquals((await run(task(), [one, two, at])).reference.items[4].size.status, "open", "two readings of one page that cannot both be true are a conflict");
});

Deno.test("a fit pieced together from different passes is scored, does not add coverage, and is named", async () => {
  const one = pass(1, rows("news.example", [100, 5, 5000, 300, 60])), two = pass(2, rows("press.example", [100, 5, 5000, 300, 60])); two.answers[4].country = no();
  const { reference: r } = await run(task(), [one, two, pass(3, [{ ...row(5, "third.example", null), website: no() }])]), i = r.items[4];
  assertEquals([i.country.status, i.size.status, i.fits, i.two_or_more.fits], ["two_of_three", "agreed", true, false]); assertEquals([r.parts[0].questions.fits.covered, r.parts[0].fit.yes + r.parts[0].fit.no], [4, 5]);
  assert(show(r).some((l) => l.includes("0 unknown. c5: every part from two passes")), show(r).join("\n")); assert(!show((await run(task(), [one, pass(2, rows("press.example", [100, 5, 5000, 300, 60]))])).reference).join().includes("every part"));
});

Deno.test("a difference that changes nothing is not a question for a person", async () => {
  const r = await run(task(3), [pass(1, rows("news.example", [60, 600, 100])), pass(2, rows("press.example", [400, 9000, 100]))]);
  assertEquals([r.review.length, r.reference.items[0].size.status, r.reference.items[0].fits, r.reference.items[1].fits], [0, "not_material", true, false]);
  assert(r.reference.problems.some((p) => p.includes("agree on size for only 1 of 3")), "but it still counts against how reliable the research is");
  const abroad = rows("news.example", [1, 5, 100]), other = rows("press.example", [1, 5, 100]); abroad[0] = row(1, "news.example", 100, "DE", "Essen, Germany"); other[0] = row(1, "press.example", 900, "DE", "Essen, Germany");
  const x = await run(task(3), [pass(1, abroad), pass(2, other)]); assertEquals([x.review.length, x.reference.items[0].fits, x.reference.items[0].size.value], [0, false, "unknown"]);
});

Deno.test("only a real person's dated choice among the answers found settles the rest; an AI name does not", async () => {
  const ps = [pass(1, rows("news.example", [100, 5, 5000, 300, 100])), pass(2, rows("press.example", [100, 5, 5000, 300, 900]))], [open5] = (await run(task(), ps)).review;
  const d = (x: Partial<NonNullable<Review["decision"]>>) => [{ ...open5, decision: { value: open5.found[0].value, reason: "the other number is from the parent firm", decided_by: "Pat Doe", decided_on: DAY, ...x } }];
  const ok = (await run(task(), ps, d({}))).reference; assertEquals([ok.items[4].size.status, ok.items[4].fits, ok.decided_by_people, ok.human_reviewed], ["person", true, 1, false]);
  for (const x of [{ decided_by: "" }, { decided_by: "Research AI" }, { reason: "ok" }, { decided_on: "2027-02-01" }, { value: null }, { value: { at_least: 77, at_most: 77, about: false } as People }]) assertEquals((await run(task(), ps, d(x))).reference.items[4].size.status, "open", JSON.stringify(x));
});

Deno.test("an old and a new address of one company are no conflict when one leads to the other; two different sites are", async () => {
  const one = pass(1, rows("news.example", [100, 5, 5000, 300, 40])), two = pass(2, rows("press.example", [100, 5, 5000, 300, 40])), t = task(); two.answers[0].website = { value: "old-acme1.example", evidence: [e("https://press.example/old", "Acme1 Products was at old-acme1.example")] }; PAGES["https://press.example/old"] = "<p>In 2026 Acme1 Products was at old-acme1.example</p>";
  const ends = (to: Record<string, string>) => (u: string) => { const h = new URL(u).hostname; return Promise.resolve({ status: 200, hosts: to[h] ? [h, to[h]] : [h], text: "" }); }, go = async (to: Record<string, string>) => (await compare(t, await Promise.all([one, two].map((p) => verify(t, p, open, ends(to)))), DAY)).reference.items[0].website;
  assertEquals(await go({ "old-acme1.example": "acme1.example" }), { value: "acme1.example", status: "agreed" }); assertEquals((await go({})).status, "open"); assertEquals((await go({ "old-acme1.example": "elsewhere.example" })).status, "open"); assertEquals((await go({ "old-acme1.example": "linkedin.com" })).status, "open");
  assertEquals((await verify(t, two, open, ends({ "old-acme1.example": "linkedin.com" }))).answers[0].website.lands_on, null, "a refused host is never written down as the website"); assertEquals((await verify(t, two, open, ends({ "old-acme1.example": "acme1.example" }))).answers[0].website.lands_on, "acme1.example");
});

Deno.test("one pass handed in twice, unchecked quotes, another benchmark or a missing name are refused", async () => {
  const one = pass(1, rows("news.example", [100, 5, 5000, 300, 40])), has = (r: { problems: string[] }, s: string) => assert(r.problems.some((p) => p.includes(s)), `${s}: ${r.problems.join()}`);
  has((await run(task(), [one, { ...one, pass: 2 }])).reference, "that is one pass");
  has((await compare(task(), [one, pass(2, rows("press.example", [100, 5, 5000, 300, 40]))], DAY)).reference, "quotes not checked yet");
  has((await run(task(), [one, { ...pass(2, rows("press.example", [100, 5, 5000, 300, 40])), benchmark: "x" }])).reference, "made for something else");
  has((await run(task(), [one, { ...pass(2, rows("press.example", [100, 5, 5000, 300, 40])), finished_on: "2027-03-01" }])).reference, "no usable date");
  await assertRejects(() => run(task(), [one])); const t = task(); t.entities[4].name = ""; has((await run(t, [one, pass(2, rows("press.example", [100, 5, 5000, 300, 40]))])).reference, "no name given");
  const same = (await run(task(), [one, { ...pass(2, rows("news.example", [100, 5, 5000, 300, 40]).reverse()) }])).reference; assert(same.notes[0].includes("weaker than two sources"));
});

Deno.test("the instructions tell a pass nothing about the other one, any answer or the test", () => {
  const t = task(2), a = brief(t, 1, DAY), b = brief(t, 2, DAY); assert(a !== b); assert(a.includes("Never guess") && a.includes("tool.example") && a.includes("Never use: tool.example, LinkedIn"));
  for (const x of [a, b]) assert(!/alexandria|firecrawl|apify|expected|disagree/i.test(x)); const third = brief(t, 3, DAY, [{ id: "c2", question: "size" }]); assert(!third.includes("Acme1") && third.includes("QUESTIONS: people") && !/100|900/.test(third));
});

const list: Company[] = Array.from({ length: 10 }, (_, n) => ({ id: `c${n + 1}`, name: `Acme${n + 1} Products`, industry: "software", outside_us: n >= 7, under_20_people: n === 6, shares_its_name: false, board: null, check_filings: false }));
const ten = (host: string) => list.map((c, n) => c.outside_us ? row(n + 1, host, 100, "DE", "Essen, Germany") : row(n + 1, host, c.under_20_people ? 6 : 100));
Deno.test("the paired test takes it only with its label, the approved limits and customer, and this list; it makes no truth sheet", async () => {
  const t = taskFor(list, US, {}), ps = [1, 2].map((n) => ({ ...pass(n as 1, ten(n === 1 ? "news.example" : "press.example")), benchmark: BENCHMARK })), ref = (await run(t, ps)).reference;
  assertEquals(ref.problems, []); const ok = checkAutomated(list, ref, US, "2027-01-11"); assertEquals(ok.problems, []); assertEquals(ok.truth.map((x) => x.fits), [true, true, true, true, true, true, false, false, false, false]); assert(ok.truth.every((x) => !("approved" in x)));
  const says = (r: typeof ref, s: string, cs = list, c = US) => { const p = checkAutomated(cs, r, c, "2027-01-11").problems; assert(p.some((x) => x.includes(s)), `${s}: ${p.join()}`); };
  says({ ...ref, human_reviewed: true as never }, "not an automated reference"); says({ ...ref, label: "Reviewed" }, "not an automated reference"); says({ ...ref, made_on: "2027-01-12" }, "after the test"); says({ ...ref, thresholds: { ...THRESHOLDS, coverage: 0.5 } }, "other limits"); says(ref, "another customer", list, { ...US, max: 900 });
  says(ref, "under another name: c1", list.map((c, n) => n ? c : { ...c, name: "Else" })); says(ref, "listed as US, but the evidence says DE", list.map((c, n) => n === 8 ? { ...c, outside_us: false } : c)); says(ref, "listed as under 20 people", list.map((c, n) => n === 0 ? { ...c, under_20_people: true } : c)); says(ref, "does not cover", [...list, { ...list[0], id: "c11" }]);
  const cut = structuredClone(ref); cut.parts[0].questions.website.covered = 3; cut.ready = true; says(cut, "website on only 3 of 10"); const soft = structuredClone(ref); soft.parts[0].fit.no = 2; says(soft, "3 are needed"); assert(/not against human-reviewed/.test(MODE));
  assertEquals(found(undefined, t, DAY).fits, null);
});
