// THE SEALED LISA BENCHMARK. All articles go through the REAL pipeline as one batch per trigger, judged on
// company, website, source, freshness, duplicates and commercial relevance. Offline: recordings, rules only.
//   deno run --node-modules-dir=none --no-lock -A scripts/dev/quality-benchmark/sealed.ts <engine checkout> --unseal
// USE ONCE. After the first run this set is a development set: record the result, then build a new one before
// claiming any further improvement. Without --unseal it only checks that the set is the frozen one.
import { share } from "./volume.ts";

export interface SealedRow { category: string; url: string; title: string; description: string | null; published: string | null; page: string | null;
  triggers: string[]; names: string[]; site: string | null; event_date: string | null; industry: string | null; us: number; size: "over" | "unknown"; story: string | null; note: string }
/** What an engine reported, reduced to what is scored. `urls`: every article the signal rests on. */
export interface Reported { trigger: string; company: string; site: string | null; date: string | null; timing: string | null; urls: string[] }
export const TARGET = ["Manufacturing", "Distribution", "Field Services", "Contracting"];
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(inc|llc|corp|corporation|company|co)$/, "");
const url = (s: string) => s.replace(/^https?:\/\/(www\.)?/, "").replace(/[/#?]+$/, "").toLowerCase();
const host = (s: string) => s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "");
const pct = (k: number, n: number) => share(k, n);

export function isFresh(r: SealedRow, asOf: string, days: number): boolean | null {
  if (!r.event_date) return null;
  const age = (Date.parse(asOf) - Date.parse(r.event_date)) / 86_400_000;
  return age >= 0 && age <= days;
}
export const isRelevant = (r: SealedRow, asOf: string, days: number) => r.triggers.length > 0 && isFresh(r, asOf, days) === true && r.us === 1 && r.size !== "over" && TARGET.includes(r.industry ?? "");

export function scoreSealed(rows: SealedRow[], reported: Reported[], asOf: string, days: number) {
  const events = rows.filter((r) => r.triggers.length), story = (r: SealedRow) => r.story ?? r.url;
  const judged = reported.map((s) => {
    const src = rows.filter((r) => s.urls.some((u) => url(u) === url(r.url)));
    const hit = src.find((r) => r.triggers.length && r.names.some((n) => key(n) === key(s.company))) ?? null;
    return { s, src, hit, right: !!hit, trigger: !!hit && hit.triggers.includes(s.trigger) };
  });
  const good = judged.filter((j) => j.right && j.trigger);
  const stories = [...new Set(events.map(story))], found = new Set(good.map((j) => story(j.hit!)));
  const seen = new Map<string, number>();
  for (const j of good) { const k = `${story(j.hit!)}`; seen.set(k, (seen.get(k) ?? 0) + 1); }
  const extra = [...seen.values()].reduce((a, n) => a + n - 1, 0);
  const dated = good.filter((j) => isFresh(j.hit!, asOf, days) !== null);
  const saysFresh = (j: typeof good[number]) => j.s.timing === "in_window";
  const sited = good.filter((j) => j.s.site), checkable = sited.filter((j) => j.hit!.site);
  const siteOk = (j: typeof good[number]) => { const a = host(j.s.site!), b = host(j.hit!.site!); return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`); };
  const relevant = [...new Set(rows.filter((r) => isRelevant(r, asOf, days)).map(story))];
  const shown = good.filter(saysFresh), useful = new Set(shown.filter((j) => isRelevant(j.hit!, asOf, days)).map((j) => story(j.hit!)));
  return {
    events_found: pct(found.size, stories.length),
    by_trigger: Object.fromEntries(["expansion", "hiring", "funding", "leadership_change", "product_launch", "technology"].map((t) => { const of = [...new Set(events.filter((r) => r.triggers[0] === t).map(story))]; return [t, pct(of.filter((x) => found.has(x)).length, of.length)]; })),
    right_company: pct(judged.filter((j) => j.right).length, judged.length), right_trigger: pct(good.length, judged.filter((j) => j.right).length),
    wrong: judged.filter((j) => !j.right).map((j) => `${j.s.company} ← ${j.src[0]?.url ?? "no source in the set"}`),
    source_traceable: pct(judged.filter((j) => j.src.length).length, judged.length),
    website_found: pct(sited.length, good.length), website_correct: pct(checkable.filter(siteOk).length, checkable.length), website_wrong: checkable.filter((j) => !siteOk(j)).map((j) => `${j.s.company} → ${j.s.site}`),
    freshness_correct: pct(dated.filter((j) => saysFresh(j) === isFresh(j.hit!, asOf, days)).length, dated.length),
    stale_shown_as_new: dated.filter((j) => saysFresh(j) && !isFresh(j.hit!, asOf, days)).map((j) => `${j.s.company} (${j.hit!.event_date})`),
    undated_shown_as_new: good.filter((j) => saysFresh(j) && !j.hit!.event_date).map((j) => j.s.company),
    duplicates: pct(extra, good.length),
    relevant_found: pct(useful.size, relevant.length), useful_share_of_shown: pct(shown.filter((j) => isRelevant(j.hit!, asOf, days)).length, judged.filter((j) => j.s.timing === "in_window").length),
  };
}

/** One batch per trigger through the engine checkout given, with a shared store so repeats can meet. */
export async function runSealed(rows: SealedRow[], root: string, asOf: string, days: number, read: boolean): Promise<Reported[]> {
  const base = `file://${root.replace(/\/?$/, "/")}supabase/functions/_shared/lisa/`;
  const { runPass } = await import(`${base}pipeline.ts`);
  const { RunCostMeter } = await import(`${base}costModel.ts`);
  const { memoryStore } = await import(`file://${root.replace(/\/?$/, "/")}tests/edge-functions/_shared/lisa/lisaFixtures.ts`);
  const now = new Date(`${asOf}T12:00:00Z`), store = memoryStore(), pages = new Map(rows.map((r) => [url(r.url), r.page]));
  const budget = { authorize: () => Promise.resolve({ ok: true as const, token: "t" }), settle: () => Promise.resolve() };
  for (const category of [...new Set(rows.map((r) => r.category))]) {
    const hits = rows.filter((r) => r.category === category).map((r) => ({ url: r.url, title: r.title, description: r.description ?? "", published_at: r.published && Number.isFinite(Date.parse(r.published)) ? new Date(r.published).toISOString() : null }));
    const res = await runPass({ workspace_id: "bench", brain: null, now, method: "lisa_v2_on_demand", budget, limit: 200, store,
      subject: { kind: "market", domain: null, name: "ICP", origin: "icp", categories: [category], cadence_minutes: 1440, research: [{ category, query: "recorded" }],
        scope: { industries: [], geographies: ["United States"], company_size: null, facility_types: null, window_days: days } },
      source: { provider: "recorded", search: () => Promise.resolve({ hits, error: null, credits: 0 }) },
      meter: new RunCostMeter({ max_requests: 500, max_usd: 100, max_pages: 200, max_model_usd: 0 }, now),
      ...(read ? { max_pages: 200, reader: { model: null, budget, pages: { provider: "recorded", fetch: (u: string) => { const t = pages.get(url(u)); return Promise.resolve(t ? { status: "ok", markdown: t, final_url: u, credits: 1, detail: null }
        : { status: "blocked", markdown: "", final_url: null, credits: 0, detail: "site refuses automated reading" }); } } } } : {}) });
    if (res.errors?.length) console.error(`${category}: ${res.errors.join("; ")}`);
  }
  return [...store.events.values()].map((s: { category: string; company_name: string; company_domain: string | null; event_date: string | null; source_url: string; evidence: { url: string }[]; assessment?: { timing?: { status?: string } } }) => ({
    trigger: s.category, company: s.company_name, site: s.company_domain, date: s.event_date, timing: s.assessment?.timing?.status ?? null, urls: [s.source_url, ...s.evidence.map((e) => e.url)] }));
}

if (import.meta.main) {
  const root = Deno.args.find((a) => !a.startsWith("--"));
  const labels = JSON.parse(await Deno.readTextFile(new URL("../../../docs/benchmarks/lisa-atlas-quality/sealed-v4-labels.json", import.meta.url)));
  const bytes = await Deno.readFile(new URL("../../../.holdout/v4/set.json", import.meta.url));
  const sha = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (sha !== labels.sha256) { console.error("This is not the frozen set. Nothing was run."); Deno.exit(1); }
  if (!root || !Deno.args.includes("--unseal")) { console.log(`Sealed set intact: ${labels.rows.length} articles, frozen ${labels.frozen_at}. Nothing was run. Add an engine checkout and --unseal to use it (once).`); Deno.exit(0); }
  const rows = JSON.parse(new TextDecoder().decode(bytes)) as SealedRow[];
  for (const read of [false, true]) console.log(read ? "with page reading" : "headlines only", JSON.stringify(scoreSealed(rows, await runSealed(rows, root, labels.as_of, labels.window_days, read), labels.as_of, labels.window_days), null, 1));
}
