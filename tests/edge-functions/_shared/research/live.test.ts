// The runner for the fresh check: nothing leaves without the seal, the terms and a typed amount; nothing is bought twice;
// a wrong answer or an unclear charge ends it. Every company and answer is invented.
import { assert, assertEquals as same } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { type Io, type Kept, LIMIT, type LiveSet, main, spentUsd } from "../../../../scripts/research-replay/live.ts";
import { sealOf } from "../../../../scripts/research-replay/seal.ts";
import { setup, type World } from "./world.ts";

const WORDS = ["Amber", "Birch", "Cobalt", "Dune", "Ember", "Fjord", "Granite", "Harbor", "Indigo", "Juniper", "Kestrel", "Lumen", "Maple", "Nickel", "Onyx", "Pebble", "Quartz", "Raven", "Sable", "Timber"], host = (w: string) => `${w.toLowerCase()}works.example`;
const SET: LiveSet = { reference: "automated", category: "expansion", customer: { country: "United States", min: 20, max: 500 }, companies: WORDS.map((w, n) => ({ id: `s${String(n + 1).padStart(2, "0")}`, name: `${w} Works`, truth: { website: host(w), fits: n !== 1 } })) };
const good: World = {
  records: WORDS.map((w, n) => ({ name: `${w} Works`, slug: `${w.toLowerCase()}-works`, site: host(w), hq: ["Dayton", "United States"], people: n === 1 ? [2, 10] : [51, 200], industry: "Machinery" })),
  pages: Object.fromEntries(WORDS.map((w) => [host(w), { title: `${w} Works`, site: `${w} Works`, text: `© 2027 ${w} Works. 1 Main Street, Dayton, OH 45402`, links: [`https://www.linkedin.com/company/${w.toLowerCase()}-works`] }])),
};
async function desk(w: World = good, set = SET) {
  const t = setup(w), out: string[] = [], asked: string[] = [], keys: string[] = []; let kept: string | null = null, clock = 0; const seal = await sealOf(SET, ["Somebody Else"], "2027-01-01");
  const io: Io = { fetch: t.fetch as unknown as Io["fetch"], say: (s) => out.push(s), key: (k) => { keys.push(k); return "test"; }, confirm: (_, a) => { asked.push(a); return true; }, load: () => kept ? JSON.parse(kept) : null, save: (k) => { kept = JSON.stringify(k); }, now: () => new Date("2027-01-10T12:00:00Z"), clock: () => clock += 10, follow: (u) => Promise.resolve({ status: 404, hosts: [new URL(u).hostname], text: "" }) };
  return { t, out, asked, keys, io, kept: () => JSON.parse(kept!) as Kept, last: () => out.join("\n"), go: (...a: string[]) => main(a, set, ["Somebody Else"], seal, io) };
}
const TERMS = "--terms-accepted=companyenrich,predictleads";

Deno.test("a dry run, a broken seal, missing terms or a no: nothing is sent and no key is asked for", async () => {
  const d = await desk(); same(await d.go(), 0); assert(d.last().includes("at most $1.00") && d.last().includes("Dry run")); same(await d.go("--live=first"), 1); assert(d.last().includes("Terms not marked")); same(await d.go("--live=rest", TERMS), 1); assert(d.last().includes("first five are not finished"));
  d.io.confirm = () => false; same(await d.go("--live=first", TERMS), 1);
  const changed = await desk(good, { ...SET, companies: SET.companies.map((c, n) => n ? c : { ...c, truth: { ...c.truth, fits: false } }) }); same(await changed.go("--live=first", TERMS), 1); assert(changed.last().includes("not the set that was sealed"));
  for (const x of [d, changed]) same([x.t.sent.length, x.keys.length], [0, 0]);
});
Deno.test("the first five, then the rest: paid once, inside the limits, and the second pass only adds", async () => {
  const d = await desk(); same(await d.go("--live=first", TERMS), 0, d.last()); same(d.asked, ["SPEND UP TO $0.25"]); const k = d.kept(); same(Object.keys(k.done).length, 5); assert(spentUsd(k) <= 5 * LIMIT.company_usd);
  // s02 is known not to fit: no news is bought for it on either pass.
  same(k.done.s02.with.used.map((u) => u.source).filter((s) => s.includes("news")), []); same(k.done.s01.with.used.every((u) => u.source.startsWith("alexandria/")), true, JSON.stringify(k.done.s01.with.used));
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
