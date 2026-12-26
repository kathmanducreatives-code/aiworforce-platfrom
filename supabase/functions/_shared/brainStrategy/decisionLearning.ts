// COMPANY BRAIN · STRATEGIC INTELLIGENCE — learning from user decisions (proposal; NOT wired).
//
// TODAY a decision is a one-record memory: `decision` items scoped to a lead / account / signal /
// recommendation with outcome "rejected" (brainMemoryModel.decidedAgainst). Agents use them only to
// hide THAT record again. Ten rejected logistics companies teach the Brain nothing about logistics.
//
// THIS MODULE looks across decisions for consistent PATTERNS on one feature (an industry family, a
// place, a size band, a trigger type, a persona) and turns a pattern into a PROPOSAL in the exact
// shape `company-brain-submit-proposal` already validates (brainMemoryModel.ProposalInput). It never
// writes, and nothing it returns is knowledge until a person approves it on the Company Brain page.
//
// RULES (each one is tested):
//   1. Evidence threshold. A pattern needs ≥ MIN_DECISIONS decisions about ≥ MIN_SUBJECTS distinct
//      records, ≥ MIN_AGREEMENT of them agreeing, inside WINDOW_DAYS. One annoyed afternoon is not a
//      preference.
//   2. A proposal only RANKS. Learned items are `preference` / category `learned_ranking`, which the
//      precedence model treats as Brain preference (ranks only, never filters). Exclusions are NOT
//      proposed from behaviour: an exclusion is a hard policy and stays a human act.
//   3. No broadening. A positive pattern on something OUTSIDE the Brain's hard scope (an industry
//      family the Brain excludes, a geography outside its targets) is never a proposal: it is
//      returned as a `scope_question` for a person, because only the user may widen who they sell to.
//   4. Reasons beat counts. A rejection whose reason is about the RECORD (wrong contact, duplicate,
//      bad data) is not evidence about the feature, and is ignored.
//   5. Already known = no proposal. A pattern the Brain already states, or that a person rejected
//      as a proposal before (dedupe_key), is not proposed again.
//
// F1 · EVIDENCE-AWARE (2026-12-25). A count is not a reason. Five rejected software companies in
// Austin with 40 employees say nothing about WHICH of those mattered. So:
//   6. Stated beats inferred. A reason the person gave (FEEDBACK_REASONS, optional) is evidence about
//      THAT feature only, and an explained decision is never counted for any other feature.
//   7. Inferred needs contrast. From decisions WITHOUT a reason, a pattern must (a) differ from the
//      team's usual rate by MIN_LIFT, (b) have opposite-outcome decisions to compare with, and
//      (c) if it always travels with other features, be ISOLATED from them (it holds where they are
//      absent, and they do not hold where it is absent).
//   8. Ambiguity is a question. Features that cannot be told apart become ONE question to the team
//      ("which mattered?"), whose answer is recorded as stated feedback on exactly those decisions.
//   9. Learned items are reviewed. An approved learned ranking is flagged when newer decisions
//      disagree, and after REVIEW_AFTER_DAYS. Only a person retracts it.
// PURE, deterministic, no I/O.

import { ancestors, industryFamilies, placesIn, type TriggerType } from "./concepts.ts";

export const LEARNING_THRESHOLDS = { MIN_DECISIONS: 4, MIN_SUBJECTS: 3, MIN_AGREEMENT: 0.8, WINDOW_DAYS: 120 } as const;

export const EVIDENCE_RULES = {
  STATED_MIN_DECISIONS: 3, STATED_MIN_SUBJECTS: 2,
  MIN_LIFT: 1.5, MIN_CONTRAST: 2, CLUSTER_OVERLAP: 0.8, MIN_ISOLATING: 2, ISOLATION_MARGIN: 0.1,
  REVIEW_AFTER_DAYS: 90, REVERSAL_MIN_DECISIONS: 4, REVERSAL_MAX_AGREEMENT: 0.6,
} as const;

export type DecisionOutcome = "accepted" | "rejected";
export type Direction = "prefer" | "deprioritize";
/** Reasons that describe the record, not the market: never evidence about a feature. */
export const RECORD_REASONS = ["duplicate", "bad_data", "wrong_contact", "already_customer", "already_contacted", "test"] as const;

/**
 * The closed list of optional reasons a person can give. `feature` = what the reason is evidence
 * about (null: it explains the decision but is about no ranking feature). `outcome` = the decision it
 * can explain. Mirrored by the CHECK in held migration 20261225120000_brain_decision_feedback.sql.
 */
export const FEEDBACK_REASONS = {
  wrong_industry: { feature: "industry_family", direction: "deprioritize", outcome: "rejected", label: "Wrong industry" },
  right_industry: { feature: "industry_family", direction: "prefer", outcome: "accepted", label: "Right industry" },
  wrong_location: { feature: "place", direction: "deprioritize", outcome: "rejected", label: "Wrong location" },
  right_location: { feature: "place", direction: "prefer", outcome: "accepted", label: "Right location" },
  too_small: { feature: "size_band", direction: "deprioritize", outcome: "rejected", label: "Too small" },
  too_large: { feature: "size_band", direction: "deprioritize", outcome: "rejected", label: "Too large" },
  wrong_size: { feature: "size_band", direction: "deprioritize", outcome: "rejected", label: "Wrong size" },
  right_size: { feature: "size_band", direction: "prefer", outcome: "accepted", label: "Right size" },
  wrong_trigger: { feature: "trigger", direction: "deprioritize", outcome: "rejected", label: "That event doesn't matter to us" },
  strong_trigger: { feature: "trigger", direction: "prefer", outcome: "accepted", label: "Strong buying trigger" },
  wrong_buyer: { feature: "persona", direction: "deprioritize", outcome: "rejected", label: "Wrong buyer" },
  right_buyer: { feature: "persona", direction: "prefer", outcome: "accepted", label: "Right buyer" },
  no_trigger: { feature: null, direction: null, outcome: "rejected", label: "No reason to buy now" },
  stale_trigger: { feature: null, direction: null, outcome: "rejected", label: "The trigger is too old" },
  poor_product_fit: { feature: null, direction: null, outcome: "rejected", label: "Poor fit for our product" },
  strong_product_fit: { feature: null, direction: null, outcome: "accepted", label: "Strong fit for our product" },
  not_now: { feature: null, direction: null, outcome: "rejected", label: "Not now" },
  other: { feature: null, direction: null, outcome: "either", label: "Something else" },
} as const satisfies Record<string, { feature: Feature | null; direction: Direction | null; outcome: DecisionOutcome | "either"; label: string }>;
export type FeedbackReason = keyof typeof FEEDBACK_REASONS;
export type RecordReason = typeof RECORD_REASONS[number];
export const ALL_REASONS: readonly string[] = [...Object.keys(FEEDBACK_REASONS), ...RECORD_REASONS];
export const MAX_REASONS = 4;

/** Can this reason explain a decision with this outcome? (Record reasons explain either.) */
export function reasonFitsOutcome(reason: string, outcome: DecisionOutcome): boolean {
  if ((RECORD_REASONS as readonly string[]).includes(reason)) return true;
  const r = (FEEDBACK_REASONS as Record<string, { outcome: string }>)[reason];
  return !!r && (r.outcome === "either" || r.outcome === outcome);
}

/** The reason a person's answer to "which mattered?" records for that feature and direction. */
export function reasonForAnswer(feature: Feature, direction: Direction): FeedbackReason {
  const m: Record<Feature, [FeedbackReason, FeedbackReason]> = {
    industry_family: ["right_industry", "wrong_industry"], place: ["right_location", "wrong_location"],
    size_band: ["right_size", "wrong_size"], trigger: ["strong_trigger", "wrong_trigger"], persona: ["right_buyer", "wrong_buyer"],
  };
  return m[feature][direction === "prefer" ? 0 : 1];
}

export interface DecisionEvent {
  id: string;
  subject_kind: "lead" | "account" | "signal" | "recommendation";
  subject_ref: string;
  outcome: DecisionOutcome;
  reason_code?: string | null;
  /** The latest structured feedback on this decision (brain_decision_feedback), if any. */
  reasons?: string[] | null;
  decided_at: string;
  decided_by: string;
  /** The features of the record at decision time (what the person saw). */
  features: { industry?: string | null; location?: string | null; employee_count?: number | null; trigger?: TriggerType | null; persona?: string | null };
}

export interface BrainScope {
  industries: string[];
  excluded_industries: string[];
  geography: string[];
  size: { min: number | null; max: number | null };
  personas: string[];
}

export interface LearnedProposal {
  kind: "preference";
  category: "learned_ranking";
  fact_key: string;
  scope: "workspace";
  value_type: "object";
  /** basis: "stated" = the team gave this reason; "inferred" = a pattern that survived the contrast tests. */
  value: { feature: Feature; key: string; direction: Direction; label: string; basis: "stated" | "inferred" };
  rationale: string;
  evidence: Array<{ source_ref: string; observed_at: string; excerpt: string }>;
  source_type: "agent_suggestion";
  confidence: "high" | "medium";
  dedupe_key: string;
}
export interface ScopeQuestion { feature: Feature; key: string; label: string; accepted: number; subjects: number; question: string; evidence_refs: string[]; basis: "stated" | "inferred" }

/** Features that cannot be told apart: the team is asked which mattered. Never a proposal. */
export interface LearningQuestion {
  question_key: string;
  direction: Direction;
  options: Array<{ feature: Feature; key: string; label: string }>;
  decisions: number;
  question: string;
  /** The decisions an answer is recorded on (server side only; never sent to the browser). */
  decision_ids: string[];
}

export type Feature = "industry_family" | "place" | "size_band" | "trigger" | "persona";
const SIZE_BANDS: Array<[string, number, number | null]> = [["1-10", 1, 10], ["11-50", 11, 50], ["51-200", 51, 200], ["201-1000", 201, 1000], ["1001+", 1001, null]];
/** The size band a headcount falls in ("11-50"), as learning keys it; null when the size is unknown. */
export function sizeBandOf(n: number | null | undefined): string | null {
  return typeof n === "number" && n > 0 ? SIZE_BANDS.find(([, lo, hi]) => n >= lo && (hi === null || n <= hi))?.[0] ?? null : null;
}
const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 60);
const personaKey = (t: string) => {
  const x = t.toLowerCase();
  for (const [k, re] of [["ceo_founder", /\b(ceo|founder|owner|president|managing director)\b/], ["operations", /\b(coo|operations|ops|plant manager|facilit)/],
    ["finance", /\b(cfo|finance|controller|accounting)\b/], ["sales", /\b(cro|sales|revenue|business development)\b/], ["marketing", /\b(cmo|marketing|growth|demand gen)\b/],
    ["technology", /\b(cto|cio|it |engineering|technology|it$)/], ["hr", /\b(chro|hr|people|talent|human resources)\b/], ["procurement", /\b(procurement|purchasing|buyer|sourcing)\b/]] as const) {
    if (re.test(x)) return k;
  }
  return null;
};

/** The features of one decision as learning sees them (exported for question answers). */
export function featuresOf(e: DecisionEvent): Array<{ feature: Feature; key: string; label: string }> {
  const out: Array<{ feature: Feature; key: string; label: string }> = [];
  for (const f of industryFamilies(e.features.industry)) out.push({ feature: "industry_family", key: f, label: f.replace(/_/g, " ") });
  const places = placesIn(e.features.location);
  // The most specific recognised place only: a Kansas decision is not evidence about North America.
  if (places[0]) out.push({ feature: "place", key: places[0], label: places[0] });
  const band = sizeBandOf(e.features.employee_count);
  if (band) out.push({ feature: "size_band", key: band, label: `${band} employees` });
  if (e.features.trigger) out.push({ feature: "trigger", key: e.features.trigger, label: e.features.trigger.replace(/_/g, " ") });
  const p = e.features.persona ? personaKey(e.features.persona) : null;
  if (p) out.push({ feature: "persona", key: p, label: p.replace(/_/g, " ") });
  return out;
}

/** Would PREFERRING this feature widen the Brain's hard scope? (Only "outside" counts; unknown never does.) */
function outsideScope(feature: Feature, key: string, scope: BrainScope): boolean {
  if (feature === "industry_family") {
    if (scope.excluded_industries.some((x) => industryFamilies(x).includes(key))) return true;
    const targets = scope.industries.flatMap((x) => industryFamilies(x));
    return targets.length > 0 && !targets.includes(key);
  }
  if (feature === "place") {
    const targets = scope.geography.flatMap((g) => placesIn(g));
    if (!targets.length) return false;
    const up = ancestors(key);
    return !targets.some((t) => up.includes(t) || ancestors(t).includes(key));
  }
  if (feature === "size_band") {
    const b = SIZE_BANDS.find(([k]) => k === key)!;
    if (scope.size.max != null && b[1] > scope.size.max) return true;
    if (scope.size.min != null && b[2] != null && b[2] < scope.size.min) return true;
  }
  return false;
}

/** Is this already what the Brain says (so a "prefer" proposal adds nothing)? */
function alreadyStated(feature: Feature, key: string, scope: BrainScope): boolean {
  if (feature === "industry_family") return scope.industries.some((x) => industryFamilies(x).length === 1 && industryFamilies(x)[0] === key);
  if (feature === "place") return scope.geography.some((g) => placesIn(g)[0] === key);
  if (feature === "persona") return scope.personas.some((p) => personaKey(p) === key);
  return false;
}

export interface LearningResult {
  proposals: LearnedProposal[];
  scope_questions: ScopeQuestion[];
  /** F1: ambiguous patterns, asked rather than guessed. */
  questions: LearningQuestion[];
  /** Why each candidate pattern was NOT proposed (for diagnostics and tests). */
  held: Array<{ feature: Feature; key: string; reason: string }>;
  ignored_record_reasons: number;
  /** Decisions a person explained / did not explain (only unexplained ones feed inference). */
  explained: number;
  unexplained: number;
  /** How often each reason was given (what the team told us, including reasons about no feature). */
  explanations: Record<string, number>;
  /** Share of unexplained decisions that were rejections (the baseline inferred patterns must beat). */
  baseline_rejection_rate: number | null;
  /** A stated reason about a feature the record had no value for (e.g. "too small", size unknown). */
  stated_without_value: number;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const subjectOf = (e: DecisionEvent) => `${e.subject_kind}:${e.subject_ref}`;
const matches = (e: DecisionEvent, d: Direction) => e.outcome === (d === "prefer" ? "accepted" : "rejected");
const hasValue = (e: DecisionEvent, f: Feature, key: string) => featuresOf(e).some((x) => x.feature === f && x.key === key);
/** The feature is KNOWN on this record and is something else (unknown is never "different"). */
const knownOther = (e: DecisionEvent, f: Feature, key: string) => { const fs = featuresOf(e).filter((x) => x.feature === f); return fs.length > 0 && !fs.some((x) => x.key === key); };
export function reasonsOf(e: DecisionEvent): string[] {
  return [...new Set([...(e.reasons ?? []), e.reason_code ?? ""].map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
}
function disclose(events: ReadonlyArray<DecisionEvent>): string {
  const deciders = new Set(events.map((e) => e.decided_by)).size;
  return " Based only on records Agentory showed you." + (deciders === 1 ? " All of these decisions came from one person." : "");
}

export function learnFromDecisions(
  events: ReadonlyArray<DecisionEvent>,
  scope: BrainScope,
  opts: { now?: Date; rejected_dedupe_keys?: ReadonlySet<string>; thresholds?: Partial<typeof LEARNING_THRESHOLDS> } = {},
): LearningResult {
  const T = { ...LEARNING_THRESHOLDS, ...opts.thresholds };
  const E = EVIDENCE_RULES;
  const now = opts.now ?? new Date();
  const since = now.getTime() - T.WINDOW_DAYS * 86_400_000;
  const res: LearningResult = {
    proposals: [], scope_questions: [], questions: [], held: [], ignored_record_reasons: 0,
    explained: 0, unexplained: 0, explanations: {}, baseline_rejection_rate: null, stated_without_value: 0,
  };

  // Latest decision per subject wins (a person who changed their mind counts once, as they ended).
  const latest = new Map<string, DecisionEvent>();
  for (const e of events) {
    const t = Date.parse(e.decided_at);
    if (!Number.isFinite(t) || t < since || t > now.getTime() + 60_000) continue;
    const prev = latest.get(subjectOf(e));
    if (!prev || Date.parse(prev.decided_at) < t) latest.set(subjectOf(e), e);
  }
  const considered: DecisionEvent[] = [], explained: DecisionEvent[] = [], unexplained: DecisionEvent[] = [];
  for (const e of latest.values()) {
    const rs = reasonsOf(e);
    if (rs.some((r) => (RECORD_REASONS as readonly string[]).includes(r))) { res.ignored_record_reasons++; continue; }
    considered.push(e);
    (rs.length ? explained : unexplained).push(e);
  }
  res.explained = explained.length; res.unexplained = unexplained.length;
  const rejectedKey = (k: string) => opts.rejected_dedupe_keys?.has(k) === true;
  const factKey = (f: Feature, key: string) => `learned.${f}.${slug(key)}`;

  // ── 1. STATED: what the team told us, attributed to exactly the feature the reason names.
  type StatedAgg = { feature: Feature; key: string; label: string; direction: Direction; events: DecisionEvent[]; reasons: Set<string> };
  const stated = new Map<string, StatedAgg>();
  for (const e of explained) {
    const feats = featuresOf(e);
    for (const r of reasonsOf(e)) {
      res.explanations[r] = (res.explanations[r] ?? 0) + 1;
      const rule = (FEEDBACK_REASONS as Record<string, { feature: Feature | null; direction: Direction | null }>)[r];
      if (!rule || !rule.feature || !rule.direction || !reasonFitsOutcome(r, e.outcome)) continue; // explains, teaches no feature
      const fs = feats.filter((f) => f.feature === rule.feature);
      if (!fs.length) { res.stated_without_value++; continue; }
      for (const f of fs) {
        const id = `${f.feature}:${f.key}:${rule.direction}`;
        const a = stated.get(id) ?? { ...f, direction: rule.direction, events: [], reasons: new Set<string>() };
        if (!a.events.includes(e)) a.events.push(e);
        a.reasons.add(r);
        stated.set(id, a);
      }
    }
  }
  const statedDirections = new Map<string, Map<Direction, number>>();
  for (const a of stated.values()) {
    const m = statedDirections.get(`${a.feature}:${a.key}`) ?? new Map<Direction, number>();
    m.set(a.direction, a.events.length); statedDirections.set(`${a.feature}:${a.key}`, m);
  }
  const proposedStated = new Set<string>();
  for (const a of [...stated.values()].sort((x, y) => `${x.feature}:${x.key}:${x.direction}`.localeCompare(`${y.feature}:${y.key}:${y.direction}`))) {
    const hold = (reason: string) => res.held.push({ feature: a.feature, key: a.key, reason });
    const n = a.events.length, subjects = new Set(a.events.map(subjectOf)).size;
    if (n < E.STATED_MIN_DECISIONS || subjects < E.STATED_MIN_SUBJECTS) { hold(`the team gave this reason on only ${n} decision(s) (need ${E.STATED_MIN_DECISIONS})`); continue; }
    const opposite = considered.filter((e) => hasValue(e, a.feature, a.key) && !matches(e, a.direction)).length;
    if (opposite >= n) { hold(`your decisions disagree: ${opposite} ${a.direction === "prefer" ? "rejected" : "accepted"} ${a.label} records against ${n} with this reason`); continue; }
    if (a.direction === "prefer" && outsideScope(a.feature, a.key, scope)) {
      res.scope_questions.push({ feature: a.feature, key: a.key, label: a.label, accepted: n, subjects, basis: "stated",
        question: `You said ${n} ${a.label} records were a good fit, but ${a.label} sits outside your Company Brain's target. Should ${a.label} become part of who you sell to?`,
        evidence_refs: a.events.map((e) => e.id).sort() });
      continue;
    }
    if (a.direction === "prefer" && alreadyStated(a.feature, a.key, scope)) { hold("already stated in the Company Brain"); continue; }
    const fact_key = factKey(a.feature, a.key), dedupe_key = `${fact_key}:${a.direction}`;
    if (rejectedKey(dedupe_key)) { hold("a person already rejected this proposal"); continue; }
    const reasonText = [...a.reasons].map((r) => `"${(FEEDBACK_REASONS as Record<string, { label: string }>)[r].label.toLowerCase()}"`).join(", ");
    const deciders = new Set(a.events.map((e) => e.decided_by)).size;
    proposedStated.add(`${a.feature}:${a.key}:${a.direction}`);
    res.proposals.push({
      kind: "preference", category: "learned_ranking", fact_key, scope: "workspace", value_type: "object",
      value: { feature: a.feature, key: a.key, direction: a.direction, label: a.label, basis: "stated" },
      rationale: `You told us on ${n} decisions (${reasonText}) about ${a.label} records in the last ${T.WINDOW_DAYS} days. ` +
        (a.direction === "prefer" ? "Rank them higher? This changes ordering only; it never adds or removes anyone." : "Rank them lower? This changes ordering only; nothing is excluded.") +
        disclose(a.events),
      evidence: evidenceOf(a.events),
      source_type: "agent_suggestion", confidence: deciders >= 2 || n >= 5 ? "high" : "medium", dedupe_key,
    });
  }

  // ── 2. INFERRED: patterns in decisions nobody explained, tested against the baseline.
  if (unexplained.length) {
    const rej = unexplained.filter((e) => e.outcome === "rejected").length;
    const b = rej / unexplained.length;
    res.baseline_rejection_rate = Math.round(b * 1000) / 1000;
    type Agg = { feature: Feature; key: string; label: string; acc: DecisionEvent[]; rej: DecisionEvent[] };
    const agg = new Map<string, Agg>();
    for (const e of unexplained) for (const f of featuresOf(e)) {
      const id = `${f.feature}:${f.key}`;
      const a = agg.get(id) ?? { ...f, acc: [], rej: [] };
      (e.outcome === "accepted" ? a.acc : a.rej).push(e);
      agg.set(id, a);
    }
    type Cand = Agg & { direction: Direction; agreeing: DecisionEvent[]; rate: number; lift: number };
    const cands: Cand[] = [];
    for (const a of [...agg.values()].sort((x, y) => `${x.feature}:${x.key}`.localeCompare(`${y.feature}:${y.key}`))) {
      const total = a.acc.length + a.rej.length;
      const major: Direction = a.acc.length >= a.rej.length ? "prefer" : "deprioritize";
      const agreeing = major === "prefer" ? a.acc : a.rej;
      const subjects = new Set(agreeing.map(subjectOf)).size;
      const agreement = agreeing.length / total;
      const hold = (reason: string) => res.held.push({ feature: a.feature, key: a.key, reason });
      if (agreeing.length < T.MIN_DECISIONS) { hold(`only ${agreeing.length} agreeing decisions (need ${T.MIN_DECISIONS})`); continue; }
      if (subjects < T.MIN_SUBJECTS) { hold(`only ${subjects} distinct records (need ${T.MIN_SUBJECTS})`); continue; }
      if (agreement < T.MIN_AGREEMENT) { hold(`mixed: ${pct(agreement)} agree (need ${pct(T.MIN_AGREEMENT)})`); continue; }
      if (major === "prefer" && outsideScope(a.feature, a.key, scope)) {
        // A question, not a proposal: only the user may widen who they sell to.
        res.scope_questions.push({
          feature: a.feature, key: a.key, label: a.label, accepted: a.acc.length, subjects, basis: "inferred",
          question: `You accepted ${a.acc.length} ${a.label} records, which sit outside your Company Brain's target. Should ${a.label} become part of who you sell to?`,
          evidence_refs: a.acc.map((e) => e.id).sort(),
        });
        continue;
      }
      if (major === "prefer" && alreadyStated(a.feature, a.key, scope)) { hold("already stated in the Company Brain"); continue; }
      if (proposedStated.has(`${a.feature}:${a.key}:${major}`)) { hold("already proposed from what the team told us"); continue; }
      const told = statedDirections.get(`${a.feature}:${a.key}`)?.get(major === "prefer" ? "deprioritize" : "prefer");
      if (told) { hold(`suppressed: the team told us the opposite on ${told} decision(s)`); continue; }
      const contrast = unexplained.filter((e) => !matches(e, major)).length;
      if (contrast < E.MIN_CONTRAST) {
        hold(`no contrast: only ${contrast} recent unexplained decision(s) went the other way (need ${E.MIN_CONTRAST}), so nothing stands out`);
        continue;
      }
      const rate = agreement, base = major === "prefer" ? 1 - b : b;
      const lift = rate / base;
      if (lift < E.MIN_LIFT) {
        hold(`not different from usual: you ${major === "prefer" ? "accepted" : "rejected"} ${pct(rate)} of ${a.label} records and ${pct(base)} of everything`);
        continue;
      }
      cands.push({ ...a, direction: major, agreeing, rate, lift });
    }

    // Features that travel together (overlapping support) form one cluster.
    const parent = cands.map((_, i) => i);
    const find = (i: number): number => parent[i] === i ? i : (parent[i] = find(parent[i]));
    for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
      if (cands[i].direction !== cands[j].direction) continue;
      const si = new Set(cands[i].agreeing.map((e) => e.id));
      const inter = cands[j].agreeing.filter((e) => si.has(e.id)).length;
      if (inter / Math.min(cands[i].agreeing.length, cands[j].agreeing.length) >= E.CLUSTER_OVERLAP) parent[find(j)] = find(i);
    }
    const clusters = new Map<number, Cand[]>();
    cands.forEach((c, i) => clusters.set(find(i), [...(clusters.get(find(i)) ?? []), c]));

    const share = (xs: DecisionEvent[], d: Direction) => xs.length ? xs.filter((e) => matches(e, d)).length / xs.length : 0;
    /** A holds where B is absent, and B does not hold where A is absent. */
    const beats = (A: Cand, B: Cand) => {
      const aNotB = unexplained.filter((e) => hasValue(e, A.feature, A.key) && knownOther(e, B.feature, B.key));
      const bNotA = unexplained.filter((e) => hasValue(e, B.feature, B.key) && knownOther(e, A.feature, A.key));
      const base = A.direction === "prefer" ? 1 - b : b;
      const ok = aNotB.length >= E.MIN_ISOLATING && share(aNotB, A.direction) >= T.MIN_AGREEMENT &&
        bNotA.length >= E.MIN_ISOLATING && share(bNotA, A.direction) <= base + E.ISOLATION_MARGIN;
      const other = bNotA.filter((e) => !matches(e, A.direction)).length;
      return { ok, why: `not ${B.label}: ${B.label} records without ${A.label} were ${A.direction === "prefer" ? "rejected" : "accepted"} ${other} of ${bNotA.length} times` };
    };
    const propose = (c: Cand, ruledOut: string[]) => {
      const fact_key = factKey(c.feature, c.key), dedupe_key = `${fact_key}:${c.direction}`;
      if (rejectedKey(dedupe_key)) { res.held.push({ feature: c.feature, key: c.key, reason: "a person already rejected this proposal" }); return; }
      const verb = c.direction === "prefer" ? "accepted" : "rejected";
      const subjects = new Set(c.agreeing.map(subjectOf)).size, total = c.acc.length + c.rej.length;
      res.proposals.push({
        kind: "preference", category: "learned_ranking", fact_key, scope: "workspace", value_type: "object",
        value: { feature: c.feature, key: c.key, direction: c.direction, label: c.label, basis: "inferred" },
        rationale: `We noticed (nobody gave a reason): across ${subjects} different records in the last ${T.WINDOW_DAYS} days you ${verb} ${c.agreeing.length} of ${total} ${c.label} records, ` +
          `${Math.round(c.lift * 10) / 10}× your usual rate.` + (ruledOut.length ? ` Ruled out: ${ruledOut.join("; ")}.` : "") + " " +
          (c.direction === "prefer" ? "Rank them higher? This changes ordering only; it never adds or removes anyone." : "Rank them lower? This changes ordering only; nothing is excluded.") +
          disclose(c.agreeing),
        evidence: evidenceOf(c.agreeing),
        source_type: "agent_suggestion", confidence: "medium", dedupe_key,
      });
    };
    for (const members of [...clusters.values()]) {
      if (members.length === 1) { propose(members[0], []); continue; }
      const isolated = members.filter((A) => members.every((B) => B === A || beats(A, B).ok));
      if (isolated.length === 1) {
        const A = isolated[0];
        propose(A, members.filter((B) => B !== A).map((B) => beats(A, B).why));
        for (const B of members) if (B !== A) res.held.push({ feature: B.feature, key: B.key, reason: `explained by ${A.label}` });
        continue;
      }
      const options = members.map((m) => ({ feature: m.feature, key: m.key, label: m.label }))
        .sort((x, y) => `${x.feature}:${x.key}`.localeCompare(`${y.feature}:${y.key}`));
      const shared = unexplained.filter((e) => matches(e, members[0].direction) && members.every((m) => hasValue(e, m.feature, m.key)));
      const verb = members[0].direction === "prefer" ? "acceptances" : "rejections";
      res.questions.push({
        question_key: `q:${members[0].direction}:${options.map((o) => `${o.feature}.${slug(o.key)}`).join("+")}`,
        direction: members[0].direction, options, decisions: shared.length,
        question: `These ${shared.length} ${verb} all share ${options.map((o) => o.label).join(", ")}. Which of these mattered?`,
        decision_ids: shared.map((e) => e.id).sort(),
      });
      for (const m of members) res.held.push({ feature: m.feature, key: m.key, reason: "ambiguous: asked the team which feature mattered" });
    }
  }
  return res;
}

function evidenceOf(events: ReadonlyArray<DecisionEvent>): LearnedProposal["evidence"] {
  return events.slice().sort((x, y) => x.decided_at.localeCompare(y.decided_at)).slice(-10).map((e) => {
    const rs = reasonsOf(e);
    return { source_ref: `decision:${e.id}`, observed_at: e.decided_at, excerpt: `${e.outcome} ${e.subject_kind} ${e.subject_ref}${rs.length ? ` (${rs.join(", ")})` : ""}` };
  });
}

// ─────────────────────────────────────────────────────────── 9. review of approved learned items
export interface LearnedItemRef { memory_id: string; feature: string; key: string; direction: Direction; label: string; approved_at: string; basis?: string }
export interface LearnedReview { memory_id: string; label: string; direction: Direction; status: "disagrees" | "due_for_review"; newer_decisions: number; agreeing: number; why: string }

/** Flags approved learned rankings that newer decisions contradict, or that are due a look. Never retracts. */
export function reviewLearned(items: ReadonlyArray<LearnedItemRef>, events: ReadonlyArray<DecisionEvent>, now: Date = new Date()): LearnedReview[] {
  const E = EVIDENCE_RULES;
  const latest = new Map<string, DecisionEvent>();
  for (const e of events) {
    if (reasonsOf(e).some((r) => (RECORD_REASONS as readonly string[]).includes(r))) continue;
    const prev = latest.get(subjectOf(e));
    if (!prev || prev.decided_at < e.decided_at) latest.set(subjectOf(e), e);
  }
  const out: LearnedReview[] = [];
  for (const it of [...items].sort((a, b) => a.memory_id.localeCompare(b.memory_id))) {
    const at = Date.parse(it.approved_at);
    if (!Number.isFinite(at)) continue;
    const newer = [...latest.values()].filter((e) => Date.parse(e.decided_at) > at && hasValue(e, it.feature as Feature, it.key));
    const agreeing = newer.filter((e) => matches(e, it.direction)).length;
    if (newer.length >= E.REVERSAL_MIN_DECISIONS && agreeing / newer.length < E.REVERSAL_MAX_AGREEMENT) {
      out.push({ memory_id: it.memory_id, label: it.label, direction: it.direction, status: "disagrees", newer_decisions: newer.length, agreeing,
        why: `Recent decisions disagree with this learned ranking: since it was approved, ${agreeing} of ${newer.length} ${it.label} decisions went its way.` });
    } else if (now.getTime() - at > E.REVIEW_AFTER_DAYS * 86_400_000) {
      out.push({ memory_id: it.memory_id, label: it.label, direction: it.direction, status: "due_for_review", newer_decisions: newer.length, agreeing,
        why: `Approved more than ${E.REVIEW_AFTER_DAYS} days ago: still right?` });
    }
  }
  return out;
}
