// INDEPENDENT HOLDOUT. Headlines the engine was never developed on, labelled BEFORE it read them.
// The headlines themselves are other people's text: they stay in .holdout/ (untracked). Committed are the
// labels' hash, the URLs and the outcome. Headline only: no snippet or page, so recall is a floor.
//   deno run --node-modules-dir=none -A scripts/dev/quality-benchmark/holdout.ts <file.json> [<engine checkout>]
import { HIST_HITS } from "../../../tests/edge-functions/_shared/lisa/historicalAudit.ts";
import { labelFor } from "./groundTruth.ts";
import { loadRuns } from "./lisa.ts";

export interface HoldoutRow { category: string; title: string; url: string; names: string[]; required: number; kind: string }
type Extract = (h: unknown, s: unknown, c: string) => { observations: Array<{ company_name: string; identity?: { status?: string } }>; dropped: Array<{ reason: string }> };
const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export async function score(rows: HoldoutRow[], root: string) {
  const { extract } = await import(new URL("supabase/functions/_shared/lisa/extract.ts", `file://${root.replace(/\/?$/, "/")}`).href) as { extract: Extract };
  const out = rows.map((r) => {
    const x = extract({ url: r.url, title: r.title, description: "", published_at: "2026-12-01" }, { kind: "market", domain: null, name: "ICP", origin: "icp", categories: [r.category] }, r.category);
    const o = x.observations[0], stored = o && o.identity?.status !== "unresolved" ? o.company_name : null;
    const right = !!stored && r.names.some((n) => key(n) === key(stored));
    return { url: r.url, category: r.category, kind: r.kind, required: !!r.required, outcome: stored ? (right ? "right" : "WRONG") : r.required ? "missed" : "correctly ignored", why: stored ?? (o ? "name unresolved" : x.dropped[0]?.reason ?? "none") };
  });
  const need = out.filter((o) => o.required);
  const by = Object.fromEntries([...new Set(out.map((o) => o.category))].map((c) => [c, `${need.filter((o) => o.category === c && o.outcome === "right").length}/${need.filter((o) => o.category === c).length}`]));
  const reported = out.filter((o) => o.outcome === "right" || o.outcome === "WRONG").length;
  return { rows: out.length, found: need.filter((o) => o.outcome === "right").length, of: need.length, wrong: out.filter((o) => o.outcome === "WRONG").length, reported, by, out };
}
/** The development hits cut to the same input (headline only), for a fair comparison. */
export async function developmentHeadlines(): Promise<HoldoutRow[]> {
  const { hits_dec19 } = await loadRuns(), seen = new Set<string>(), rows: HoldoutRow[] = [];
  for (const h of [...HIST_HITS, ...hits_dec19] as Array<{ title: string; url: string }>) {
    const l = labelFor(h.title, h.url);
    if (seen.has(h.title) || /google\.com\/(goto|url)/.test(h.url)) continue;
    seen.add(h.title);
    const named = !!l && l.names.some((n) => h.title.toLowerCase().includes(n.toLowerCase()));
    rows.push({ category: "expansion", title: h.title, url: h.url, names: l?.names ?? [], required: l?.required && named ? 1 : 0, kind: l ? "event" : "no_company" });
  }
  return rows;
}
if (import.meta.main) {
  const root = Deno.args[1] ?? new URL("../../../", import.meta.url).pathname, rows = JSON.parse(await Deno.readTextFile(Deno.args[0])) as HoldoutRow[];
  for (const [n, r] of [["development (headline only)", await developmentHeadlines()], ["holdout", rows]] as const) {
    const s = await score(r, root); console.log(`${n}: found ${s.found}/${s.of}, wrong ${s.wrong} of ${s.reported} reported, by trigger ${JSON.stringify(s.by)}`);
    if (n === "holdout") for (const o of s.out) console.log(`  ${o.outcome.padEnd(17)} ${o.category.padEnd(17)} ${o.why.slice(0, 46).padEnd(46)} ${o.url.slice(0, 80)}`);
  }
}
