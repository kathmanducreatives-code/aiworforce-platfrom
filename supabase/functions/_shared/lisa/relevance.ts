// LISA V2 — RELEVANCE: why does this event matter to THIS customer?
//
// Deterministic and explainable: every point of the score is a reason a person
// can read. Inputs are the shared Company Brain context (the V1 loader — no
// second Brain parser) and the event. Exclusions are checked FIRST and end the
// evaluation. The Brain fingerprint the verdict was computed against is stored
// with it, so a later Brain change is detectable and the verdict is recomputed
// (or shown as outdated) rather than trusted forever.
//
// No model call. No business recommendation beyond a short, category-specific
// next step that never acts on its own.
//
// PURE.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { matchExclusion } from "../brainMemoryModel.ts";
import { normalizeCompany } from "./sourceQuality.ts";
import type { LisaCategory, LisaSignal, Relevance, WatchSubject } from "./types.ts";
import { strategyOf } from "../companyBrainAgentViews.ts";
import { brainShadowEnabled, lisaLexicalGoalWords, shadowGoalRecord, type GoalShadowRecord } from "../brainStrategy/shadow.ts";
import { placesIn, type TriggerType } from "../brainStrategy/concepts.ts";
import { matchGoal } from "../brainStrategy/goalMatch.ts";
import type { RelevanceSubject } from "../brainStrategy/commercialRelevance.ts";

const lc = (s: string) => s.toLowerCase();
const US_STATES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"];
const US_ALIASES = ["united states", "usa", "u.s.", "us", "america"];

/** Does a place mentioned in the event fall inside one of the Brain's geographies? */
export function geographyMatch(place: string | null, geographies: string[]): string | null {
  if (!place || !geographies.length) return null;
  const p = lc(place);
  for (const g of geographies) {
    const gg = lc(g).trim();
    if (!gg) continue;
    if (p.includes(gg)) return g;
    if (US_ALIASES.includes(gg) && US_STATES.some((s) => new RegExp(`\\b${s}\\b`).test(p))) return g;
    if (gg === "nordics" && /\b(norway|sweden|denmark|finland|iceland|oslo|stockholm|copenhagen|helsinki)\b/.test(p)) return g;
    if (gg === "europe" && /\b(germany|france|spain|italy|netherlands|poland|ireland|uk|united kingdom|norway|sweden|denmark|finland)\b/.test(p)) return g;
  }
  return null;
}

const COUNTRIES = ["germany", "france", "spain", "italy", "netherlands", "poland", "ireland", "united kingdom", "england", "scotland", "canada", "mexico", "brazil", "china", "india", "japan", "south korea", "vietnam", "australia", "new zealand", "norway", "sweden", "denmark", "finland", "czech republic", "turkey", "south africa", "singapore", "nepal"];
/** A named country in the place that none of the Brain's geographies covers (null when none is named). */
export function foreignCountry(place: string, geographies: string[]): string | null {
  const p = lc(place);
  const c = COUNTRIES.find((x) => new RegExp(`\\b${x}\\b`).test(p));
  if (!c) return null;
  return geographyMatch(c, geographies) ? null : c.replace(/\b\w/g, (m) => m.toUpperCase());
}

function industryMatch(text: string, industries: string[]): string | null {
  const t = lc(text);
  for (const i of industries) {
    const root = lc(i).replace(/(ing|ers?|s)$/, "");
    if (root.length > 3 && t.includes(root)) return i;
  }
  return null;
}

const WEIGHT: Record<"competitor" | "company", Record<LisaCategory, number>> = {
  competitor: { funding: 25, product_launch: 25, expansion: 20, hiring: 10, leadership_change: 15, technology: 10 },
  company: { expansion: 25, funding: 20, hiring: 15, product_launch: 10, leadership_change: 15, technology: 15 },
};

function whyNow(s: LisaSignal, now: Date): string {
  const d = s.event_date;
  const age = d ? Math.round((now.getTime() - Date.parse(d)) / 86_400_000) : null;
  // Never claim urgency the source does not support: an undated event is "date unknown", never
  // "recently"; and an event is a reason to look, not proof that decisions are being made today.
  const when = age === null ? "on a date the source does not give (how recent it is is unknown)" : age < 0 ? `for ${d}` : age <= 1 ? "in the last day" : age <= 14 ? `${age} days ago` : `on ${d}`;
  const what: Record<LisaCategory, string> = {
    funding: "new capital often leads to new hiring, spend and go-to-market pushes in the following quarters",
    expansion: "a new site often brings new supplier, equipment and hiring decisions",
    product_launch: "a new offering changes how they compete and what buyers compare",
    hiring: "a hiring push shows where they are investing",
    leadership_change: "a new executive usually reviews suppliers, tools and priorities in their first months",
    technology: "a new system changes processes and adjacent purchases around it",
  };
  return `Announced ${when}: ${what[s.category]}.`;
}

/**
 * PROJECT SCALE is a hint about size, never proof: at a target of ≤ 500 employees, a project of $100M+
 * or 500+ jobs is rarely such a company. It lowers the ranking and says so; it never rejects, and the
 * ICP assessment still says "size unknown" (investment and jobs are not a headcount).
 */
export const SCALE_MIN_USD_M = 100, SCALE_MIN_JOBS = 500, SCALE_TARGET_MAX = 500, SCALE_NEAR_CHARS = 200;
export function scaleHint(s: Pick<LisaSignal, "company_name" | "title" | "evidence">, size: { max: number | null } | null | undefined): string | null {
  if (typeof size?.max !== "number" || size.max > SCALE_TARGET_MAX) return null;
  const t = [s.title, ...s.evidence.map((e) => e.excerpt)].join(" | ");
  // Only the figure stated NEXT TO the company is its project: a governor's release also quotes the
  // state's total ("won over $41 billion in private sector investments").
  const first = s.company_name.trim().split(/\s+/)[0] ?? "";
  const names = first.length < 2 ? [] : [...t.matchAll(new RegExp(first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"))].map((m) => m.index!);
  const nearest = (re: RegExp, value: (m: RegExpMatchArray) => number) => [...t.matchAll(re)]
    .map((m) => ({ v: value(m), d: Math.min(Infinity, ...names.map((n) => Math.abs(m.index! - n))) }))
    .filter((x) => x.d <= SCALE_NEAR_CHARS).sort((x, y) => x.d - y.d)[0]?.v ?? 0;
  const usd = nearest(/(?:\$\s?(\d+(?:\.\d+)?)\+?\s?(million|billion|[mb]n?)\b|\b(\d+(?:\.\d+)?)\s?(million|billion) (?:U\.S\. |US )?dollars\b)/gi,
    (m) => Number(m[1] ?? m[3]) * (/^b/i.test(m[2] ?? m[4]) ? 1000 : 1));
  if (usd >= SCALE_MIN_USD_M) return `$${usd >= 1000 ? `${usd / 1000} billion` : `${usd} million`}`;
  const jobs = nearest(/\b(\d[\d,]*)\s+(?:new |additional |more )*jobs\b/gi, (m) => Number(m[1].replace(/,/g, "")));
  return jobs >= SCALE_MIN_JOBS ? `${jobs.toLocaleString("en-US")} jobs` : null;
}

function nextStep(s: LisaSignal, scale: string | null): string {
  if (s.subject_type === "competitor") {
    return {
      funding: `Expect ${s.company_name} to push harder in your market — review your positioning against them and brief your team.`,
      product_launch: `Compare ${s.company_name}'s new offering with yours and update your talking points.`,
      expansion: `Check whether ${s.company_name}'s new location overlaps your target accounts.`,
      hiring: `Watch which teams ${s.company_name} is building; it hints at their next move.`,
      leadership_change: `Note ${s.company_name}'s new leadership; strategy and pricing may shift.`,
      technology: `Note what ${s.company_name} adopted; check how it changes their offer against yours.`,
    }[s.category];
  }
  if (scale) return `Check how many people ${s.company_name} employs before anything else: a project of ${scale} usually means a company far larger than your target.`;
  return {
    expansion: s.company_domain
      ? `Ask ATLAS to check ${s.company_name} (${s.company_domain}) for size, location and industry (approval required before any spend).`
      : `Confirm ${s.company_name}'s website first, then ask ATLAS to check size, location and industry (approval required before any spend).`,
    funding: `Consider ${s.company_name} as an account to research while budgets are being set.`,
    hiring: `Consider whether ${s.company_name}'s hiring creates a need you solve.`,
    product_launch: `Note ${s.company_name}'s launch; it may change what they buy.`,
    leadership_change: `A new leader at ${s.company_name} may be reviewing priorities; ask ATLAS to qualify the company first (approval required).`,
    technology: `${s.company_name} is changing systems; consider whether that creates a need you solve.`,
  }[s.category];
}

export function evaluateRelevance(
  s: LisaSignal, brain: SharedBrainContext | null, watch: Pick<WatchSubject, "kind" | "origin">, now: Date,
  opts: { target_size?: { min: number | null; max: number | null } | null } = {},
): Relevance {
  const scale = s.subject_type === "company" ? scaleHint(s, opts.target_size) : null;
  const base = { why_now: whyNow(s, now), suggested_action: nextStep(s, scale), brain_fingerprint: brain?.fingerprint ?? null, brain_context_id: brain?.context_id ?? null, computed_at: now.toISOString() };
  const text = `${s.title} ${s.description} ${s.evidence.map((e) => e.excerpt).join(" ")}`;
  const place = typeof (s as unknown as { location?: string }).location === "string" ? (s as unknown as { location: string }).location : null;
  const location = place ?? (text.match(/\bin\s+([A-Z][A-Za-z.'-]+(?:[ ,]+[A-Z][A-Za-z.'-]+){0,3})/)?.[1] ?? null);

  // 1. Exclusions end the evaluation.
  if (brain) {
    // Company names compare as identities too ("Ostrava Metals, Inc." excludes "Ostrava Metals").
    const byName = brain.exclusions.companies.find((c) => normalizeCompany(c) !== "" && normalizeCompany(c) === normalizeCompany(s.company_name));
    const hit = byName ? `company ${byName}` : matchExclusion(brain.exclusions, { name: s.company_name, domain: s.company_domain, industry: text, location });
    if (hit) {
      return { ...base, score: 0, band: "excluded", reasons: [`Excluded by your Company Brain (${hit})`], excluded_by: hit,
        why_it_matters: `You asked LISA to skip ${hit}.` };
    }
  }

  const reasons: string[] = [];
  let score = WEIGHT[s.subject_type][s.category];
  reasons.push(`${s.subject_type === "competitor" ? "Competitor" : "Company"} ${s.category.replace("_", " ")} (+${score})`);
  const matters: string[] = [];

  if (s.subject_type === "competitor" || watch.origin === "brain_competitor") {
    score += 20; reasons.push("A competitor in your Company Brain (+20)");
    matters.push(`${s.company_name} is a competitor you track`);
  }
  if (brain && brain.status !== "missing") {
    const ind = industryMatch(text, brain.canonical.target_customer.industries);
    if (ind) { score += 20; reasons.push(`Matches your target industry: ${ind} (+20)`); matters.push(`it is in ${ind}, an industry you sell to`); }
    const geo = geographyMatch(location, brain.canonical.target_customer.geography);
    if (geo) { score += 15; reasons.push(`In your target geography: ${geo} (+15)`); matters.push(`it is in ${geo}, where you sell`); }
    else if (brain.canonical.target_customer.geography.length) {
      // Outside is claimed only for a named foreign country; an unrecognised place is unknown, not a negative.
      const country = foreignCountry(location ?? text, brain.canonical.target_customer.geography);
      if (country) { score -= 15; reasons.push(`Outside your target geography: ${country} is not in ${brain.canonical.target_customer.geography.join(", ")} (−15)`); }
    }
    // The shared contract (brainStrategy/goalMatch.ts): the goal's market AND one of its buying triggers.
    const strategy = strategyOf(brain), subject = goalSubject(s, text, location);
    const goal = strategy.goals.map((g) => ({ text: g.text, m: matchGoal(g, subject, strategy.understanding) })).find((x) => x.m.level === "served");
    if (goal) { score += 10; reasons.push(`Relates to your goal: ${goal.text.slice(0, 60)} — ${goal.m.matched.join(", ")} (+10)`); matters.push(`it relates to your goal "${goal.text.slice(0, 60)}"`); }
  } else {
    reasons.push("No Company Brain: relevance to your business is not known");
  }

  if (s.event_date) {
    const age = (now.getTime() - Date.parse(s.event_date)) / 86_400_000;
    if (age <= 14) { score += 10; reasons.push("Happened in the last two weeks (+10)"); }
    else if (age <= 45) { score += 5; reasons.push("Happened in the last six weeks (+5)"); }
  }
  const v = s.verification.level;
  if (v === "corroborated") { score += 10; reasons.push("Corroborated by independent sources (+10)"); }
  else if (v === "self_reported") { score += 5; reasons.push("Announced by the company itself (+5)"); }
  else if (v === "single_source") { score -= 15; reasons.push("Only one independent source (−15)"); }
  else if (v === "contradicted") { score -= 40; reasons.push("Sources contradict each other (−40)"); }

  if (scale) { score -= 25; reasons.push(`A project of ${scale} is unusual for your target of up to ${opts.target_size!.max} employees; company size not confirmed (−25)`); }

  score = Math.max(0, Math.min(100, score));
  const band: Relevance["band"] = score >= 60 ? "high" : score >= 40 ? "medium" : "low";
  const why_it_matters = matters.length
    ? `Relevant because ${matters.join(", and ")}.`
    : brain && brain.status !== "missing"
      ? "No direct link to your ICP, goals or competitors was found."
      : "LISA cannot judge relevance without a Company Brain.";
  const goal_shadow = brain && brain.status !== "missing" ? lisaGoalShadow(brain, s, text, location) : null;
  return { ...base, score, band, reasons, excluded_by: null, why_it_matters, ...(goal_shadow ? { goal_shadow } : {}) };
}

/** The event as the goal contract reads it. The category IS the trigger type; a contradicted event evidences nothing. */
function goalSubject(s: LisaSignal, text: string, location: string | null): RelevanceSubject {
  return { ref: s.dedupe_key ?? s.company_name, kind: s.subject_type, industry: text, location: placesIn(location).length ? location : text,
    triggers: s.verification.level === "contradicted" ? [] : [s.category as TriggerType] };
}

/**
 * W4 shadow: the retired word rule (any 5+-letter goal word in the event text) beside the contract. Recorded only; never throws.
 */
export function lisaGoalShadow(brain: SharedBrainContext, s: LisaSignal, text: string, location: string | null): GoalShadowRecord | null {
  if (!brainShadowEnabled()) return null;
  try {
    return shadowGoalRecord(strategyOf(brain), goalSubject(s, text, location), (g) => lisaLexicalGoalWords(g.text, text));
  } catch {
    return null;
  }
}
