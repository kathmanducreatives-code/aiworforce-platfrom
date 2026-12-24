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
// PURE, deterministic, no I/O.

import { ancestors, industryFamilies, placesIn, type TriggerType } from "./concepts.ts";

export const LEARNING_THRESHOLDS = { MIN_DECISIONS: 4, MIN_SUBJECTS: 3, MIN_AGREEMENT: 0.8, WINDOW_DAYS: 120 } as const;

export type DecisionOutcome = "accepted" | "rejected";
/** Reasons that describe the record, not the market: never evidence about a feature. */
export const RECORD_REASONS = ["duplicate", "bad_data", "wrong_contact", "already_customer", "already_contacted", "test"] as const;

export interface DecisionEvent {
  id: string;
  subject_kind: "lead" | "account" | "signal" | "recommendation";
  subject_ref: string;
  outcome: DecisionOutcome;
  reason_code?: string | null;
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
  value: { feature: Feature; key: string; direction: "prefer" | "deprioritize"; label: string };
  rationale: string;
  evidence: Array<{ source_ref: string; observed_at: string; excerpt: string }>;
  source_type: "agent_suggestion";
  confidence: "high" | "medium";
  dedupe_key: string;
}
export interface ScopeQuestion { feature: Feature; key: string; label: string; accepted: number; subjects: number; question: string; evidence_refs: string[] }

export type Feature = "industry_family" | "place" | "size_band" | "trigger" | "persona";
const SIZE_BANDS: Array<[string, number, number | null]> = [["1-10", 1, 10], ["11-50", 11, 50], ["51-200", 51, 200], ["201-1000", 201, 1000], ["1001+", 1001, null]];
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

function featuresOf(e: DecisionEvent): Array<{ feature: Feature; key: string; label: string }> {
  const out: Array<{ feature: Feature; key: string; label: string }> = [];
  for (const f of industryFamilies(e.features.industry)) out.push({ feature: "industry_family", key: f, label: f.replace(/_/g, " ") });
  const places = placesIn(e.features.location);
  // The most specific recognised place only: a Kansas decision is not evidence about North America.
  if (places[0]) out.push({ feature: "place", key: places[0], label: places[0] });
  const n = e.features.employee_count;
  if (typeof n === "number" && n > 0) { const b = SIZE_BANDS.find(([, lo, hi]) => n >= lo && (hi === null || n <= hi)); if (b) out.push({ feature: "size_band", key: b[0], label: `${b[0]} employees` }); }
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
  /** Why each candidate pattern was NOT proposed (for diagnostics and tests). */
  held: Array<{ feature: Feature; key: string; reason: string }>;
  ignored_record_reasons: number;
}

export function learnFromDecisions(
  events: ReadonlyArray<DecisionEvent>,
  scope: BrainScope,
  opts: { now?: Date; rejected_dedupe_keys?: ReadonlySet<string>; thresholds?: Partial<typeof LEARNING_THRESHOLDS> } = {},
): LearningResult {
  const T = { ...LEARNING_THRESHOLDS, ...opts.thresholds };
  const now = opts.now ?? new Date();
  const since = now.getTime() - T.WINDOW_DAYS * 86_400_000;
  const res: LearningResult = { proposals: [], scope_questions: [], held: [], ignored_record_reasons: 0 };

  // Latest decision per subject wins (a person who changed their mind counts once, as they ended).
  const latest = new Map<string, DecisionEvent>();
  for (const e of events) {
    const t = Date.parse(e.decided_at);
    if (!Number.isFinite(t) || t < since || t > now.getTime() + 60_000) continue;
    if (e.reason_code && (RECORD_REASONS as readonly string[]).includes(e.reason_code)) { res.ignored_record_reasons++; continue; }
    const k = `${e.subject_kind}:${e.subject_ref}`;
    const prev = latest.get(k);
    if (!prev || Date.parse(prev.decided_at) < t) latest.set(k, e);
  }

  type Agg = { feature: Feature; key: string; label: string; acc: DecisionEvent[]; rej: DecisionEvent[] };
  const agg = new Map<string, Agg>();
  for (const e of latest.values()) {
    for (const f of featuresOf(e)) {
      const id = `${f.feature}:${f.key}`;
      const a = agg.get(id) ?? { ...f, acc: [], rej: [] };
      (e.outcome === "accepted" ? a.acc : a.rej).push(e);
      agg.set(id, a);
    }
  }

  for (const a of [...agg.values()].sort((x, y) => `${x.feature}:${x.key}`.localeCompare(`${y.feature}:${y.key}`))) {
    const total = a.acc.length + a.rej.length;
    const major = a.acc.length >= a.rej.length ? "prefer" : "deprioritize";
    const agreeing = major === "prefer" ? a.acc : a.rej;
    const subjects = new Set(agreeing.map((e) => `${e.subject_kind}:${e.subject_ref}`)).size;
    const agreement = agreeing.length / total;
    const hold = (reason: string) => res.held.push({ feature: a.feature, key: a.key, reason });
    if (agreeing.length < T.MIN_DECISIONS) { hold(`only ${agreeing.length} agreeing decisions (need ${T.MIN_DECISIONS})`); continue; }
    if (subjects < T.MIN_SUBJECTS) { hold(`only ${subjects} distinct records (need ${T.MIN_SUBJECTS})`); continue; }
    if (agreement < T.MIN_AGREEMENT) { hold(`mixed: ${Math.round(agreement * 100)}% agree (need ${Math.round(T.MIN_AGREEMENT * 100)}%)`); continue; }

    if (major === "prefer" && outsideScope(a.feature, a.key, scope)) {
      res.scope_questions.push({
        feature: a.feature, key: a.key, label: a.label, accepted: a.acc.length, subjects,
        question: `You accepted ${a.acc.length} ${a.label} records, which sit outside your Company Brain's target. Should ${a.label} become part of who you sell to?`,
        evidence_refs: a.acc.map((e) => e.id).sort(),
      });
      continue;
    }
    if (major === "prefer" && alreadyStated(a.feature, a.key, scope)) { hold("already stated in the Company Brain"); continue; }

    const fact_key = `learned.${a.feature}.${slug(a.key)}`;
    const dedupe_key = `${fact_key}:${major}`;
    if (opts.rejected_dedupe_keys?.has(dedupe_key)) { hold("a person already rejected this proposal"); continue; }
    const verb = major === "prefer" ? "accepted" : "rejected";
    res.proposals.push({
      kind: "preference", category: "learned_ranking", fact_key, scope: "workspace", value_type: "object",
      value: { feature: a.feature, key: a.key, direction: major, label: a.label },
      rationale: `Across ${subjects} different records in the last ${T.WINDOW_DAYS} days you ${verb} ${agreeing.length} of ${total} ${a.label} records. ` +
        (major === "prefer" ? "Rank them higher? This changes ordering only; it never adds or removes anyone." : "Rank them lower? This changes ordering only; nothing is excluded."),
      evidence: agreeing.slice().sort((x, y) => x.decided_at.localeCompare(y.decided_at)).slice(-10)
        .map((e) => ({ source_ref: `decision:${e.id}`, observed_at: e.decided_at, excerpt: `${e.outcome} ${e.subject_kind} ${e.subject_ref}${e.reason_code ? ` (${e.reason_code})` : ""}` })),
      source_type: "agent_suggestion", confidence: agreement >= 0.95 && agreeing.length >= 2 * T.MIN_DECISIONS ? "high" : "medium", dedupe_key,
    });
  }
  return res;
}
