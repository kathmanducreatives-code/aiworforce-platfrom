// OPPORTUNITY DIMENSIONS. PURE: no I/O, no model, no score.
//
// Five separate answers about a saved company, and one decision about what to do next. It adds no
// evidence: it reads what ATLAS, LISA and D2 already decided.
//
//   company_fit          does the company match the Company Brain, on what is known?
//   evidence_confidence  how well is that established?
//   buying_intent        is there a current reason to act?
//   buyer_suitability    does the person on file match a buyer persona?
//   contact_readiness    could that person be approached?
//
// ORDER = gate, then decision, fit, intent, confidence. Buyer and contact choose the NEXT STEP only.
// The discovery rank stored in `fit_score` (title, phone, industry words) is an outreach order and is
// never read here. Approved preferences order only companies whose keys are equal (applyGoalOrder), so they can never
// cross a gate. Unknown is always its own level with its reason; it never reads as a failure.
import { personaFor } from "./commercial/companyAssessment.ts";
import type { VerificationClass } from "./evidence/model.ts";

export const OPPORTUNITY_DIMENSIONS_VERSION = "opportunity-dimensions-1" as const;

export interface RuleStanding {
  label: string; strength: "mandatory" | "preferred" | "excluded";
  /** For an exclusion, "not_met" means the company matches the excluded type. */
  result: "met" | "not_met" | "unknown"; basis: "proven" | "provider_reported";
  /** Identity says which company this is; it is a gate, not a sign of fit. */
  identity?: boolean;
  /** Equally strong sources disagree. */
  conflict?: boolean;
}
export interface TriggerIn { status: "recent" | "this_quarter" | "old" | "undated" | "none"; verification: VerificationClass | null; summary: string | null }
export interface DimensionInput {
  /** Company Brain exclusion, or the team's own rejection, in words: always first, whatever ATLAS says. */
  excluded_by: string | null;
  atlas: { verdict: "qualified" | "pending" | "rejected" | null; stale: boolean };
  rules: readonly RuleStanding[];
  /** The company's non-synthetic signals. */
  signals: readonly TriggerIn[];
  buyer: { title: string | null; personas: readonly string[]; role_verified: boolean };
  contact: { on_file: boolean; readiness: string | null };
}

export type FitLevel = "strong" | "partial" | "unknown" | "weak" | "not_eligible";
export type ConfidenceLevel = "verified" | "partly_verified" | "reported_only" | "none" | "stale" | "conflicting";
export type IntentLevel = "confirmed" | "reported" | "not_current" | "unknown";
export type BuyerLevel = "matches_verified" | "matches_reported" | "other_role" | "unknown";
export type ContactLevel = "ready_for_review" | "needs_check" | "blocked" | "unknown";
export type Decision = "prioritize_for_review" | "research" | "qualify_further" | "exclude";
interface Dim<L> { level: L; why: string }

export interface OpportunityDimensions {
  version: typeof OPPORTUNITY_DIMENSIONS_VERSION;
  company_fit: Dim<FitLevel> & { met: string[]; not_met: string[]; unknown: string[] };
  evidence_confidence: Dim<ConfidenceLevel>;
  buying_intent: Dim<IntentLevel>;
  buyer_suitability: Dim<BuyerLevel>;
  contact_readiness: Dim<ContactLevel>;
  decision: { action: Decision; why: string };
  /** Compare left to right, lower first; equal keys are a tie the stored evidence does not separate. */
  order_key: readonly number[];
}

const names = (xs: readonly RuleStanding[]) => xs.map((r) => r.label);
const INTENT_USABLE = new Set<VerificationClass>(["verified", "single_source", "stale"]); // "stale" here = 61-90 days old, still inside the current window

export function opportunityDimensions(i: DimensionInput): OpportunityDimensions {
  const mandatory = i.rules.filter((r) => r.strength === "mandatory");
  const gateRules = i.rules.filter((r) => r.strength !== "preferred");
  const current = i.atlas.verdict !== null && !i.atlas.stale;
  const conflicts = i.rules.filter((r) => r.conflict);
  const known = (r: RuleStanding) => (r.conflict ? "unknown" : r.result);

  // 1. THE GATE. Exclusions, the team's rejection and proven failures come before everything else.
  const provenFail = gateRules.filter((r) => known(r) === "not_met" && r.basis === "proven");
  const reportedFail = gateRules.filter((r) => known(r) === "not_met" && r.basis !== "proven");
  const out = i.excluded_by ? i.excluded_by
    : current && i.atlas.verdict === "rejected" ? "rejected by ATLAS verification"
    : provenFail.length ? `proven to fail: ${names(provenFail).join(", ")}` : null;
  // An exclusion only a label or free text points to is not proof, so it never excludes; it does keep the
  // company from counting as verified until ATLAS has checked it.
  const maybeExcluded = reportedFail.filter((r) => r.strength === "excluded");
  const verified = current && i.atlas.verdict === "qualified" && !maybeExcluded.length;
  const pending = current && i.atlas.verdict === "pending";
  // An exclusion nobody has answered is open too: "we don't know that it is excluded" is not "it is not
  // excluded". Only ATLAS's own current "qualified" settles it.
  const unanswered = verified ? [] : i.rules.filter((r) => r.strength === "excluded" && known(r) === "unknown");
  const open = [...mandatory.filter((r) => known(r) === "unknown" || (known(r) === "met" && r.basis !== "proven")), ...unanswered];
  const eligible = !out && !conflicts.length && !i.atlas.stale && !pending && !reportedFail.length && !open.length && (verified || mandatory.some((r) => !r.identity));

  // 2. COMPANY FIT: what is known, whoever is on file.
  const fitRules = i.rules.filter((r) => r.strength !== "excluded" && !r.identity);
  const met = fitRules.filter((r) => known(r) === "met"), miss = fitRules.filter((r) => known(r) === "not_met"), unk = fitRules.filter((r) => known(r) === "unknown");
  const fit: FitLevel = out ? "not_eligible" : reportedFail.length ? "weak"
    : verified && !fitRules.length ? "strong"
    : !met.length ? (miss.length ? "weak" : "unknown")
    : !unk.length && !miss.length ? "strong" : "partial";
  const failedRules = reportedFail.filter((r) => r.strength !== "excluded");
  const fitWhy = out ?? (fitRules.length || reportedFail.length
    ? [met.length && `matches ${names(met).join(", ")}`, failedRules.length && `reported to fail ${names(failedRules).join(", ")}`, maybeExcluded.length && `may match ${names(maybeExcluded).join(", ")}`,
      miss.filter((r) => !reportedFail.includes(r)).length && `outside your preference: ${names(miss.filter((r) => !reportedFail.includes(r))).join(", ")}`,
      unk.length && `not known: ${names(unk).join(", ")}`].filter(Boolean).join("; ")
    : verified ? "ATLAS verified every required rule" : "nothing about the company has been checked");

  // 3. CONFIDENCE in those company facts.
  const m = mandatory.filter((r) => !r.identity), proven = m.filter((r) => known(r) !== "unknown" && r.basis === "proven");
  const conf: Dim<ConfidenceLevel> = conflicts.length ? { level: "conflicting", why: `sources disagree on ${names(conflicts).join(", ")}` }
    : i.atlas.stale ? { level: "stale", why: "the ATLAS verification is out of date" }
    : unanswered.length && m.length && proven.length === m.length ? { level: "partly_verified", why: `every required rule is proven, but not whether it is ${names(unanswered).join(", ")}` }
    : maybeExcluded.length && m.length && proven.length === m.length ? { level: "partly_verified", why: `every required rule is proven, but not whether it matches ${names(maybeExcluded).join(", ")}` }
    : (m.length ? proven.length === m.length : verified) ? { level: "verified", why: "every required rule rests on proven evidence" }
    : proven.length ? { level: "partly_verified", why: `${proven.length} of ${m.length} required rules proven` }
    : met.length || miss.length || reportedFail.length ? { level: "reported_only", why: "only a data provider says so" }
    : { level: "none", why: "no company evidence stored" };

  // 4. BUYING INTENT: the best current signal, never merely the first one linked. Contradicted ones never count.
  const live = i.signals.filter((s) => s.verification !== "contradicted");
  const now = live.filter((s) => (s.status === "recent" || s.status === "this_quarter") && s.verification && INTENT_USABLE.has(s.verification));
  const best = now.find((s) => s.verification === "verified") ?? now[0];
  const intent: Dim<IntentLevel> = best ? { level: best.verification === "verified" ? "confirmed" : "reported", why: `${best.summary ?? "event"} (${best.verification === "verified" ? "two or more sources" : "one source"})` }
    : live.length ? { level: "not_current", why: `stored event is ${live[0].status === "undated" ? "undated" : live[0].status === "old" ? "over 90 days old" : "unconfirmed"}` }
    : { level: "unknown", why: i.signals.length ? "the only stored event is contradicted" : "no event stored; not researched is not a no" };

  // 5-6. PERSON: never part of the order.
  const persona = personaFor(i.buyer.title, i.buyer.personas);
  const buyer: Dim<BuyerLevel> = !i.buyer.title ? { level: "unknown", why: "no person on file" }
    : !i.buyer.personas.length ? { level: "unknown", why: "no buyer persona in the Company Brain" }
    : persona ? { level: i.buyer.role_verified ? "matches_verified" : "matches_reported", why: `"${i.buyer.title}" matches ${persona}` }
    : { level: "other_role", why: `"${i.buyer.title}" matches none of your personas` };
  const contact: Dim<ContactLevel> = !i.contact.on_file ? { level: "unknown", why: "no contact on file" }
    : i.contact.readiness === "blocked" ? { level: "blocked", why: "a stored blocker prevents outreach" }
    : i.contact.readiness === "ready_for_review" ? { level: "ready_for_review", why: "contact checks passed; a person still approves outreach" }
    : { level: "needs_check", why: "a person is on file, but not checked for outreach" };

  // 7. THE DECISION. The card's next step carries it out (orionRecommendations.ts nextAction).
  const decision: OpportunityDimensions["decision"] = out ? { action: "exclude", why: out }
    : !eligible ? { action: "qualify_further", why: conflicts.length || i.atlas.stale ? conf.why
        : reportedFail.length ? [maybeExcluded.length && `verify first: it may match ${names(maybeExcluded).join(", ")}, but only a stored label or text says so`,
          failedRules.length && `check the reported failure: ${names(failedRules).join(", ")}`].filter(Boolean).join("; ")
        : open.length ? `required but not proven: ${names(open).join(", ")}`
        : pending ? "ATLAS verification is pending: not every criterion is confirmed" : "no required rule has been checked" }
    : intent.level === "confirmed" || intent.level === "reported" ? { action: "prioritize_for_review", why: `eligible, with a current reason to act: ${intent.why}` }
    : { action: "research", why: `eligible, but ${intent.why}` };

  const gate = out ? 2 : verified ? 0 : 1; // the ranked list's tiers
  return {
    version: OPPORTUNITY_DIMENSIONS_VERSION,
    company_fit: { level: fit, why: fitWhy, met: names(met), not_met: names([...new Set([...miss, ...reportedFail])]), unknown: names(unk) },
    evidence_confidence: conf, buying_intent: intent, buyer_suitability: buyer, contact_readiness: contact, decision,
    order_key: [gate, { prioritize_for_review: 0, research: 1, qualify_further: 2, exclude: 3 }[decision.action],
      { strong: 0, partial: 1, unknown: 2, weak: 3, not_eligible: 4 }[fit],
      { confirmed: 0, reported: 1, not_current: 2, unknown: 2 }[intent.level], // an old event is no better than none
      { verified: 0, partly_verified: 1, reported_only: 2, none: 3, stale: 3, conflicting: 3 }[conf.level]],
  };
}
export const compareKeys = (a: readonly number[], b: readonly number[]) => { for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return a[k] - b[k]; return 0; };

/** Plain words for the levels: never "strong fit", "qualified" or "verified", which the reply checks reserve. */
const WORDS: Record<string, string> = {
  strong: "matches every criterion on file", partial: "matches some criteria", unknown: "not known", weak: "likely mismatch", not_eligible: "not eligible",
  verified: "proven", partly_verified: "partly proven", reported_only: "reported by a provider only", none: "none", stale: "out of date", conflicting: "conflicting",
  confirmed: "confirmed", reported: "reported by one source", not_current: "not current",
  matches_verified: "matches a buyer persona, role confirmed", matches_reported: "matches a buyer persona, role not confirmed", other_role: "no persona match",
  ready_for_review: "ready for your review", needs_check: "needs a check", blocked: "blocked",
  prioritize_for_review: "prioritize for review", research: "research", qualify_further: "qualify further", exclude: "exclude",
};
export const levelText = (level: string) => WORDS[level] ?? level.replace(/_/g, " ");
/** One line for a prompt, a card or the fallback text. */
export function dimensionsText(d: OpportunityDimensions): string {
  const part = (name: string, x: Dim<string>) => `${name}: ${levelText(x.level)} (${x.why})`;
  return [part("Company fit", d.company_fit), part("Evidence", d.evidence_confidence), part("Buying intent", d.buying_intent),
    part("Buyer", d.buyer_suitability), part("Contact", d.contact_readiness), `Decision: ${levelText(d.decision.action)} (${d.decision.why})`].join("; ");
}
