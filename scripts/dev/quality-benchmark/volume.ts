// VOLUME BENCHMARK. Scores a hand-labelled export of real results; it never calls a provider.
//   deno run --node-modules-dir=none -A scripts/dev/quality-benchmark/volume.ts <labelled.json>
// `useful`, `fits` and `right_company` are a person's verdicts, given WITHOUT seeing Agentory's own.
export interface SignalRow { id: string; trigger: string; useful: boolean | null; right_company: boolean | null; duplicate_of: string | null; website: string | null }
export interface LeadRow { id: string; verdict: "qualified" | "review" | "rejected" | "unfinished"; fits: boolean | null; duplicate_of: string | null }
export interface RunRow { id: string; kind: "signals" | "leads"; status: "completed" | "partial" | "failed"; settled_usd: number; uncertain_usd: number; repeat_purchases: number }
export interface VolumeInput { signals: SignalRow[]; leads: LeadRow[]; runs: RunRow[] }

/** Share with its 95% Wilson range: a small sample shows as a wide range, not as a confident number. */
export function share(k: number, n: number) {
  if (!n) return { k, n, pct: null, low: null, high: null };
  const z = 1.96, p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n));
  const r = (x: number) => Math.round(1000 * x) / 10;
  return { k, n, pct: r(p), low: r(Math.max(0, (c - h) / d)), high: r(Math.min(1, (c + h) / d)) };
}
const per = (usd: number, n: number) => n ? Math.round(usd / n * 1e4) / 1e4 : null;

export function scoreVolume(x: VolumeInput) {
  const cost = (kind: RunRow["kind"]) => x.runs.filter((r) => r.kind === kind).reduce((a, r) => a + r.settled_usd + r.uncertain_usd, 0);
  const done = (kind: RunRow["kind"]) => { const rs = x.runs.filter((r) => r.kind === kind); return share(rs.filter((r) => r.status === "completed").length, rs.length); };
  const labelled = x.signals.filter((s) => s.useful !== null), useful = labelled.filter((s) => s.useful && s.right_company !== false && !s.duplicate_of);
  const named = x.signals.filter((s) => s.right_company !== null);
  const judged = x.leads.filter((l) => l.fits !== null && !l.duplicate_of), q = judged.filter((l) => l.verdict === "qualified"), good = q.filter((l) => l.fits);
  const fits = judged.filter((l) => l.fits);
  return {
    signals: { useful: share(useful.length, labelled.length), right_company: share(named.filter((s) => s.right_company).length, named.length), duplicates: share(x.signals.filter((s) => s.duplicate_of).length, x.signals.length),
      website_known: share(useful.filter((s) => s.website).length, useful.length), triggers_with_a_useful_signal: new Set(useful.map((s) => s.trigger)).size, runs_completed: done("signals"),
      usd_per_useful: per(cost("signals"), useful.length), unlabelled: x.signals.length - labelled.length },
    leads: { qualified_correct: share(good.length, q.length), fitting_companies_qualified: share(good.length, fits.length), fitting_companies_rejected: fits.filter((l) => l.verdict === "rejected").length,
      duplicates: share(x.leads.filter((l) => l.duplicate_of).length, x.leads.length), finished: share(x.leads.filter((l) => l.verdict !== "unfinished").length, x.leads.length), runs_completed: done("leads"),
      usd_per_correctly_qualified: per(cost("leads"), good.length), unlabelled: x.leads.filter((l) => l.fits === null).length },
    repeat_purchases: x.runs.reduce((a, r) => a + r.repeat_purchases, 0),
  };
}
if (import.meta.main) console.log(JSON.stringify(scoreVolume(JSON.parse(await Deno.readTextFile(Deno.args[0]))), null, 1));
