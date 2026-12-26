// The sealed LISA benchmark: the scorer is right, the runner works on made-up articles, and the committed
// labels cover every trigger. The sealed set itself is NEVER read by an engine here.
import { assert, assertEquals, assertFalse } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isFresh, isRelevant, type Reported, runSealed, scoreSealed, type SealedRow } from "../../../../scripts/dev/quality-benchmark/sealed.ts";

const AS_OF = "2026-12-26";
const row = (x: Partial<SealedRow>): SealedRow => ({ category: "expansion", url: "https://news.example/a", title: "", description: null, published: null, page: null, triggers: ["expansion"], names: ["Kettle Valve Works"], site: "kettlevalve.example",
  event_date: "2026-12-01", industry: "Manufacturing", us: 1, size: "unknown", story: null, note: "", ...x });
const said = (x: Partial<Reported>): Reported => ({ trigger: "expansion", company: "Kettle Valve Works", site: "www.kettlevalve.example", date: "2026-12-01", timing: "in_window", urls: ["https://news.example/a"], ...x });
const score = (rows: SealedRow[], r: Reported[]) => scoreSealed(rows, r, AS_OF, 90);

Deno.test("score · a correct signal counts everywhere", () => {
  const s = score([row({})], [said({})]);
  for (const k of ["events_found", "right_company", "right_trigger", "source_traceable", "website_correct", "freshness_correct", "relevant_found", "useful_share_of_shown"] as const) assertEquals([k, s[k].pct], [k, 100]);
  assertEquals(s.duplicates.k, 0);
});
Deno.test("score · wrong company, wrong website, a look-alike source and a decoy are each caught", () => {
  assertEquals(score([row({})], [said({ company: "Hamann Construction" })]).right_company.k, 0);
  assertEquals(score([row({})], [said({ site: "kettlevalve-packaging.example" })]).website_wrong.length, 1);
  assertEquals(score([row({})], [said({ urls: ["https://other.example/a"] })]).source_traceable.k, 0);
  assertEquals(score([row({ triggers: [] })], [said({})]).right_company.k, 0);
  assertEquals(score([row({})], [said({ trigger: "funding" })]).events_found.k, 0);
});
Deno.test("score · an old story shown as new is an error; the same story kept as old is correct", () => {
  const old = row({ event_date: "2022-08-25" });
  assertEquals(score([old], [said({})]).stale_shown_as_new.length, 1);
  assertEquals(score([old], [said({ timing: "before_window" })]).freshness_correct.k, 1);
  assertEquals([isFresh(row({ event_date: null }), AS_OF, 90), isFresh(row({ event_date: "2027-01-04" }), AS_OF, 90)], [null, false]);
});
Deno.test("score · one story in three papers is one event; reporting it twice is a duplicate", () => {
  const rows = ["a", "b", "c"].map((x) => row({ url: `https://news.example/${x}`, story: "k" }));
  const once = score(rows, [said({ urls: rows.map((r) => r.url) })]), twice = score(rows, [said({}), said({ urls: ["https://news.example/b"] })]);
  assertEquals([once.events_found.n, once.duplicates.k, twice.duplicates.k], [1, 0, 1]);
});
Deno.test("score · relevant means recent, United States, a target industry and not too large", () => {
  assert(isRelevant(row({}), AS_OF, 90));
  for (const x of [{ us: 0 }, { size: "over" as const }, { industry: "Software" }, { event_date: "2026-01-01" }, { event_date: null }, { triggers: [] }]) assertFalse(isRelevant(row(x), AS_OF, 90), JSON.stringify(x));
});
Deno.test("runner · made-up articles go through the real pipeline and come back scored", async () => {
  const rows = [row({ title: "Kettle Valve Works opens new manufacturing plant in Austin, Texas", description: "Kettle Valve Works, a valve manufacturer, announced a new 40,000-square-foot plant in Austin, Texas.", published: "2026-12-01" }),
    row({ url: "https://old.example/b", title: "Harbor Fasteners opens new manufacturing plant in Dayton, Ohio", description: "Harbor Fasteners announced a new plant in Dayton, Ohio.", published: "2022-08-25", names: ["Harbor Fasteners"], site: null, event_date: "2022-08-25" })];
  const got = await runSealed(rows, new URL("../../../../", import.meta.url).pathname, AS_OF, 90, false);
  assertEquals(got.map((g) => [g.company, g.timing]).sort(), [["Harbor Fasteners", "before_window"], ["Kettle Valve Works", "in_window"]]);
  assertEquals(score(rows, got).stale_shown_as_new, []);
});
Deno.test("labels · every trigger, repeats, old stories and decoys are present, and no article text is committed", async () => {
  const l = JSON.parse(await Deno.readTextFile(new URL("../../../../docs/benchmarks/lisa-atlas-quality/sealed-v4-labels.json", import.meta.url)));
  const n = (f: (r: SealedRow) => boolean) => l.rows.filter(f).length;
  for (const t of ["expansion", "hiring", "funding", "leadership_change", "product_launch", "technology"]) assert(n((r) => r.triggers[0] === t) >= 6, t);
  assert(n((r) => !r.triggers.length) >= 10 && n((r) => !!r.story) >= 10 && n((r) => isFresh(r, AS_OF, 90) === false) >= 20);
  assert(/^[0-9a-f]{64}$/.test(l.sha256));
  for (const r of l.rows) assertFalse("title" in r || "description" in r || typeof r.page === "string");
});
