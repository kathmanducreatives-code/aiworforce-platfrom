// The runner for the fresh check: nothing leaves without the seal, the terms and a typed amount; nothing is bought twice;
// a wrong answer or an unclear charge ends it. Every company and answer is invented.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { ACCEPT, type Io, judged, type Kept, LIMIT, type LiveSet, type LiveSheet, main, measures, score, sheetOf, show, spentUsd, STOP_LIMITS } from "../../../../scripts/research-replay/live.ts";
import { fingerprint, frozenRules } from "../../../../scripts/research-replay/frozen.ts";
import { sealOf } from "../../../../scripts/research-replay/seal.ts";
import { setup, type World } from "./world.ts";

const WORDS = ["Amber", "Birch", "Cobalt", "Dune", "Ember", "Fjord", "Granite", "Harbor", "Indigo", "Juniper", "Kestrel", "Lumen", "Maple", "Nickel", "Onyx", "Pebble", "Quartz", "Raven", "Sable", "Timber"], host = (w: string) => `${w.toLowerCase()}works.example`;
const SET: LiveSet = { reference: "automated", category: "expansion", customer: { country: "United States", min: 20, max: 500 }, companies: WORDS.map((w, n) => ({ id: `s${String(n + 1).padStart(2, "0")}`, name: `${w} Works`, truth: { website: host(w), fits: n !== 1, development: null } })) };
const good: World = {
  records: WORDS.map((w, n) => ({ name: `${w} Works`, slug: `${w.toLowerCase()}-works`, site: host(w), hq: ["Dayton", "United States"], people: n === 1 ? [2, 10] : [51, 200], industry: "Machinery" })),
  pages: Object.fromEntries(WORDS.map((w) => [host(w), { title: `${w} Works`, site: `${w} Works`, text: `© 2027 ${w} Works. 1 Main Street, Dayton, OH 45402`, links: [`https://www.linkedin.com/company/${w.toLowerCase()}-works`] }])),
};
async function desk(w: World = good, set = SET) {
  const t = setup(w), files: Record<string, unknown> = {}, out: string[] = [], asked: string[] = [], keys: string[] = []; let kept: string | null = null, clock = 0; const seal = await sealOf(SET, ["Somebody Else"], "2027-01-01");
  const io: Io = { read: (f) => files[f], write: (n, v) => { files[n] = structuredClone(v); }, fetch: t.fetch as unknown as Io["fetch"], say: (s) => out.push(s), key: (k) => { keys.push(k); return "test"; }, confirm: (_, a) => { asked.push(a); return true; }, load: () => kept ? JSON.parse(kept) : null, save: (k) => { kept = JSON.stringify(k); }, now: () => new Date("2027-01-10T12:00:00Z"), clock: () => clock += 10, rules: RULES, follow: (u) => Promise.resolve({ status: 404, hosts: [new URL(u).hostname], text: "" }) };
  return { t, files, out, asked, keys, io, kept: () => JSON.parse(kept!) as Kept, last: () => out.join("\n"), go: (...a: string[]) => main(a.some((x) => x.startsWith("--live=")) && !a.some((x) => x.startsWith("--frozen=")) ? [...a, `--frozen=${RULES}`] : a, set, ["Somebody Else"], seal, io) };
}
const RULES = "0123456789ab", TERMS = "--terms-accepted=companyenrich,predictleads";

Deno.test("a dry run, a broken seal, missing terms or a no: nothing is sent and no key is asked for", async () => {
  const d = await desk(); same(await d.go(), 0); assert(d.last().includes("at most $1.00") && d.last().includes("Dry run") && d.last().includes("needed: at least 90%"), "what has to be reached is shown before anything is bought"); same(await d.go("--live=first"), 1); assert(d.last().includes("Terms not marked")); same(await d.go("--live=rest", TERMS), 1); assert(d.last().includes("first five are not finished"));
  d.io.confirm = () => false; same(await d.go("--live=first", TERMS), 1);
  const changed = await desk(good, { ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, fits: false } }) }); same(await changed.go("--live=first", TERMS), 1); assert(changed.last().includes("not the set that was sealed"));
  for (const x of [d, changed]) same([x.t.sent.length, x.keys.length], [0, 0]);
});
Deno.test("the first five, then the rest: paid once, inside the limits, and the second pass only adds", async () => {
  const d = await desk(); same(await d.go("--live=first", TERMS), 0, d.last()); same(d.asked, ["SPEND UP TO $0.25"]); const k = d.kept(); same(Object.keys(k.done).length, 5); assert(spentUsd(k) <= 5 * LIMIT.company_usd);
  // s02 is known not to fit: one cheap look at the public news, and never the dear source.
  same([...k.done.s02.without.used, ...k.done.s02.with.used].map((u) => u.source).filter((s) => s.includes("news")), ["firecrawl/company_news"]); same(k.done.s01.with.used.every((u) => u.source.startsWith("alexandria/")), true, JSON.stringify(k.done.s01.with.used));
  assert(d.last().includes("AUTOMATED") && d.last().includes("No stop limit is broken") && d.last().includes("judged by two people")); for (const w of WORDS) assert(!d.last().includes(w) && !d.last().includes(host(w)));
  const n = d.t.sent.length; same(await d.go("--live=first", TERMS), 0); same(d.t.sent.length, n, "nothing twice"); same(await d.go("--live=rest", TERMS), 0, d.last()); same(Object.keys(d.kept().done).length, 20); assert(spentUsd(d.kept()) <= LIMIT.total_usd);
  const m = d.t.sent.length; same(await d.go("--score"), 0); same(d.t.sent.length, m);
});
Deno.test("a stop limit broken by the first five ends the check", async () => {
  const wrong = { ...good, records: good.records!.map((r, n) => n < 2 ? { ...r, site: "namesake.example", people: [51, 200] as [number, number] } : r), pages: { ...good.pages, "namesake.example": { title: "Another", text: "Somebody else entirely" } } }, d = await desk(wrong);
  await d.go("--live=first", TERMS); assert(d.last().includes("STOP: a limit"), d.last()); const n = d.t.sent.length; same(await d.go("--live=rest", TERMS), 1); same(d.t.sent.length, n); assert(d.last().includes("The check ends here"));
});
Deno.test("one unclear charge ends it, is held at its highest price, and is never sent again", async () => {
  const d = await desk({ ...good, instead: (what) => { if (what === "apify/company_record") throw new Error("lost"); return null; } }); same(await d.go("--live=first", TERMS), 1); assert(d.last().includes("STOPPED: charge_unclear"), d.last());
  const k = d.kept(); same([d.t.sent.length, k.spend.length, k.spend[0].held > 0.02, Object.keys(k.done).length], [1, 1, true, 0]); k.spend[0].state = "sent"; d.io.save(k); same(await d.go("--live=first", TERMS), 1); assert(d.last().includes("A charge is unclear")); same(d.t.sent.length, 1);
});

const event = (w: string, date = "2026-12-20") => ({ url: `https://dayton-news.example/${w.toLowerCase()}`, title: `${w} Works opens new manufacturing plant in Dayton, Ohio`, text: `${w} Works opened a new manufacturing plant in Dayton, Ohio.`, date });
const withNews = (words: string[]): World => ({ ...good, news: (q) => { const w = words.find((x) => q.includes(`${x} Works`)); return w ? [event(w)] : []; } });
Deno.test("five questions, answered one by one: a good answer to one never hides a bad answer to another", async () => {
  const dev = (n: number, d: LiveSet["companies"][number]["truth"]["development"], o = {}) => ({ n, d, o }), marks = [dev(0, { date: "2026-12-18", link: "https://else.example/a" }), dev(1, { date: "2026-12-20", link: "https://else.example/b" }), dev(2, { date: "2026-12-20", link: "https://else.example/c" }), dev(3, "none_found", { shared_name: true })];
  const set: LiveSet = { ...SET, companies: SET.companies.map((c, n) => { const m = marks.find((x) => x.n === n); return m ? { ...c, truth: { ...c.truth, development: m.d, ...m.o } } : c; }) }, d = await desk(withNews(["Amber", "Birch"]), set); const seal = await sealOf(set, ["Somebody Else"], "2027-01-01"), go = (...a: string[]) => main([...a, `--frozen=${RULES}`], set, ["Somebody Else"], seal, d.io);
  same(await go("--live=first", TERMS), 0, d.last()); const k = d.kept(), x = await score(k, set, d.io), at = (j: Parameters<typeof measures>[1], what: string) => measures(x, j).find((m) => m.what.startsWith(what))!;
  // Found at the customer and at the company that is none. Not found at the third, and the run says it did look.
  same(x.rows.slice(0, 4).map((r) => r.without.found_known), [true, true, false, null]); same([at(null, "known developments").without, at(null, "known developments").ok, at(null, "companies where the news").ok], ["67%", true, true]);
  same([x.rows[1].with.fit, x.rows[1].with.shown.map((y) => y.step)], ["right", ["relevant_development"]]); same(x.broken, []); const avg = x.rows.reduce((n, r) => n + r.without.usd, 0) / x.rows.length; same([at(null, "dollars for each company").ok, avg <= ACCEPT.usd_without], [true, true], `${avg}`);
  // Nobody judged yet: then it is not decided, and not "reached".
  same([at(null, "findings their link").ok, at(null, "worth knowing").ok, at(null, "would contact").ok], [null, null, null]); assert(d.last().includes("4 IS IT USEFUL: NOT DECIDED YET") && d.last().includes("3 IS IT A CUSTOMER: REACHED"), d.last());
  same(await go("--judge"), 0); const sheet = d.files["live-judge.json"] as LiveSheet; same([sheet.claims.length, sheet.judged_by, sheet.claims.every((c) => c.supported === null && c.would_act === null && c.worth_knowing === null)], [2, "", true]); assert(!/alexandria|predictleads|firecrawl|apify|without/i.test(JSON.stringify(sheet)));
  const say = (by: string, o: object = {}): LiveSheet => ({ ...structuredClone(sheet), judged_by: by, claims: sheet.claims.map((c) => ({ ...c, supported: true, would_act: false, worth_knowing: true, ...o })) }), two = judged(k, set, [say("Pat"), say("Sam")]); same([two.problems, at(two, "findings their link").with, at(two, "worth knowing").ok, at(two, "would contact").ok], [[], "100%", true, false]);
  same(at(judged(k, set, [say("Pat"), say("Sam", { supported: false })]), "findings their link").ok, false, "both have to say yes"); for (const bad of [[say("Pat")], [say("Pat"), say("Pat")], [say("Pat"), say("Claude")], [say("Pat"), say("Sam", { worth_knowing: null })]]) { const j = judged(k, set, bad); assert(j.problems.length); same(at(j, "findings their link").ok, null); }
  d.files["a.json"] = say("Pat"); d.files["b.json"] = say("Sam"); same(await go("--score", "--judged=a.json,b.json"), 0); assert(d.last().includes("2 IS IT TRUE: REACHED"), d.last()); same(d.t.sent.length, new Set(d.t.sent.map((y) => JSON.stringify(y))).size);
});
Deno.test("a shared name called verified and a lead at a company that is no customer end the check", async () => {
  const d = await desk(withNews(["Amber"])); await d.go("--live=first", TERMS); const k = d.kept(), base = await score(k, SET, d.io); same([base.broken, Object.values(STOP_LIMITS).reduce<number>((a, b) => a + b, 0)], [[], 1]);
  const named = structuredClone(k); named.done.s01.with.identity!.site.status = "verified"; const shared = { ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, shared_name: true } }) }; same((await score(named, shared, d.io)).broken, ["verified_by_a_shared_name_alone"]);
  const none = { ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, fits: false } }) }; same((await score(k, none, d.io)).broken, ["wrongly_a_fit"], "no lead while it is not proven which company it is"); const lead = structuredClone(k); for (const a of ["without", "with"] as const) { lead.done.s01[a].identity!.site.status = "verified"; for (const e of lead.done.s01[a].events) e.support = "corroborated"; } same((await score(lead, none, d.io)).broken, ["wrongly_a_fit", "a_lead_at_a_company_that_is_no_customer"]); same(sheetOf(k, SET).claims.length, 1);
});
Deno.test("the answers must be complete, also about developments", async () => {
  for (const development of [undefined, "maybe", { date: "soon", link: "https://x.example" }, { date: "2026-12-01", link: "x" }]) { const set = { ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, development } }) } as unknown as LiveSet, d = await desk(good, set), seal = await sealOf(set, ["Somebody Else"], "2027-01-01"); same(await main([], set, ["Somebody Else"], seal, d.io), 1, JSON.stringify(development)); assert(d.last().includes("not complete")); }
});
Deno.test("a known development that is too old on the day of the test does not count as missed", async () => {
  const of = (date: string): LiveSet => ({ ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, development: { date, link: "https://else.example/a" } } }) });
  const d = await desk(withNews([])); await d.go("--live=first", TERMS); const k = d.kept(), found = async (date: string) => (await score(k, of(date), d.io)).rows[0].with.found_known;
  same([await found("2026-12-20"), await found("2026-07-20"), await found("2026-06-01")], [false, false, null]);
  const old = of("2026-06-01"), e = await desk(good, old); same(await main([], old, ["Somebody Else"], await sealOf(old, ["Somebody Else"], "2027-01-01"), e.io), 0); assert(e.last().includes("0 of 1 known developments") && e.last().includes("find newer ones"), e.last()); same(e.t.sent.length, 0);
});

Deno.test("the rules are frozen: nothing is bought with others, nor the second part, and a changed rule is told with the score", async () => {
  const d = await desk(); await d.go(); assert(d.last().includes(`Fingerprint of the rules: ${RULES}`));
  for (const bad of ["--frozen=", "--frozen=ffffffffffff"]) { same(await d.go("--live=first", TERMS, bad), 1); assert(d.last().includes("Nothing was sent")); } same([d.t.sent.length, d.keys.length, d.asked.length], [0, 0, 0]);
  same(await d.go("--live=first", TERMS), 0); same(d.kept().rules, RULES); const n = d.t.sent.length; await d.go("--score"); assert(d.last().includes("the same as when the answers were bought"));
  // Somebody edits a rule after the first five. Approving the new fingerprint does not help: it would be another check.
  d.io.rules = "ba9876543210"; for (const f of [RULES, "ba9876543210"]) same(await d.go("--live=rest", TERMS, `--frozen=${f}`), 1); assert(d.last().includes("bought with other rules")); same(d.t.sent.length, n); await d.go("--score"); assert(d.last().includes("THE RULES CHANGED") && d.last().includes("no independent check any more"));
});
Deno.test("the fingerprint covers every file that runs, wherever the folder is, and changes with one letter", async () => {
  const files: Record<string, string> = { "a/live.ts": 'import { x } from "./b.ts";\nimport type { T } from "../lib/c.ts";\nexport const LIMIT = 1;', "a/b.ts": "export { y } from '../lib/d.ts'; import \"https://else.example/x.ts\";", "lib/c.ts": "export type T = 1;", "lib/d.ts": 'export const y = () => import("./e.ts");', "lib/e.ts": "", "lib/unused.ts": "1" };
  const at = (root: string, f = files) => fingerprint(new URL("a/live.ts", root), new URL(root), (u) => { const v = f[u.href.slice(root.length)]; if (v === undefined) throw new Error(u.href); return v; });
  const one = await at("file:///one/"); same(one.files, ["a/b.ts", "a/live.ts", "lib/c.ts", "lib/d.ts", "lib/e.ts"]); same((await at("file:///else/where/")).print, one.print);
  for (const f of one.files) assert((await at("file:///one/", { ...files, [f]: `${files[f]} ` })).print !== one.print, f); same((await at("file:///one/", { ...files, "lib/unused.ts": "2" })).print, one.print);
  // The real one: criteria, limits, the steps, what makes a company proven, and what ORION's judge of a customer is built on.
  const real = await frozenRules(); for (const f of ["scripts/research-replay/live.ts", "scripts/research-replay/seal.ts", ...["standing", "identity", "run", "sources", "events", "brain", "gateway"].map((x) => `supabase/functions/_shared/research/${x}.ts`), "supabase/functions/_shared/lisa/extract.ts"]) assert(real.files.includes(f), f); assert(/^[0-9a-f]{12}$/.test(real.print));
});
Deno.test("the criteria and limits of the fresh check are the ones that were fixed with its list", () => {
  same([LIMIT, STOP_LIMITS, ACCEPT], [{ company_usd: 0.05, total_usd: 1, first: 5 }, { wrong_websites: 1, wrong_but_verified: 0, wrongly_a_fit: 0, verified_by_a_shared_name_alone: 0, a_lead_at_a_company_that_is_no_customer: 0 },
    { found_of_known: 0.5, really_looked: 0.9, supported: 0.9, fit_right: 0.7, wrongly_refused: 1, exact_day: 0.5, told_twice: 0, worth_knowing: 0.5, more_would_act: 0.1, better: 6, worse: 0, usd_without: 0.02, usd_per_useful: 2, seconds: 60 }]);
});
Deno.test("a limit that could not be broken is not sold as a success: without any lead the report says it was not tested", async () => {
  const d = await desk(withNews(["Amber"])); await d.go("--live=first", TERMS); assert(/companies proven to be the one meant \d \/ \d of 5, leads shown 0 \/ 0/.test(d.last()), d.last()); assert(d.last().includes("it was not put to the test"));
  const k = d.kept(); for (const a of ["without", "with"] as const) { k.done.s01[a].identity!.site.status = "verified"; for (const e of k.done.s01[a].events) e.support = "corroborated"; } const text = show(await score(k, SET, d.io), SET).join("\n"); assert(/leads shown 1 \/ 1/.test(text), text); assert(!text.includes("not put to the test"));
});
