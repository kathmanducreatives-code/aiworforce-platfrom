// D2 · OPPORTUNITY SCORE — how worth pursuing an assessed company is, and exactly why. PURE.
//
// Computed ONLY from the four-question assessment (companyAssessment.ts), deterministically, with
// every point explained. It ranks; it never decides. Rules that keep it honest:
//
//   * not actionable (proven ineligible, excluded, or rejected by the user) → NO score, never ranked;
//   * eligibility not proven (pending) → partial credit for the mandatory rules already PROVEN, and the
//     score is capped below the "pursue" band (49); a provider-reported failure (e.g. a label that
//     matches an exclusion) earns no eligibility credit and is capped at 19
//   * a buying trigger counts by its own verification level and its age; an unverified (single
//     source) trigger earns half, and a trigger with no stated date earns the undated share only;
//   * unknown preferred criteria earn nothing (they are not a negative, and not a positive);
//   * provider-reported buyers earn less than verified ones; product fit counts only when a current
//     shared commercial assessment cited evidence for it;
//   * synthetic inputs are carried as `synthetic: true` and the tier says so — never a real result;
//   * there is no "qualified" field, and the text never says so.

import type { CompanyAssessmentD2 } from "./companyAssessment.ts";

export const OPPORTUNITY_SCORE_VERSION = "opportunity-score-d2-1" as const;

/** Points available per component (sum 100). */
export const WEIGHTS = { eligibility: 35, trigger: 25, alignment: 20, buyer: 12, product: 8 } as const;
/** The highest score a company whose eligibility is not proven can reach. */
export const PENDING_CAP = 49;
/** The highest score when a provider reports the company FAILS a rule (e.g. its label matches an exclusion). */
export const PROVIDER_FLAG_CAP = 19;
/** A trigger older than this earns nothing; between, it decays linearly. */
export const TRIGGER_FULL_DAYS = 90, TRIGGER_ZERO_DAYS = 365;

export type OpportunityTier = "pursue" | "consider" | "needs_verification" | "low" | "not_an_opportunity";

export interface OpportunityScore {
  version: typeof OPPORTUNITY_SCORE_VERSION;
  account_id: string;
  score: number | null;
  tier: OpportunityTier;
  synthetic: boolean;
  capped: { at: number; reason: string } | null;
  components: { component: keyof typeof WEIGHTS; points: number; max: number; why: string }[];
  explanation: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const daysBetween = (a: string, b: Date) => (b.getTime() - Date.parse(a)) / 86_400_000;

export function opportunityScore(a: CompanyAssessmentD2, opts: { now: Date; synthetic?: boolean }): OpportunityScore {
  const synthetic = opts.synthetic === true;
  const base = { version: OPPORTUNITY_SCORE_VERSION, account_id: a.account_id, synthetic };
  if (!a.actionable) {
    const why = a.user_decision.state === "rejected" ? "you rejected it" : a.eligibility.excluded_by ? `excluded by "${a.eligibility.excluded_by.label}"`
      : `fails a mandatory rule (${a.eligibility.failed.map((f) => f.label).join(", ")})`;
    return { ...base, score: null, tier: "not_an_opportunity", capped: null, components: [], explanation: `Not an opportunity: ${why}.` };
  }
  const C: OpportunityScore["components"] = [];

  // 1. Eligibility: the mandatory rules.
  const el = a.eligibility;
  C.push(el.status === "eligible"
    ? { component: "eligibility", points: WEIGHTS.eligibility, max: WEIGHTS.eligibility, why: "meets every mandatory rule on stored evidence" }
    : el.basis === "provider_reported"
    ? { component: "eligibility", points: 0, max: WEIGHTS.eligibility, why: `a provider reports it fails a rule: ${el.pending_on.filter((p) => /provider/.test(p.reason)).map((p) => p.label).join(", ")}` }
    : (() => {
      // Partial credit for mandatory rules already PROVEN; the pending cap still applies.
      const n = el.passed.length + el.pending_on.length;
      return { component: "eligibility" as const, points: n ? r1(WEIGHTS.eligibility * el.passed.length / n) : 0, max: WEIGHTS.eligibility,
        why: `${el.passed.length} of ${n} mandatory rules proven; not proven: ${el.pending_on.map((p) => p.label).join(", ") || "pending"}` };
    })());

  // 2. Buying trigger: the best signal, by verification and age.
  let best = 0, bestWhy = "no buying trigger found";
  for (const s of a.buying_trigger.signals) {
    const strength = s.verification === "verified" || s.verification === "corroborated" ? 1 : 0.5;
    let age = 0.5, ageWhy = "no source-stated date, half credit";
    if (s.event_date && (s.date_basis === "source_reported" || s.date_basis === "published")) {
      const d = daysBetween(s.event_date, opts.now);
      age = d <= TRIGGER_FULL_DAYS ? 1 : d >= TRIGGER_ZERO_DAYS ? 0 : 1 - (d - TRIGGER_FULL_DAYS) / (TRIGGER_ZERO_DAYS - TRIGGER_FULL_DAYS);
      ageWhy = `${Math.max(0, Math.round(d))} days old`;
    }
    const pts = WEIGHTS.trigger * strength * age;
    if (pts > best) { best = pts; bestWhy = `${s.kind} (${s.verification}${strength < 1 ? ", half credit until corroborated" : ""}; ${ageWhy})`; }
  }
  C.push({ component: "trigger", points: r1(best), max: WEIGHTS.trigger, why: bestWhy });

  // 3. Preferred alignment: aligned share of the preferred criteria; unknowns earn nothing.
  const al = a.alignment.summary, n = al.aligned + al.deviation + al.unknown;
  C.push({ component: "alignment", points: n ? r1(WEIGHTS.alignment * al.aligned / n) : 0, max: WEIGHTS.alignment,
    why: n ? `${al.aligned} of ${n} preferred criteria aligned (${al.deviation} outside, ${al.unknown} unknown — unknown is not a negative)` : "no preferred criteria" });

  // 4. Buyer fit.
  const bf = a.buyer_fit.status;
  C.push({ component: "buyer", points: bf === "verified" ? WEIGHTS.buyer : bf === "reported_unverified" ? WEIGHTS.buyer / 2 : 0, max: WEIGHTS.buyer,
    why: bf === "verified" ? "a verified decision-maker matches a persona" : bf === "reported_unverified" ? "a persona match reported by a provider, not verified" : "no matching decision-maker found" });

  // 5. Product fit.
  C.push({ component: "product", points: a.product_fit.status === "assessed" ? WEIGHTS.product : 0, max: WEIGHTS.product,
    why: a.product_fit.status === "assessed" ? "assessed with cited evidence" : `not assessed (${a.product_fit.reason})` });

  const raw = r1(C.reduce((s, c) => s + c.points, 0));
  const pending = el.status !== "eligible";
  const flagged = pending && el.basis === "provider_reported";
  const cap = flagged ? PROVIDER_FLAG_CAP : PENDING_CAP;
  const score = pending ? Math.min(raw, cap) : raw;
  const capped = pending && raw > cap ? { at: cap, reason: flagged ? "a provider reports it fails a rule (not proven)" : "eligibility is not proven" } : null;
  const tier: OpportunityTier = pending ? "needs_verification" : score >= 70 ? "pursue" : score >= 50 ? "consider" : "low";
  const label = { pursue: "Pursue", consider: "Consider", needs_verification: "Needs verification", low: "Low priority", not_an_opportunity: "Not an opportunity" }[tier];
  return {
    ...base, score, tier, capped, components: C,
    explanation: `${synthetic ? "[SYNTHETIC TEST DATA] " : ""}${label}: ${score}/100 — ${C.map((c) => `${c.component} ${c.points}/${c.max} (${c.why})`).join("; ")}${capped ? `; capped at ${capped.at} because ${capped.reason}` : ""}.`,
  };
}

/** Rank assessed companies: scored ones by score (ties by name), unscored last; deterministic. */
export function rankOpportunities(xs: readonly { name: string; score: OpportunityScore }[]): { name: string; score: OpportunityScore }[] {
  return [...xs].sort((p, q) => (q.score.score ?? -1) - (p.score.score ?? -1) || p.name.localeCompare(q.name));
}
