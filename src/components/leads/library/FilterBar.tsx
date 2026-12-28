// The Lead Library's filters: their shape, what each value is called, and the one function that applies them.
// Counts, table, chips and saved views all read from here.

import { runKeyOf, sourceName, bestPerson, timingEvidence } from "@/lib/leadLibrary/companyRecord";
import type { LeadRow } from "@/lib/leadLibrary/types";
import { buyerStateLabel, decisionLabel, deriveLeadDecisionState, lifecycleLabel, OUTREACH_RANGES, outreachRange, outreachRangeLabel, type BuyerState, type CounterKey, type LeadDecision, type LeadLifecycle, type OutreachRange, type SortKey } from "@/lib/leadLibrary/leadDecisionState";

export interface Filters {
  q: string;
  decision: LeadDecision | "any";
  lifecycle: LeadLifecycle | "any";
  outreach: OutreachRange | "any";
  buyer: BuyerState | "any";
  industry: string | "any";
  source: string | "any";
  list: string | "any";
  run: string | "any";
}
export const EMPTY_FILTERS: Filters = { q: "", decision: "any", lifecycle: "any", outreach: "any", buyer: "any", industry: "any", source: "any", list: "any", run: "any" };

type Key = Exclude<keyof Filters, "q">;
type Opt = [string, string];
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();
export const runName = (rows: LeadRow[], key: string) => { const r = rows.find((x) => runKeyOf(x) === key)?.strongestSource; return r?.searchQuery ?? sourceName(r?.discoveryMethod) ?? "Search run"; };

/** Every filter: its name, and the values it can take in this workspace. */
export function filterFields(rows: LeadRow[]): { key: Key; label: string; options: Opt[] }[] {
  const of = <T extends string>(xs: readonly T[], name: (x: T) => string): Opt[] => xs.map((x) => [x, name(x)]);
  return [
    { key: "decision", label: "Decision", options: of(["contact", "watch", "needs_review", "skip"] as const, decisionLabel) },
    { key: "lifecycle", label: "Stage", options: of(["discovered", "research_needed", "buyer_needed", "qualified", "draft_ready", "awaiting_approval", "contacted", "replied", "meeting"] as const, lifecycleLabel) },
    { key: "outreach", label: "Outreach order", options: of(OUTREACH_RANGES, outreachRangeLabel) },
    { key: "buyer", label: "Buyer", options: of(["verified", "needs_review", "missing"] as const, buyerStateLabel) },
    { key: "industry", label: "Industry", options: uniq(rows.map((r) => r.industry)).map((i) => [i, i]) },
    { key: "source", label: "Found by", options: uniq(rows.map((r) => r.strongestSource?.discoveryMethod)).map((s) => [s, sourceName(s) ?? s]) },
    { key: "list", label: "List", options: uniq(rows.flatMap((r) => r.lists)).map((l) => [l, l]) },
    { key: "run", label: "Search run", options: uniq(rows.map(runKeyOf)).map((k) => [k, runName(rows, k)]) },
  ];
}
export const activeCount = (f: Filters) => (Object.keys(EMPTY_FILTERS) as (keyof Filters)[]).filter((k) => k !== "q" && f[k] !== "any").length;

export function applyFilters(rows: LeadRow[], f: Filters): LeadRow[] {
  const q = f.q.trim().toLowerCase();
  return rows.filter((r) => {
    const s = deriveLeadDecisionState(r);
    if (q) {
      const p = bestPerson(r);
      const hay = [r.name, r.domain, r.industry, r.location, p?.name, p?.title, s.whyNowSummary, ...timingEvidence(r).map((t) => t.text), r.strongestSource?.headline, r.strongestSource?.sourceType, r.strongestSource?.discoveryMethod, sourceName(r.strongestSource?.discoveryMethod), ...r.tags, ...r.lists]
        .filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.decision !== "any" && s.decision !== f.decision) return false;
    if (f.lifecycle !== "any" && s.lifecycle !== f.lifecycle) return false;
    if (f.outreach !== "any" && outreachRange(r.fitScore) !== f.outreach) return false;
    if (f.buyer !== "any" && s.buyerState !== f.buyer) return false;
    if (f.industry !== "any" && r.industry !== f.industry) return false;
    if (f.source !== "any" && r.strongestSource?.discoveryMethod !== f.source) return false;
    if (f.list !== "any" && !r.lists.includes(f.list)) return false;
    if (f.run !== "any" && runKeyOf(r) !== f.run) return false;
    return true;
  });
}

// ── the pipeline stages, the page tabs and what a saved view keeps ──
export type MetricKey = CounterKey;

export const METRICS: { key: CounterKey; label: string; help: string }[] = [
  { key: "all", label: "All leads", help: "Every account in the library." },
  { key: "qualified", label: "Qualified", help: "Passed the qualification threshold." },
  { key: "buyer_ready", label: "Buyer ready", help: "Qualified with a verified buyer." },
  { key: "draft_ready", label: "Draft ready", help: "Buyer-ready with a valid opener draft." },
  { key: "awaiting_approval", label: "Awaiting approval", help: "Draft is prepared and waiting on your approval." },
  { key: "contacted", label: "Contacted", help: "Outreach has been sent or logged." },
  { key: "replied", label: "Replied", help: "The buyer has replied." },
  { key: "meetings", label: "Meetings", help: "A meeting is booked or later." },
];
export const metricLabel = (k: MetricKey) => METRICS.find((m) => m.key === k)!.label;

export type TabId = "all" | "lists" | "runs" | "activity";
export const TABS: { id: TabId; label: string }[] = [
  { id: "all", label: "All leads" }, { id: "lists", label: "Lists" }, { id: "runs", label: "Search runs" }, { id: "activity", label: "Activity" },
];
export interface SavedView { id: string; name: string; filters: Filters; metric: MetricKey; sort: SortKey }

/** Views saved before 2026-12-26 named the outreach order "fit", in bands. The same rows are kept under the new names. */
const OLD_BANDS: Record<string, OutreachRange> = { strong: "80-100", good: "60-79", soft: "40-59", poor: "0-39", unknown: "none" };
export function readSavedView(v: { id: string; name: string; filters: unknown }): SavedView {
  const f = (v.filters ?? {}) as Partial<Filters> & { metric?: MetricKey; sort?: SortKey | "fit"; fit?: string };
  const filters = Object.fromEntries(Object.entries(EMPTY_FILTERS).map(([k, d]) => [k, f[k as keyof Filters] ?? d])) as unknown as Filters;
  if (f.outreach === undefined && f.fit) filters.outreach = OLD_BANDS[f.fit] ?? "any";
  return { id: v.id, name: v.name, metric: f.metric ?? "all", sort: f.sort === "fit" ? "outreach" : f.sort ?? "recommended", filters };
}
