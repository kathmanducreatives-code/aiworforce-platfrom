// ORION RECOMMENDATION CARDS: why a company matters, why now, and what to do next. PURE.
//
// ORION's business answer shape (orionEvidenceContext.ts) already ASKED the model for "why it
// matters" and a "recommended action", but nothing produced them from stored records and nothing
// checked them, so a recommendation could say "strong fit, reach out now" with no goal, no trigger
// and no approval behind it. This module builds them deterministically, one card per company in the
// ranked-list table (orionRankedList.ts), keeping that table's order and its rules:
//
//   why it matters  ATLAS's stored eligibility verdict (never a new score), plus the Company Brain
//                   GOALS (profile goals + approved goal / sales-priority memory) it serves by the
//                   shared contract (brainStrategy/goalMatch.ts): the goal's market and a current
//                   buying trigger. Without a parsed strategy, a shared word is shown as exactly
//                   that ("shares: manufacturing"), never as proof. A Company
//                   Brain exclusion that matches makes the company not recommendable.
//   why now         the LISA buying trigger behind the lead (hand-off signal id first, then a signal
//                   about the same company), with its date, date basis and age: recent ≤ 30 days,
//                   this quarter ≤ 90, older is NOT a current trigger. A signal with no event date
//                   is "at least N days old" (its observation date), never younger.
//   next action     decided from those facts, with the department, whether it needs the user's
//                   approval and whether it spends money. Nothing here runs it. Contact and outreach
//                   stay off: the furthest step is a draft for review.
//
// `checkRecommendationAnswer` checks a reply against the cards; `renderRecommendations` is the
// deterministic text used when a reply still fails. No I/O, no model, no spend.

import type { EvidenceItem } from "./evidence/model.ts";
import { workspaceFact, type GroundedFact } from "./groundedFacts.ts";
import { placeOf, ruledOutByAtlas } from "./companyBrainAgentViews.ts";
import { compareRows, excludeRows, maybeText, settleText, withApprovals, withDimensions, approvedText, recommendable as recommendableRows, type LeadRow, type LeadTable } from "./orionRankedList.ts";
import { personaFor } from "./commercial/companyAssessment.ts";
import type { OrionAssessmentView } from "./orionAssessmentReadModel.ts";
import { dimensionsText, levelText, opportunityDimensions, type OpportunityDimensions } from "./opportunityDimensions.ts";
import { COMPANY_RECORD_ACTOR } from "./leadPipeline/canonical.ts";
import { DM_HARD_CAPS } from "./commercial/accountDecisionMakers.ts";
import { shadowGoalRecord, summarizeShadow, type GoalShadowRecord, type ShadowSummary } from "./brainStrategy/shadow.ts";
import type { BrainStrategy } from "./brainStrategy/strategy.ts";
import { commercialRelevance, type RelevanceSubject } from "./brainStrategy/commercialRelevance.ts";
import { daysLeft } from "./brainStrategy/goalModel.ts";
import { industryFamilies, placesIn, TRIGGER_TYPES, triggerTypesIn, type TriggerType } from "./brainStrategy/concepts.ts";
import type { GoalLevel } from "./brainStrategy/goalMatch.ts";

export const ORION_RECOMMENDATIONS_VERSION = "orion-recommendations-v3" as const;

const DAY = 86_400_000;
export const TRIGGER_RECENT_DAYS = 30;
export const TRIGGER_CURRENT_DAYS = 90;

export interface BrainGoal { text: string; source: string }
export interface GoalLink { goal: string; source: string; shared: string[] }

/** `undated`: the event has no recorded date, so it is not proof of a current trigger (its age is unknown). */
export type TriggerStatus = "recent" | "this_quarter" | "old" | "undated" | "none";
export interface WhyNow {
  status: TriggerStatus;
  /** The signal's own event date, or its observation date when it has none (then `at_least`). */
  date: string | null;
  date_basis: "event" | "observed" | null;
  /** True when only the observation date is known: the event is at least `age_days` old. */
  at_least: boolean;
  age_days: number | null;
  verification: string | null;
  summary: string | null;
  /** The event type LISA stored for it; null when none was stored. */
  event_type?: string | null;
  /** [E#] of the signal in the evidence sample; empty when it was retrieved but not sampled. */
  refs: number[];
  /** "handoff" = the LISA event this lead came from; "same_company" = another signal about it. */
  link: "handoff" | "same_company" | null;
}

export type Department = "ATLAS" | "LISA" | "LYRA";
export interface NextAction {
  department: Department | null; action: string; requires_approval: boolean; paid: boolean;
  /** Worst-case USD for the step where it is fixed by a stored price; null when it is priced at approval. */
  estimated_usd: number | null;
  cost_note: string | null;
}
/** Company record (ATLAS verification): one record at its worst case. Website reading, if needed, is priced at approval. */
export const VERIFY_RECORD_USD = Math.round((COMPANY_RECORD_ACTOR.perStartUsd + COMPANY_RECORD_ACTOR.perItemUsd) * 1e6) / 1e6;

export interface RecommendationCard {
  position: number;
  name: string;
  domain: string | null;
  /** Offered as a recommendation (ranked-list rules, minus Company Brain exclusions). */
  recommendable: boolean;
  not_recommended_because: string | null;
  /** Offered on a person's "Good fit", with the day they said it. Not a verification: what is open stays on the card. */
  user_approved: { at: string } | null;
  why_it_matters: { eligibility: string; goals: GoalLink[]; refs: number[] };
  why_now: WhyNow;
  next_action: NextAction;
  /** D2 for this company, read from its stored lead (orionAssessmentReadModel.ts); null when none was built. */
  assessment: OrionAssessmentView | null;
  /** The five separate answers and the decision (opportunityDimensions.ts): what orders the list. */
  dimensions: OpportunityDimensions;
  /** Synthetic test data anywhere in the card: never real market intelligence. */
  synthetic: boolean;
  /**
   * W3 shadow (record only): ORION's word goal links beside the concept match. Never rendered,
   * never in a prompt (recommendationFact/recommendationView/renderRecommendations read named fields).
   */
  goal_shadow?: GoalShadowRecord;
  /**
   * W6: which Company Brain goals this company serves BY CONCEPT (segment, place, size, trigger),
   * the approved learned preferences that apply, and the relevance used to order it inside a tie.
   * Ranking and explanation only. The goals are always the card's goal text; the order needs the switch.
   */
  strategic_fit?: StrategicFit;
}

export interface StrategicFit {
  strategy_id: string;
  /** commercialRelevance score (0-100): orders only among companies the stored evidence does not separate. */
  score: number;
  goals: Array<{ text: string; source: string; level: Exclude<GoalLevel, "no">; matched: string[]; not_known: string[]; deadline: string | null; days_left: number | null }>;
  learned: Array<{ label: string; direction: "prefer" | "deprioritize"; basis: "stated" | "inferred" | null }>;
  /** True when AGENTORY_ORION_GOAL_ORDER is on: this order was used, and the card names the learned preferences behind it. */
  shown: boolean;
}

/** What an exclusion is checked against: the stored text, and the account's own industry and place. */
export interface ExclusionSubject { name: string; domain: string | null; text: string; industry: string | null; location: string | null; location_verified?: boolean;
  /** Excluded industries ATLAS's current verification checked and ruled out. */
  ruled_out: string[] }

export interface RecommendationInput {
  table: LeadTable;
  /** The [E#] sample, in order (refs number into it). */
  sample: readonly EvidenceItem[];
  /** Every retrieved item (signals outside the sample still count as triggers). */
  all: readonly EvidenceItem[];
  goals: readonly BrainGoal[];
  /** The Company Brain's buyer personas, for the buyer answer. */
  buyerPersonas?: readonly string[];
  /** Company Brain exclusion matcher (`brainExclusionFor` bound to the workspace). "reported" is not proof: verify first. */
  excluded?: (c: ExclusionSubject) => { label: string; basis?: "stated" | "reported" } | null;
  /** The team's own rejection of this company, in words (teamRejections.ts). No agent verdict lifts it. */
  rejected?: (r: LeadRow) => string | null;
  /** A person's standing "Good fit" on it. It can offer a company that is still open, and lifts nothing that keeps one out. */
  approved?: (r: LeadRow) => { at: string } | null;
  /** D2 read model per lead record id (orionAssessmentReadModel.ts). */
  assessments?: ReadonlyMap<string, OrionAssessmentView>;
  /** W3 shadow: the Brain strategy (SharedBrainContext.strategy). Absent → no shadow is recorded. */
  strategy?: BrainStrategy | null;
  /** Stored D2 facts per lead record id (industry, employee count) for the shadow's subject. */
  leadFacts?: ReadonlyMap<string, StoredFacts>;
  /** W3 shadow on each card (default true when a strategy is given). W6 strategic_fit is always built from a strategy. */
  shadow?: boolean;
  now: Date;
}

// ── words ───────────────────────────────────────────────────────────────────────────────────────
// A goal "links" to a company only through a CONTENT word both mention (an industry, a place, an
// event). Generic business words would link every goal to every company, so they never count.
const GENERIC = new Set([
  "about", "above", "after", "again", "against", "being", "below", "between", "both", "business", "businesses", "client", "clients",
  "companies", "company", "customer", "customers", "deal", "deals", "every", "first", "focus", "from", "goal", "goals", "grow",
  "growth", "have", "into", "lead", "leads", "level", "market", "markets", "month", "months", "more", "most", "need", "next",
  "only", "other", "over", "pipeline", "priority", "prospect", "prospects", "quarter", "revenue", "sales", "sell", "should",
  "some", "than", "that", "their", "them", "then", "there", "these", "they", "this", "those", "through", "under", "until",
  "very", "want", "week", "weeks", "what", "when", "where", "which", "while", "with", "within", "would", "year", "years",
  "your", "ours", "increase", "improve", "build", "close", "closed", "land", "find", "target", "targets", "team", "teams",
  "help", "helps", "work", "works", "make", "made", "also", "just", "like", "such", "each", "many", "much", "well", "best",
  "good", "great", "high", "large", "small", "mid", "size", "sized", "new", "existing", "current", "recorded", "stored",
  "signal", "signals", "verified", "verification", "status", "score", "fit", "record", "records", "agentory",
  "plan", "plans", "time", "last", "list", "take", "sure", "full", "keep", "show", "give", "get", "back", "down", "even", "same", "want", "wins", "three", "four", "five",
]);
const stem = (w: string) => w.slice(0, 6);
function contentWords(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const w of String(text ?? "").normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (w.length < 4 || GENERIC.has(w) || /^\d+$/.test(w)) continue;
    const s = stem(w);
    if (!out.has(s)) out.set(s, w);
  }
  return out;
}
export function goalLinks(goals: readonly BrainGoal[], companyText: string): GoalLink[] {
  const company = contentWords(companyText);
  const links: GoalLink[] = [];
  for (const g of goals) {
    const shared = [...contentWords(g.text).entries()].filter(([s]) => company.has(s)).map(([, w]) => w);
    if (shared.length) links.push({ goal: g.text, source: g.source, shared: [...new Set(shared)] });
  }
  return links;
}

// ── triggers ────────────────────────────────────────────────────────────────────────────────────
const norm = (s: string | null | undefined) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const host = (d: string | null | undefined) => String(d ?? "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
const sameCompany = (e: EvidenceItem, r: LeadRow) =>
  (!!r.domain && !!e.subject.domain && host(e.subject.domain) === host(r.domain)) || (!!e.subject.name && norm(e.subject.name) === norm(r.name));
const ms = (iso: string | null | undefined) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : null; };

type LinkedSignal = { s: EvidenceItem; link: "handoff" | "same_company" };
/** Every non-synthetic signal about the company, contradicted ones included. */
function signalsFor(r: LeadRow, i: RecommendationInput): LinkedSignal[] {
  const ids = new Set(i.all.filter((e) => e.source_type === "lead" && r.lead_ids.includes(e.provenance.record_id)).map((e) => e.atlas?.signal_id).filter((x): x is string => !!x));
  return i.all.filter((e) => e.source_type === "lisa_signal" && !e.synthetic)
    .flatMap((s): LinkedSignal[] => ids.has(s.provenance.record_id) ? [{ s, link: "handoff" }] : sameCompany(s, r) ? [{ s, link: "same_company" }] : []);
}

function triggerFor(r: LeadRow, i: RecommendationInput): WhyNow {
  const dated = (s: EvidenceItem) => ms(s.published_at) ?? ms(s.retrieved_at) ?? 0;
  // A CURRENT event beats the older one that created the lead; between current ones, the better
  // sourced, then the hand-off event (it is why the lead exists), then the newest.
  const current = (s: EvidenceItem) => { const at = ms(s.published_at); return at != null && i.now.getTime() - at < (TRIGGER_CURRENT_DAYS + 1) * DAY; };
  const rank = (x: LinkedSignal) => [current(x.s) ? 0 : 1, current(x.s) && x.s.verification !== "verified" ? 1 : 0, x.link === "handoff" ? 0 : 1];
  const pick = signalsFor(r, i).filter((x) => x.s.verification !== "contradicted")
    .sort((a, b) => { const p = rank(a), q = rank(b); return p[0] - q[0] || p[1] - q[1] || p[2] - q[2] || dated(b.s) - dated(a.s); })[0];
  if (!pick) return { status: "none", date: null, date_basis: null, at_least: false, age_days: null, verification: null, summary: null, refs: [], link: null };
  const s = pick.s;
  const event = ms(s.published_at);
  const at = event ?? ms(s.retrieved_at);
  const age = at == null ? null : Math.max(0, Math.floor((i.now.getTime() - at) / DAY));
  const atLeast = event == null;
  // An undated event is at least as old as its observation and could be far older: never current.
  const status: TriggerStatus = atLeast ? "undated" : age == null ? "undated" : age <= TRIGGER_RECENT_DAYS ? "recent" : age <= TRIGGER_CURRENT_DAYS ? "this_quarter" : "old";
  const refs = i.sample.map((x, n) => ({ x, n: n + 1 })).filter(({ x }) => x.id === s.id).map(({ n }) => n);
  return {
    status,
    date: (s.published_at ?? s.retrieved_at)?.slice(0, 10) ?? null, date_basis: atLeast ? "observed" : "event", at_least: atLeast,
    age_days: age, verification: s.verification, summary: s.content.slice(0, 160), event_type: s.event_type ?? null, refs, link: pick.link,
  };
}

// ── next action ─────────────────────────────────────────────────────────────────────────────────
const VERIFY_COST = { estimated_usd: VERIFY_RECORD_USD, cost_note: `company record ≤ $${VERIFY_RECORD_USD.toFixed(5)} (worst case); website reading, if needed, is priced before approval` };
const LISA_COST = { estimated_usd: null, cost_note: "a LISA scan spends Firecrawl credit and model budget; its caps are shown before approval" };
function nextAction(r: LeadRow, recommendable: boolean, why: WhyNow, a: OrionAssessmentView | null, d: OpportunityDimensions): NextAction {
  if (!recommendable) return { department: null, action: "none: not a recommendation", requires_approval: false, paid: false, estimated_usd: null, cost_note: null };
  if (r.verification_stale) return { department: "ATLAS", action: `re-verify ${r.name}: its ATLAS verification is past its freshness window`, requires_approval: true, paid: true, ...VERIFY_COST };
  if (d.decision.action === "qualify_further") {
    const open = !r.possible_exclusion && a && a.eligibility.checks_from !== "none" && a.eligibility.status === "pending" ? a.eligibility.text.replace(/^pending: /, "open: ") : d.decision.why;
    return { department: "ATLAS", action: `verify ${r.name} against your Company Brain's required rules before anyone approaches it (${open})`, requires_approval: true, paid: true, ...VERIFY_COST };
  }
  if (why.status === "none") return { department: "LISA", action: `research ${r.name} for a buying trigger (an event that makes now the right time)`, requires_approval: true, paid: true, ...LISA_COST };
  if (why.status === "old" || why.status === "undated") {
    return { department: "LISA", action: `check ${r.name} for a newer, dated trigger: the stored one ${why.status === "old" ? "is not current" : "has no event date"}`, requires_approval: true, paid: true, ...LISA_COST };
  }
  if (d.decision.action === "research") {
    return { department: "LISA", action: `check ${r.name}'s stored event against another source: nothing confirms it yet`, requires_approval: true, paid: true, ...LISA_COST };
  }
  if (d.contact_readiness.level === "blocked") {
    return { department: null, action: `review the outreach blocker stored for ${r.name}'s contact before going further`, requires_approval: false, paid: false, estimated_usd: null, cost_note: null };
  }
  return { department: "ATLAS", action: `find the decision-maker at ${r.domain ?? r.name} whose role matches your buyer persona (then LYRA drafts an approach for your review; nothing is sent)`,
    requires_approval: true, paid: true, estimated_usd: DM_HARD_CAPS.maxUsd, cost_note: `≤ $${DM_HARD_CAPS.maxUsd.toFixed(2)} per company (hard cap), ≤ ${DM_HARD_CAPS.maxPeople} people; owner or admin approval` };
}

const ELIGIBILITY = (r: LeadRow) => {
  const on = r.verified_at ? ` on ${r.verified_at.slice(0, 10)}` : "";
  if (r.verdict === "qualified" && !r.verification_stale) return `ATLAS verified it meets every required Company Brain rule${on}`;
  if (r.verification_stale) return `ATLAS's verification${on} is stale: eligibility is not current`;
  if (r.verdict === "pending") return `ATLAS verification pending${on}: not every required rule is confirmed`;
  if (r.verdict === "rejected") return `rejected by ATLAS verification${on}`;
  return "not verified by ATLAS yet: eligibility is unknown";
};

/** The eligibility line: ATLAS's stored verdict; where there is none, what D2 proved from the run's own checks. */
function eligibilityLine(r: LeadRow, a: OrionAssessmentView | null): string {
  if (r.possible_exclusion && r.tier !== 2) return `${maybeText(r.possible_exclusion)}: ATLAS has not checked that exclusion, so eligibility is not confirmed`;
  if (r.verdict === "not_verified" && a && a.eligibility.checks_from === "discovery_run") {
    // Knowing WHICH company it is meets no required rule.
    if (a.eligibility.status === "eligible" && !a.rules.some((x) => x.strength === "mandatory" && !x.identity)) return "ATLAS's discovery run confirmed which company it is; no required rule has been checked";
    return a.eligibility.status === "eligible"
      ? `ATLAS's discovery run found it meets every mandatory Company Brain rule on ${a.eligibility.basis === "proven" ? "the company record" : "provider-reported evidence"} (no separate verification record)`
      : `ATLAS's discovery run: ${a.eligibility.text}`;
  }
  return ELIGIBILITY(r);
}

type StoredFacts = { industry: string | null; employee_count: string | null; location?: string | null };
const leadTextOf = (r: LeadRow, i: RecommendationInput) =>
  i.all.filter((e) => e.source_type === "lead" && r.lead_ids.includes(e.provenance.record_id)).map((e) => e.content).join(" ");
const factsOf = (r: LeadRow, i: RecommendationInput): StoredFacts | null => r.lead_ids.map((id) => i.leadFacts?.get(id)).find((f) => !!f) ?? null;

/** The assessment that speaks for a company with several records: a current ATLAS one, then a proven failure, then any with checks. */
function assessmentOf(r: LeadRow, i: RecommendationInput): OrionAssessmentView | null {
  const w = (a: OrionAssessmentView) => a.eligibility.checks_from === "atlas_verification" ? 0 : a.eligibility.status === "ineligible" ? 1 : a.eligibility.checks_from === "discovery_run" ? 2 : 3;
  return r.lead_ids.map((id) => i.assessments?.get(id)).filter((x): x is OrionAssessmentView => !!x).sort((a, b) => w(a) - w(b))[0] ?? null;
}
/** A status that closes a lead. ATLAS writes only "rejected", and only beside its own rejected verdict. */
export const TEAM_CLOSED = /^(?:rejected|disqualified|dismissed|archived)$/i;
/** Closed whatever ATLAS says, except its own out-of-date rejection: that one is checked again. */
const closedText = (r: LeadRow) => (TEAM_CLOSED.test(r.status) && !(/^rejected$/i.test(r.status) && r.verdict === "rejected") ? `its saved status is "${r.status.toLowerCase()}"` : null);
/** Why a tier 2 company is never offered. */
export const whyOut = (r: LeadRow) => r.excluded_by ? `excluded by your Company Brain rule "${r.excluded_by}"` : r.ineligible_because ?? "rejected by ATLAS verification";

/** The five answers for one row, from the records already retrieved. */
function dimensionsFor(r: LeadRow, i: RecommendationInput): OpportunityDimensions {
  const people = i.all.filter((e) => e.source_type === "lead" && r.lead_ids.includes(e.provenance.record_id) && e.person).map((e) => e.person!);
  const personas = i.buyerPersonas ?? [];
  const person = people.find((p) => personaFor(p.title, personas)) ?? people.find((p) => p.title) ?? people[0] ?? null;
  const why = triggerFor(r, i);
  const signals = why.status === "none" ? signalsFor(r, i).map((x) => ({ status: "none" as const, verification: x.s.verification, summary: x.s.content.slice(0, 160) }))
    : [{ status: why.status, verification: why.verification as EvidenceItem["verification"] | null, summary: why.summary }];
  return opportunityDimensions({
    excluded_by: r.excluded_by ? `excluded by your Company Brain rule "${r.excluded_by}"` : i.rejected?.(r) ?? closedText(r),
    atlas: { verdict: r.verdict === "not_verified" ? null : r.verdict, stale: r.verification_stale },
    rules: [...(assessmentOf(r, i)?.rules ?? []), ...(r.possible_exclusion ? [{ label: `your exclusion "${r.possible_exclusion}"`, strength: "excluded" as const, result: "not_met" as const, basis: "provider_reported" as const }] : [])], signals,
    buyer: { title: person?.title ?? null, personas, role_verified: person?.role_verified === true },
    contact: { on_file: !!person, readiness: person?.readiness ?? null },
  });
}

/**
 * The table ORION ranks by: the Company Brain exclusions first, then each company's dimensions, so
 * the list, its reply check, the fallback text and the cards agree. An exclusion that rests only on a
 * provider's label or on text marks the company "verify first" instead of excluding it.
 */
export function rankTable(i: RecommendationInput): LeadTable {
  const hits = new Map(!i.excluded ? [] : i.table.rows.map((r) => {
    const f = factsOf(r, i);
    const own = i.all.filter((e) => e.source_type === "lead" && r.lead_ids.includes(e.provenance.record_id));
    const ruled_out = own.flatMap(ruledOutByAtlas);
    const place = own.map(placeOf).find((p) => p.location_verified) ?? { location: f?.location ?? null, location_verified: false };
    return [r.name + r.lead_ids.join(), i.excluded!({ name: r.name, domain: r.domain, text: `${leadTextOf(r, i)} ${triggerFor(r, i).summary ?? ""}`, industry: f?.industry ?? null, ...place, ruled_out })] as const;
  }));
  const hitOf = (r: LeadRow) => hits.get(r.name + r.lead_ids.join()) ?? null;
  const marked = { ...i.table, rows: i.table.rows.map((r) => hitOf(r)?.basis === "reported" ? { ...r, possible_exclusion: hitOf(r)!.label } : r) };
  const t = excludeRows(marked, (r) => { const h = hitOf(r); return h && h.basis !== "reported" ? h.label : null; });
  const d = withDimensions(t, (r) => dimensionsFor(r, i));
  return i.approved ? withApprovals(d, i.approved) : d;
}

/** One card per company in the ranked-list table, in its order. */
export function buildRecommendations(i: RecommendationInput): RecommendationCard[] {
  const table = rankTable(i);
  const offered = new Set(recommendableRows(table));
  return table.rows.map((r) => {
    const leadText = leadTextOf(r, i);
    const why = triggerFor(r, i);
    const a = assessmentOf(r, i);
    const d = r.dimensions!;
    const recommendable = offered.has(r); // tier 2 (excluded, rejected, proven ineligible) is never offered
    const because = recommendable ? null
      : r.tier === 2 ? (r.ineligible_because && !r.excluded_by ? `not actionable: ${whyOut(r)}` : whyOut(r))
      : r.possible_exclusion ? `${maybeText(r.possible_exclusion)}: ${settleText(r.possible_exclusion)}`
      : "another company is verified eligible; this one is not (yet)";
    // triggerFor never uses a synthetic signal; a synthetic lead or assessment marks the card.
    const synthetic = !!a?.synthetic || i.all.some((e) => e.synthetic && e.source_type === "lead" && r.lead_ids.includes(e.provenance.record_id));
    const companyText = `${r.name} ${leadText} ${why.summary ?? ""}`;
    const links = goalLinks(i.goals, companyText);
    const subj = {
      ref: `card-${r.position}`, text: companyText, why,
      facts: factsOf(r, i),
    };
    const goal_shadow = i.strategy && i.shadow !== false ? orionGoalShadow(i.strategy, links, subj) : null;
    const strategic_fit = i.strategy ? strategicFitFor(i.strategy, subj, i.now) : null;
    return {
      position: r.position, name: r.name, domain: r.domain, recommendable, not_recommended_because: because, user_approved: r.user_approved ?? null,
      why_it_matters: { eligibility: r.user_approved ? `${approvedText(r.user_approved)}; ${eligibilityLine(r, a)}` : eligibilityLine(r, a), goals: links, refs: r.refs },
      why_now: why,
      next_action: nextAction(r, recommendable, why, a, d),
      assessment: a, dimensions: d, synthetic,
      ...(goal_shadow ? { goal_shadow } : {}),
      ...(strategic_fit ? { strategic_fit } : {}),
    };
  });
}

/**
 * W3 shadow: ORION's goal links (word rule) beside the concept match for one company. Subject facts
 * come from the stored D2 lead (industry, employee count) when present, else from the card text;
 * the place from the text; the trigger type from the stored signal. Never throws.
 */
export function orionGoalShadow(
  strategy: BrainStrategy,
  links: readonly GoalLink[],
  c: CardFacts,
): GoalShadowRecord | null {
  try {
    return shadowGoalRecord(strategy, cardSubject(c), (g) => links.find((l) => l.goal === g.text && l.source === g.source)?.shared ?? null);
  } catch {
    return null;
  }
}

type CardFacts = { ref: string; text: string; why: WhyNow; facts: StoredFacts | null };
/** The relevance subject of a card: stored D2 facts first, else the card text; a range ("50-200") is not a count. */
function cardSubject(c: CardFacts): RelevanceSubject {
  const n = c.facts?.employee_count ? Number(String(c.facts.employee_count).replace(/[^\d]/g, "")) : NaN;
  // Only a dated event inside the current window is a trigger: an old or undated one is not "why now".
  const current = c.why.status === "recent" || c.why.status === "this_quarter";
  const stored = TRIGGER_TYPES.find((t) => t === c.why.event_type);
  const triggers: TriggerType[] = !current ? [] : stored ? [stored] : triggerTypesIn(c.why.summary);
  // The stored field when it can be read, else the card text.
  const known = (v: string | null | undefined, read: (t: string) => string[]) => v && read(v).length ? v : c.text;
  return {
    ref: c.ref, industry: known(c.facts?.industry, industryFamilies), location: known(c.facts?.location, placesIn),
    employee_count: Number.isFinite(n) && n > 0 && !/[-–]/.test(String(c.facts?.employee_count)) ? n : null,
    triggers, trigger_age_days: current ? c.why.age_days : null,
  };
}

/** W6: concept goals served + learned preferences that apply, for one card. Never throws. */
export function strategicFitFor(strategy: BrainStrategy, c: CardFacts, now: Date): StrategicFit | null {
  try {
    if (!strategy.goals.length && !strategy.learned.length) return null;
    const rel = commercialRelevance(cardSubject(c), { goals: strategy.goals, understanding: strategy.understanding, learned: strategy.learned });
    return {
      strategy_id: strategy.strategy_id, score: rel.score,
      goals: rel.goals_served.map((gs) => {
        const g = strategy.goals.find((x) => x.id === gs.goal_id)!;
        return { text: gs.text, source: g?.source ?? "", level: gs.level, matched: gs.matched, not_known: gs.unknown ?? [], deadline: g?.horizon?.deadline ?? null, days_left: g ? daysLeft(g, now) : null };
      }),
      learned: rel.learned_applied ?? [],
      shown: false,
    };
  } catch {
    return null;
  }
}

// ── W6: goal-aware order (a tie-break only) ──────────────────────────────────────────────────────
// The ranked-list contract (orionRankedList.ts) orders by verification tier, then the dimensions.
// Rows the stored evidence does not separate (compareRows = 0) are a tie the checker lets swap. W6 orders inside
// those ties by strategic relevance (concept goals, declared triggers, approved learned preferences).
// It never moves a company across a tier or past a better decision, company fit, intent or evidence, never adds or drops one,
// and never changes eligibility, exclusions or D2. Equal relevance keeps the existing order.
export const ORION_GOAL_ORDER_VERSION = "orion-goal-order-1" as const;
export const ORION_GOAL_ORDER_FLAG = "AGENTORY_ORION_GOAL_ORDER";
export function goalOrderEnabled(read: (k: string) => string | undefined = (k) => {
  try { return Deno.env.get(k); } catch { return undefined; }
}): boolean {
  return /^(true|1|on)$/i.test(String(read(ORION_GOAL_ORDER_FLAG) ?? "").trim());
}

export interface GoalOrderRecord {
  version: typeof ORION_GOAL_ORDER_VERSION;
  strategy_id: string;
  /** true: the order below was used. false: shadow only (what the order WOULD be). */
  applied: boolean;
  ties: number;
  moved: number;
  /** Moved rows only (bounded): stored position → goal-aware position, with the relevance used. */
  rows: Array<{ from: number; to: number; score: number }>;
}

/**
 * Reorder inside ties when `enabled`, else only record what would move. Returns the (possibly new)
 * table and cards, and the record (null when there is no strategy on the cards).
 */
export function applyGoalOrder(table: LeadTable, cards: RecommendationCard[], opts: { enabled: boolean }):
  { table: LeadTable; cards: RecommendationCard[]; record: GoalOrderRecord | null } {
  const fit0 = cards.find((c) => c.strategic_fit)?.strategic_fit;
  if (!fit0 || cards.length !== table.rows.length || cards.some((c, k) => c.name !== table.rows[k].name)) return { table, cards, record: null };
  const order: number[] = [];
  let ties = 0;
  for (let i = 0; i < table.rows.length;) {
    let j = i + 1;
    while (j < table.rows.length && compareRows(table.rows[j], table.rows[i]) === 0) j++;
    const group = Array.from({ length: j - i }, (_, k) => i + k);
    if (group.length > 1) {
      ties++;
      const sc = (k: number) => cards[k].strategic_fit?.score ?? null;
      // Reorder only when every row in the tie has a relevance; stable on equal scores.
      if (group.every((k) => sc(k) != null)) group.sort((a, b) => sc(b)! - sc(a)! || a - b);
    }
    order.push(...group);
    i = j;
  }
  const rows = order.map((from, to) => ({ from: from + 1, to: to + 1, score: cards[from].strategic_fit?.score ?? 0 })).filter((r) => r.from !== r.to);
  const record: GoalOrderRecord = { version: ORION_GOAL_ORDER_VERSION, strategy_id: fit0.strategy_id, applied: opts.enabled, ties, moved: rows.length, rows: rows.slice(0, 50) };
  if (!opts.enabled) return { table, cards, record };
  const newRows = order.map((k, idx) => ({ ...table.rows[k], position: idx + 1 }));
  const newCards = order.map((k, idx) => ({
    ...cards[k], position: idx + 1,
    ...(cards[k].strategic_fit ? { strategic_fit: { ...cards[k].strategic_fit!, shown: true } } : {}),
  }));
  return { table: { ...table, rows: newRows }, cards: newCards, record };
}

/** Message metadata for the turn (null when no strategy was on the cards). */
export function orionGoalOrderMeta(r: GoalOrderRecord | null | undefined): { orion_goal_order: GoalOrderRecord } | null {
  return r ? { orion_goal_order: r } : null;
}

/** The message-metadata record of a turn's card shadows (null when there is none). Bounded to 50 cards. */
export function orionGoalShadowMeta(cards: readonly RecommendationCard[] | null | undefined):
  { orion_goal_shadow: { version: string; strategy_id: string; summary: ShadowSummary; cards: Array<{ position: number; relevance_score: number; rows: GoalShadowRecord["rows"] }> } } | null {
  const withShadow = (cards ?? []).filter((c) => c.goal_shadow).slice(0, 50);
  if (!withShadow.length) return null;
  return { orion_goal_shadow: {
    version: withShadow[0].goal_shadow!.version, strategy_id: withShadow[0].goal_shadow!.strategy_id,
    summary: summarizeShadow(withShadow.map((c) => c.goal_shadow)),
    cards: withShadow.map((c) => ({ position: c.position, relevance_score: c.goal_shadow!.relevance_score, rows: c.goal_shadow!.rows })),
  } };
}

// ── text ────────────────────────────────────────────────────────────────────────────────────────
const refText = (refs: readonly number[]) => (refs.length ? ` ${refs.map((n) => `[E${n}]`).join("")}` : "");
export function whyNowText(w: WhyNow): string {
  if (w.status === "none") return "no buying trigger is stored for it";
  const when = w.age_days == null ? "date unknown"
    : w.at_least ? `no event date recorded; observed ${w.date}, so at least ${w.age_days} days old`
    : `${w.date} (${w.age_days} days ago)`;
  const label = w.status === "recent" ? "recent trigger" : w.status === "this_quarter" ? "trigger this quarter"
    : w.status === "undated" ? "undated trigger, not proof of a current one" : "older trigger, not current";
  return `${label}: ${w.summary ?? "LISA signal"} — ${when}; ${w.verification ?? "unverified"}${w.link === "handoff" ? "; the event this lead came from" : ""}${refText(w.refs)}`;
}
const BASIS_TEXT = { stated: "the team told us", inferred: "Agentory noticed" } as const;
const GOAL_VERB = { served: "serves your goal", market: "is in the market of your goal", unproven: "may relate to your goal" } as const;
/** The goals it serves by the shared contract; the learned preferences only when they ordered it (the switch). */
function strategicText(f: StrategicFit, now: WhyNow): string {
  // A stored current event of a kind nobody named as a trigger is not "no event": say which it is.
  const gap = now.status === "recent" || now.status === "this_quarter"
    ? "its current event is not one your goal or Company Brain names as a buying trigger" : "no current buying trigger for it is stored";
  const goals = f.goals.length
    ? f.goals.map((g) => `${GOAL_VERB[g.level]} "${g.text.slice(0, 120)}" (matches ${g.matched.join(", ")}${g.level === "market" ? `; ${gap}` : ""}${g.not_known.length ? `; not known: ${g.not_known.join(", ")}` : ""}${g.deadline ? `; due ${g.deadline}${g.days_left != null ? `, ${g.days_left} days left` : ""}` : ""})`).join("; ")
    : "serves no stated Company Brain goal on what is stored about it";
  const learned = !f.shown ? [] : f.learned.map((l) => `ranked ${l.direction === "prefer" ? "higher" : "lower"} by your approved preference "${l.label}"${l.basis ? ` (${BASIS_TEXT[l.basis]})` : ""}`);
  return [goals, ...learned].join("; ");
}
export function whyItMattersText(c: RecommendationCard): string {
  if (c.strategic_fit) return `${c.why_it_matters.eligibility}${refText(c.why_it_matters.refs)}; ${strategicText(c.strategic_fit, c.why_now)}`;
  const goals = c.why_it_matters.goals.length
    ? c.why_it_matters.goals.map((g) => `your goal "${g.goal.slice(0, 120)}" (shares: ${g.shared.join(", ")})`).join("; ")
    : "no stored Company Brain goal mentions what is stored about it";
  return `${c.why_it_matters.eligibility}${refText(c.why_it_matters.refs)}; ${goals}`;
}
export function nextActionText(a: NextAction): string {
  if (!a.department) return a.action;
  return `${a.department}: ${a.action} — ${a.requires_approval ? "needs your approval" : "no approval needed"}${a.paid ? `; spends provider credit${a.cost_note ? ` (${a.cost_note})` : ""}` : "; no provider spend"}`;
}
/** The D2 lines: eligibility, opportunity, product fit, buyer, size, identity — kept apart. */
export function assessmentText(a: OrionAssessmentView | null): string {
  if (!a) return "Assessment: no stored checks to assess (product fit not assessed)";
  return [
    `${a.synthetic ? "[SYNTHETIC TEST DATA] " : ""}Eligibility (D2): ${a.eligibility.text}`,
    `Opportunity: ${a.opportunity.valid && a.opportunity.score != null ? `${a.opportunity.score}/100, ${a.opportunity.tier.replace(/_/g, " ")}${a.opportunity.capped ? ` (capped at ${a.opportunity.capped.at}: ${a.opportunity.capped.reason})` : ""}` : "no valid score"}`,
    `Product fit: ${a.product_fit.text}`,
    `Buyer: ${a.buyer_fit.text}`,
    `Size: ${a.size.text}`,
    `Identity: ${a.identity.text}`,
  ].join("; ");
}

/** What ORION is given: the three parts for every company it may recommend, and the rules. */
export function recommendationFact(cards: readonly RecommendationCard[], opts: { count?: number | null } = {}): GroundedFact {
  const offered = cards.filter((c) => c.recommendable);
  const shown = opts.count ? offered.slice(0, opts.count) : offered;
  const lines = shown.map((c) => [
    `${c.position}. ${c.name}`,
    `   Why it matters: ${whyItMattersText(c)}`,
    `   Why now: ${whyNowText(c.why_now)}`,
    `   ${dimensionsText(c.dimensions)}`,
    `   ${assessmentText(c.assessment)}`,
    `   Next step: ${nextActionText(c.next_action)}`,
  ].join("\n"));
  const withheld = cards.filter((c) => !c.recommendable && /^(?:excluded|not actionable)/.test(c.not_recommended_because ?? ""));
  return workspaceFact([
    `RECOMMENDATION CARDS (${shown.length} of ${offered.length} recommendable companies, in ranked-list order; built from stored records, nothing assessed anew).`,
    ...lines,
    ...withheld.map((c) => `NOT RECOMMENDABLE: ${c.name} — ${c.not_recommended_because}.`),
    "RULES for each company you recommend:",
    "- Give three labelled parts: \"Why it matters\", \"Why now\", \"Next step\", using the facts on its card. Do not add a reason the card does not hold.",
    ...(shown.some((c) => c.strategic_fit) ? [
      "- A goal it \"serves\" matched on the dimensions listed (industry, place, size, trigger); name only those, never that the company will meet the goal. \"In the market of\" and \"may relate to\" are weaker: keep that wording and say what is missing or not known. Quote deadlines and days left as given.",
    ] : [
      "- A goal link is a shared word, not proof: say \"relates to your goal …\", never that the company will meet it.",
    ]),
    ...(shown.some((c) => c.strategic_fit?.shown) ? [
      "- Companies the stored evidence does not separate are ordered by your Company Brain goals and approved preferences: ranking only, never eligibility.",
    ] : []),
    ...(shown.some((c) => c.user_approved) ? [
      "- A company \"approved by a person\" was approved by the user's own team, not by evidence. Say so, never call it verified, and keep what its card says is open or not known.",
    ] : []),
    "- Why now: give the trigger's date and its basis. An older trigger is not current; with no trigger, say there is none — never invent urgency.",
    "- Next step: name the department and say when it needs the user's approval or spends credit. Nothing is contacted or sent: the furthest step is a draft for review.",
    "- Company fit, evidence, buying intent, buyer and contact are separate answers. A job title or a phone number is never a reason a COMPANY fits. Say \"not known\" where the card does; it is not a negative.",
    "- Keep eligibility, product fit, the opportunity score and decision-maker readiness apart. Eligibility is not a sales qualification; never call a company \"qualified\" or a strong fit. Product fit is only what its line says.",
    "- A [SYNTHETIC TEST DATA] card is never real market intelligence: say so if you mention it.",
  ].join("\n"), "orion_recommendations.cards");
}

export interface RecommendationCheck { checked: boolean; violations: string[] }
const LABELS = { matters: /why (?:it|this|they) matters?/i, now: /why now/i, next: /next (?:step|action)|recommended action/i };
const URGENT = /\b(?:act now|reach out (?:now|today|immediately)|time[- ]sensitive|urgent(?:ly)?|immediately)\b/i;
const SENDS = /\b(?:send|sent|email(?:ed)?|contact(?:ed)?|call(?:ed)?|message(?:d)?|reach(?:ed)? out to)\b[^.\n]{0,60}\b(?:them|him|her|the (?:ceo|founder|buyer|decision[- ]maker)|their)\b/i;
const DRAFT = /\b(?:draft|review|approval|approve)\b/i;
const NEGATED_QUALIFIED = /\b(?:not|never|isn't|aren't|no)\s+(?:yet\s+)?(?:a\s+)?(?:qualified|strong (?:commercial |product )?fit)\b/gi;

/**
 * The reply against the cards: every recommendable company it presents gets all three parts, no
 * urgency without a current trigger, and no step that contacts anyone (only drafts for review).
 */
export function checkRecommendationAnswer(reply: string, cards: readonly RecommendationCard[]): RecommendationCheck {
  const text = String(reply ?? "");
  const named = cards.filter((c) => c.recommendable && new RegExp(`\\b${norm(c.name).replace(/ /g, "[^a-z0-9]+")}\\b`, "i").test(text.toLowerCase().replace(/[^a-z0-9]+/g, " ")));
  if (!named.length) return { checked: false, violations: [] };
  const v: string[] = [];
  for (const [k, re] of Object.entries(LABELS)) {
    const n = (text.match(new RegExp(re.source, "gi")) ?? []).length;
    if (n < named.length) v.push(`${named.length} recommended ${named.length === 1 ? "company needs" : "companies need"} a "${k === "matters" ? "Why it matters" : k === "now" ? "Why now" : "Next step"}" part each (found ${n})`);
  }
  if (URGENT.test(text) && !named.some((c) => c.why_now.status === "recent")) v.push("urgency is claimed but no recommended company has a recent trigger");
  const positive = text.replace(NEGATED_QUALIFIED, " ");
  if (/\b(?:is|are|as)\s+(?:a\s+)?(?:qualified|strong (?:commercial |product )?fit)\b/i.test(positive) || /\bqualified (?:lead|prospect|opportunit)/i.test(positive)) {
    v.push("a company is called qualified or a strong fit: eligibility is not a sales qualification and product fit is only what the assessment says");
  }
  for (const c of named) if (c.user_approved && !/\bapproved\b|\bgood fit\b|\byour team\b/i.test(text)) { v.push(`${c.name} is recommended without saying that it is ${approvedText(c.user_approved)}`); break; }
  for (const line of text.split(/\n/)) if (SENDS.test(line) && !DRAFT.test(line)) { v.push(`a step contacts someone ("${line.trim().slice(0, 80)}"): only a draft for review is allowed`); break; }
  return { checked: true, violations: v };
}

/** The deterministic text: the cards themselves, in order. */
// ── the display view (chat message metadata → the Recommendations panel) ──────────────────────
// A compact, display-only projection of the SAME cards ORION was given: no new judgment, no
// buttons that act. Every field is a stored fact or the card's own derivation; nothing here
// approves, contacts or spends. The panel shows eligibility, product fit, opportunity and the
// next step APART, and marks synthetic test data.
export const ORION_CARD_VIEW_VERSION = "orion-card-view-1";
export interface RecommendationCardView {
  position: number; name: string; domain: string | null; synthetic: boolean;
  recommendable: boolean; not_recommended_because: string | null;
  /** Added 2027-01-02 (optional for older clients): offered on a person's "Good fit", not on a verification. */
  user_approved?: { at: string; text: string } | null;
  identity: { status: string; text: string } | null;
  eligibility: { status: string | null; text: string };
  product_fit: { status: string; text: string } | null;
  /** Only when the D2 score is valid (eligibility not ineligible, synthetic flagged in the text). */
  opportunity: { score: number; tier: string; capped: boolean; text: string } | null;
  buyer: { status: string; text: string } | null;
  /** Added 2026-12-26 (optional for older clients): the five separate answers and the decision. */
  dimensions?: Record<"company_fit" | "evidence_confidence" | "buying_intent" | "buyer_suitability" | "contact_readiness", { level: string; label: string; why: string }> & { decision: { action: string; label: string; why: string } };
  why_it_matters: string;
  why_now: { status: string; date: string | null; date_basis: string | null; age_days: number | null; verification: string | null; text: string };
  refs: number[];
  next_step: { department: string | null; action: string; requires_approval: boolean; paid: boolean; estimated_usd: number | null; cost_note: string | null };
}
const viewDimensions = (d: OpportunityDimensions): NonNullable<RecommendationCardView["dimensions"]> => {
  const v = (x: { level: string; why: string }) => ({ level: x.level, label: levelText(x.level), why: x.why });
  return { company_fit: v(d.company_fit), evidence_confidence: v(d.evidence_confidence), buying_intent: v(d.buying_intent), buyer_suitability: v(d.buyer_suitability),
    contact_readiness: v(d.contact_readiness), decision: { action: d.decision.action, label: levelText(d.decision.action), why: d.decision.why } };
};
export function recommendationView(cards: readonly RecommendationCard[], opts: { count?: number | null } = {}): RecommendationCardView[] {
  const offered = cards.filter((c) => c.recommendable);
  const shown = [...(opts.count ? offered.slice(0, opts.count) : offered), ...cards.filter((c) => !c.recommendable)].slice(0, 12);
  return shown.map((c) => {
    const a = c.assessment;
    return {
      position: c.position, name: c.name, domain: c.domain, synthetic: c.synthetic,
      recommendable: c.recommendable, not_recommended_because: c.not_recommended_because,
      user_approved: c.user_approved ? { at: c.user_approved.at, text: approvedText(c.user_approved) } : null,
      identity: a ? { status: a.identity.status, text: a.identity.text } : null,
      eligibility: a && a.eligibility.checks_from !== "none" ? { status: a.eligibility.status, text: a.eligibility.text } : { status: null, text: c.why_it_matters.eligibility },
      product_fit: a ? { status: a.product_fit.status, text: a.product_fit.text } : null,
      opportunity: a && a.opportunity.valid && a.opportunity.score != null && a.opportunity.tier
        ? { score: a.opportunity.score, tier: a.opportunity.tier, capped: !!a.opportunity.capped, text: a.opportunity.explanation } : null,
      buyer: a ? { status: a.buyer_fit.status, text: a.buyer_fit.text } : null,
      dimensions: viewDimensions(c.dimensions),
      why_it_matters: whyItMattersText(c),
      why_now: { status: c.why_now.status, date: c.why_now.date, date_basis: c.why_now.date_basis, age_days: c.why_now.age_days, verification: c.why_now.verification, text: whyNowText(c.why_now) },
      refs: [...new Set([...c.why_it_matters.refs, ...c.why_now.refs])].sort((x, y) => x - y),
      next_step: { ...c.next_action },
    };
  });
}

export function renderRecommendations(cards: readonly RecommendationCard[], opts: { count?: number | null } = {}): string {
  const offered = cards.filter((c) => c.recommendable);
  const shown = opts.count ? offered.slice(0, opts.count) : offered;
  if (!shown.length) return "No company can be recommended yet from what is stored: none is eligible on the stored verification.";
  return [
    `Recommendations from stored records (${shown.length}${opts.count && offered.length > shown.length ? ` of ${offered.length}` : ""}), in ranked order:`,
    ...shown.map((c, n) => [
      `${n + 1}. ${c.name}${c.domain ? ` (${c.domain})` : ""}`,
      `   - Why it matters: ${whyItMattersText(c)}`,
      `   - Why now: ${whyNowText(c.why_now)}`,
      `   - ${dimensionsText(c.dimensions)}`,
      `   - ${assessmentText(c.assessment)}`,
      `   - Next step: ${nextActionText(c.next_action)}`,
    ].join("\n")),
  ].join("\n");
}

export const ORION_RECOMMENDATION_CARDS_FLAG = "AGENTORY_ORION_RECOMMENDATION_CARDS";
/** On wherever the ORION evidence context is on; `off` is the kill switch. */
export function recommendationCardsEnabled(read: (k: string) => string | undefined = (k) => {
  try { return (globalThis as { Deno?: { env: { get(k: string): string | undefined } } }).Deno?.env.get(k); } catch { return undefined; }
}): boolean {
  return String(read(ORION_RECOMMENDATION_CARDS_FLAG) ?? "").trim().toLowerCase() !== "off";
}
