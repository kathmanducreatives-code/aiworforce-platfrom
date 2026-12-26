// LISA half of the benchmark. Offline: stored records and recorded search hits only.
import { HIST_HITS } from "../../../tests/edge-functions/_shared/lisa/historicalAudit.ts";
import { isUseful, labelFor, SIGNAL_LABELS } from "./groundTruth.ts";

export interface StoredSignal { id: string; observed: string; company: string; domain: string | null; category: string; title: string; description: string; url: string; source_type: string;
  event_date: string | null; score: number; band: string; goal_match: boolean; next_step: string; dedupe_key: string; verification: string; facts: number; account_linked: boolean }
interface Hit { url: string; title: string; description?: string; published_at?: string | null; small_query?: boolean }
const read = async <T>(f: string): Promise<T> => JSON.parse(await Deno.readTextFile(new URL(f, import.meta.url)));
export const loadSignals = () => read<StoredSignal[]>("hosted-signals.json");
export const loadRuns = () => read<{ runs: Array<{ started: string; queries: string[]; hits: number; new: number; dropped: Record<string, number>; usd: number; error: string | null }>; hits_dec19: Hit[] }>("hosted-runs.json");
const pct = (n: number, d: number) => d ? Math.round(1000 * n / d) / 10 : null;
const usd = (n: number) => Math.round(n * 10000) / 10000;

/** The 25 hosted signals as stored, scored against the hand labels. */
export async function hostedScorecard() {
  const signals = await loadSignals(), { runs } = await loadRuns();
  const lab = new Map(SIGNAL_LABELS.map((l) => [l.id, l]));
  const rows = signals.map((s) => { const l = lab.get(s.id); if (!l) throw new Error(`unlabelled signal ${s.id}`); return { s, l }; });
  const n = rows.length, count = (f: (r: typeof rows[number]) => boolean) => rows.filter(f).length;
  const useful = count((r) => isUseful(r.l)), spend = runs.reduce((a, r) => a + r.usd, 0);
  const failed = runs.filter((r) => /persist/.test(r.error ?? "")).length;
  return {
    signals: n, scans: runs.length, hits: runs.reduce((a, r) => a + r.hits, 0),
    categories: [...new Set(signals.map((s) => s.category))],
    wrongName: count((r) => !r.l.nameOk), duplicates: count((r) => !!r.l.duplicateOf), evidenceWeak: count((r) => r.l.evidence === "weak"), evidenceWrong: count((r) => r.l.evidence === "wrong"),
    sizeOver: count((r) => r.l.size === "over"), sizeProbablyOver: count((r) => r.l.size === "probably_over"),
    websiteStored: count((r) => !!r.s.domain), websiteAvailableFromSource: count((r) => !!r.l.ownSite),
    noEventDate: count((r) => !r.s.event_date), corroborated: count((r) => r.s.verification === "corroborated"), pageRead: count((r) => r.s.facts > 0), linkedToAccount: count((r) => r.s.account_linked),
    goalMatches: count((r) => r.s.goal_match), highBand: count((r) => r.s.band === "high"), highBandUseful: count((r) => r.s.band === "high" && isUseful(r.l)),
    useful, usefulPct: pct(useful, n), falsePositivePct: pct(n - useful, n), providerUsd: usd(spend), usdPerSignal: usd(spend / n), usdPerUseful: usd(spend / useful),
    persistence: { stored: n, failedRows: failed, pct: pct(n, n + failed) },
  };
}

/** Replay recorded hits through an engine checkout and score what it reports. */
export async function replayHits(root: string) {
  const at = (p: string) => new URL(p, root.startsWith("file:") ? root : `file://${root.replace(/\/?$/, "/")}`).href;
  const P = await import(at("supabase/functions/_shared/lisa/pipeline.ts"));
  const V = await import(at("supabase/functions/_shared/lisa/providers.ts"));
  const T = await import(at("tests/edge-functions/_shared/lisa/lisaFixtures.ts"));
  const { hits_dec19 } = await loadRuns();
  const goals = [{ text: "Acquire 20 new B2B customers in the United States within the next 90 days." }, { text: "Publish 3 educational LinkedIn posts per week about workflow automation and operational efficiency." },
    { text: "Monitor competitors for pricing changes, product launches, new funding and market expansion." }];
  const brain = { ...T.brainFrom({ industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], geography: ["United States"] }), goals };
  // Northwind's watch: US manufacturing, 10–200 employees, expansion.
  const subject = { kind: "market", domain: null, name: "ICP: manufacturing", origin: "icp", categories: ["expansion"], cadence_minutes: 10080,
    scope: { industries: ["manufacturing"], geographies: ["United States"], company_size: { min: 10, max: 200 }, facility_types: ["plant"] } };
  const run = async (hits: Hit[], now: string) => {
    let first = true;
    const r = await P.runPass({ workspace_id: "ws", subject, brain, store: T.memoryStore(),
      source: V.fixtureSource(() => { const h = first ? hits : []; first = false; return { hits: h, error: null, credits: 0 }; }),
      budget: V.countingBudget(30), now: new Date(now), method: "lisa_v2_on_demand", reader: null, max_pages: 0 });
    return r.signals as Array<{ company_name: string; company_domain: string | null; source_url: string; relevance: { score: number; band: string; reasons: string[]; suggested_action: string }; evidence: Array<{ url: string }> }>;
  };
  const sets = [{ hits: HIST_HITS as unknown as Hit[], now: "2026-12-09T14:00:00Z" }, { hits: hits_dec19, now: "2026-12-19T08:00:00Z" }];
  const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const reported: Array<{ name: string; ok: boolean; size: string; band: string; score: number; domain: string | null; goal: boolean; next: string }> = [];
  const wanted = new Map<string, { size: string; found: boolean; openable: boolean }>();
  for (const { hits, now } of sets) {
    const signals = await run(hits, now);
    for (const h of hits) {
      const l = labelFor(h.title, h.url);
      if (!l?.required) continue;
      const w = wanted.get(l.names[0]) ?? { size: l.size, found: false, openable: false };
      w.openable ||= !/google\.com\/(goto|url)/.test(h.url);
      wanted.set(l.names[0], w);
    }
    for (const s of signals) {
      const urls = [s.source_url, ...s.evidence.map((e) => e.url)];
      const src = hits.filter((h) => urls.some((u) => key(u.replace(/^https?:\/\/(www\.)?/, "")) === key(h.url.replace(/^https?:\/\/(www\.)?/, "")) ));
      const labels = src.map((h) => labelFor(h.title, h.url)).filter((l) => !!l);
      const hit = labels.find((l) => l!.names.some((n) => key(n) === key(s.company_name)));
      if (hit && wanted.has(hit.names[0])) wanted.get(hit.names[0])!.found = true;
      reported.push({ name: s.company_name, ok: !!hit, size: hit?.size ?? "n/a", band: s.relevance.band, score: s.relevance.score, domain: s.company_domain,
        goal: s.relevance.reasons.some((x) => /goal/.test(x)), next: s.relevance.suggested_action });
    }
  }
  const W = [...wanted.entries()], openable = W.filter(([, w]) => w.openable), small = W.filter(([, w]) => w.size === "unknown"), smallOpen = small.filter(([, w]) => w.openable);
  const avg = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null;
  return {
    reported: reported.length, wrongName: reported.filter((r) => !r.ok).length, wrongNames: reported.filter((r) => !r.ok).map((r) => r.name),
    withWebsite: reported.filter((r) => !!r.domain).length, goalMatches: reported.filter((r) => r.goal).length,
    companiesInHits: W.length, behindOpaqueLinks: W.length - openable.length,
    recall: { found: openable.filter(([, w]) => w.found).length, of: openable.length }, recallSmall: { found: smallOpen.filter(([, w]) => w.found).length, of: smallOpen.length, smallBehindOpaqueLinks: small.length - smallOpen.length },
    missed: openable.filter(([, w]) => !w.found).map(([n]) => n),
    avgScore: { over: avg(reported.filter((r) => r.size === "over").map((r) => r.score)), unknownSize: avg(reported.filter((r) => r.size === "unknown").map((r) => r.score)) },
    highBand: reported.filter((r) => r.band === "high").map((r) => `${r.name} (${r.size})`), list: reported,
  };
}

/** What the next Northwind scan would search, per buying trigger. */
export async function queryCoverage(root: string) {
  const at = (p: string) => new URL(p, `file://${root.replace(/\/?$/, "/")}`).href;
  const R = await import(at("supabase/functions/_shared/lisa/researchPlan.ts"));
  const declared = ["Hiring growth", "New funding", "Leadership changes", "Product launches", "Market expansion", "Technology adoption"];
  const ctx = (categories: string[], extra = {}) => ({ kind: "market", subject: null, offer: { product: null, category: null, value_prop: null, outcome: null }, pains: [],
    industries: ["Manufacturing", "Distribution", "Field Services", "Contracting"], segments: [], geographies: ["United States"], company_size: { min: 10, max: 200 }, goals: [],
    triggers: { declared, hiring: [], funding: [], technology: [], workflow_pain: [] }, buyer_titles: ["CEO", "Founder", "Operations Director", "Head of Operations"], tools: [],
    excluded_terms: ["Consumer retail"], roles: [], categories, facility_types: null, goal: null, ...extra });
  const q = (c: unknown) => (R.deterministicResearchPlan(c).queries as Array<{ category: string; query: string }>).map((x) => ({ category: x.category, query: x.query, sizeAware: /family-owned|privately held|to invest million/i.test(x.query) }));
  return { allTriggers: q(ctx(["expansion", "funding", "hiring", "product_launch", "leadership_change", "technology"])),
    plantExpansion: q(ctx(["expansion"], { industries: ["manufacturing"], facility_types: ["plant"] })) };
}
