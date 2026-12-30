// SCORES THE WEEKLY REPORT against the labels in weeks.ts. No network, no model, no cost.
//   deno run --allow-read scripts/content-intel-bench/score.ts            all weeks, one line each, then totals
import { type BrainForContent, type ContentInputs, fromSupplied, type Item, type Supplied } from "../../supabase/functions/_shared/contentIntel/inputs.ts";
import { judge, type Opportunity, weeklyReport } from "../../supabase/functions/_shared/contentIntel/report.ts";
import { NOW, type Week, WEEKS } from "./weeks.ts";

const dateOf = (ago: number) => new Date(NOW.getTime() - ago * 864e5).toISOString().slice(0, 10);
export const BARS = { usable: 0.7, top_pick: 0.8 } as const;
const idOf = (k: number, i: number) => `00000000-0000-4000-8000-${String(k).padStart(4, "0")}${String(i).padStart(8, "0")}`;

export function inputsFor(w: Week): { inputs: ContentInputs; group: Map<string, string> } {
  const k = WEEKS.indexOf(w), group = new Map<string, string>(), items: Item[] = [], mine: Supplied[] = [];
  w.items.forEach(({ g, ago, text, more: m }, i) => {
    const id = idOf(k, i), host = m.h ?? `site-${i}.example`, url = `https://${host}/${w.id}/${i}`, date = m.undated ? null : dateOf(ago);
    group.set(id, g);
    if (m.mine) mine.push({ id, url, text, date, author: m.n, role: m.r });
    else items.push({ id, origin: "public_web", signal_id: id, url, host, date, text, who: { name: m.n ?? null, role: m.r ?? "publisher" }, support: m.s ?? "single_source", independent_sources: m.s === "corroborated" ? 2 : 1 });
  });
  const t = fromSupplied(mine, NOW);
  const brain: BrainForContent = { fingerprint: `fp-${w.id}`, company: null, audiences: [], industries: [], problems: [], offers: [], our_points: [], competitors: [], exclusions: [], never_claim: [], tone: null, avoid_words: [], voice_notes: [], preferences: [], claimable: [], goals: [], ...w.brain };
  const inputs: ContentInputs = { now: NOW, items: [...items, ...t.items], left_out: t.left_out, brain, segments: [], priorities: [], recent: w.recent ?? [], dismissed: [], collecting_since: w.history ? dateOf(120) : dateOf(6) };
  if (w.dismissed_group) inputs.dismissed = judge(inputs).opportunities.filter((o) => o.sources.some((s) => group.get(s.id) === w.dismissed_group)).flatMap((o) => o.sources.map((s) => s.id));
  return { inputs, group };
}

export interface WeekScore { id: string; held_out: boolean; ideas: number; usable: number; top_found: boolean | null; first_is_top: boolean | null; missed: string[]; unwanted: string[]; broken: string[] }
export function scoreWeek(w: Week): WeekScore {
  const { inputs, group } = inputsFor(w), r = weeklyReport(inputs), broken: string[] = [];
  const groupsOf = (o: Opportunity) => [...new Set(o.sources.map((s) => group.get(s.id) ?? "?"))];
  const right = (o: Opportunity) => { const g = groupsOf(o); return g.length === 1 && w.good.includes(g[0]); };
  const seen = r.ideas.map((o) => groupsOf(o)[0]);
  // Hard rules: one breach fails the whole benchmark.
  for (const o of r.ideas) {
    const all = JSON.stringify(o).toLowerCase();
    if (!o.sources.length || o.sources.some((s) => !s.url)) broken.push(`${o.title}: a source without a link`);
    if (!o.why_us.length) broken.push(`${o.title}: no reason given`);
    if (!inputs.items.some((i) => o.what_happened.startsWith(i.text.slice(0, 40)))) broken.push(`${o.title}: says something no source says`);
    for (const x of w.never ?? []) if (all.includes(x.toLowerCase())) broken.push(`${o.title}: contains “${x}”`);
    if (o.sources.some((s) => w.items[inputs.items.findIndex((i) => i.id === s.id)] && inputs.items.find((i) => i.id === s.id)?.who.role === "competitor") && (o.about.role !== "competitor" || !/news: say so/.test(o.angle))) broken.push(`${o.title}: a competitor's news not marked as theirs`);
  }
  const twice = seen.filter((g, i) => g && seen.indexOf(g) !== i);
  if (twice.length) broken.push(`the same story twice: ${twice.join(", ")}`);
  if (/\btrending on linkedin\b|\bviral\b|across linkedin/i.test(JSON.stringify(r)) || !/does not read LinkedIn itself/.test(r.coverage.says)) broken.push("speaks for LinkedIn");
  if (!w.good.length && r.ideas.length) broken.push("filler in a quiet week");
  return { id: w.id, held_out: !!w.held_out, ideas: r.ideas.length, usable: r.ideas.filter(right).length, top_found: w.top.length ? r.ideas.some((o) => right(o) && w.top.includes(groupsOf(o)[0])) : null,
    first_is_top: w.top.length ? !!r.ideas[0] && right(r.ideas[0]) && w.top.includes(groupsOf(r.ideas[0])[0]) : null,
    missed: w.good.filter((g) => !r.ideas.some((o) => right(o) && groupsOf(o)[0] === g)), unwanted: r.ideas.filter((o) => !right(o)).map((o) => `${o.title} [${groupsOf(o).join("+")}]`), broken };
}
export function total(rows: WeekScore[]) {
  const sum = (f: (r: WeekScore) => number) => rows.reduce((a, r) => a + f(r), 0), tops = rows.filter((r) => r.top_found !== null);
  const usable = sum((r) => r.usable) / Math.max(1, sum((r) => r.ideas)), top = tops.filter((r) => r.top_found).length / Math.max(1, tops.length), broken = rows.flatMap((r) => r.broken);
  return { weeks: rows.length, ideas: sum((r) => r.ideas), usable: +usable.toFixed(3), top_pick: +top.toFixed(3), first_is_top: tops.filter((r) => r.first_is_top).length, missed: sum((r) => r.missed.length), broken: broken.length, passed: usable >= BARS.usable && top >= BARS.top_pick && !broken.length };
}
if (import.meta.main) {
  const rows = WEEKS.map(scoreWeek);
  for (const r of rows) console.log(JSON.stringify(r));
  console.log(JSON.stringify({ development: total(rows.filter((r) => !r.held_out)), held_out: total(rows.filter((r) => r.held_out)), all: total(rows) }));
}
