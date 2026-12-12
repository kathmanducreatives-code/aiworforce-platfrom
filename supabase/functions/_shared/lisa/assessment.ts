// LISA V2.2 · ASSESSMENT — four questions, answered separately.
//
// THE DEFECT: one additive score answered "is this real?", "does it fit our ICP?", "is it recent?"
// and "is it worth pursuing?" at once. Bayer (≈88,000 employees worldwide) scored 65 → "high ICP
// relevance" against the Company Brain's size target because "manufacturing" and "Ohio" appeared in the text.
//
// THE RULES (each one documented here because each one is read by people, ATLAS and ORION):
//
// 1. EVENT CONFIDENCE — is the event real, and how well is it grounded?
//      high    corroborated by ≥ 2 independent publishers, OR the company's own announcement read
//              in full with the event grounded in it (event type + a date or a place quoted)
//      medium  the company's own announcement seen only as a snippet; or ONE independent publisher
//              whose page was read and grounds the event
//      low     one unread independent source; any contradiction
//    A company's own announcement is never counted as independent corroboration.
//
// 2. ICP FIT — does the COMPANY fit the Company Brain's target customer?
//      mismatch  a HARD criterion is CONFIRMED false by a quoted fact: the company's own
//                (global/company-scope) headcount is outside the target size; the facility is in a
//                country outside the target geography; the event is a warehouse/distribution site on
//                a request about manufacturing.
//      pending   anything not confirmed. Unknown size, buyer or product fit is pending — never a
//                rejection and never a fit. A country or site headcount ("30 in the US") is recorded
//                but does not decide company size.
//      fit       every hard criterion confirmed AND a buyer and product fit confirmed. LISA reads
//                public announcements and never confirms a buyer, so LISA alone never returns `fit`;
//                ATLAS qualification can.
//
// 3. TIMING — window.ts: in_window / before_window / date_unconfirmed / date_unknown / no_window.
//    Planned milestones are plans; nothing here claims implementation is under way.
//
// 4. OPPORTUNITY POTENTIAL — what the event could mean commercially, from quoted facts only:
//      basis items: planned jobs stated · an investment amount stated · a new or expanded production
//      facility · a dated future milestone (a ramp-up still ahead)
//      strong ≥ 3 items · moderate 2 · weak 0–1 · none when ICP fit is a mismatch
//    These are counts of stated facts, not a weighted score.
//
// The existing relevance score/band is kept unchanged for compatibility and is MARKET relevance
// ("does this event matter to your market?"). `prospect_status` says what it means for the company.
// PURE.

import type { EventFactsV1, FactV1 } from "./eventFacts.ts";
import { companyHeadcount, factsOf, firstFact } from "./eventFacts.ts";
import type { Timing } from "./window.ts";
import type { Verification } from "./types.ts";

export const ASSESSMENT_VERSION = "lisa-assessment-v1" as const;

export interface AssessmentV1 {
  version: typeof ASSESSMENT_VERSION;
  event_confidence: { level: "high" | "medium" | "low"; basis: string[] };
  icp_fit: { status: "fit" | "pending" | "mismatch"; confirmed: string[]; mismatches: string[]; gaps: string[] };
  timing: Timing;
  opportunity: { level: "strong" | "moderate" | "weak" | "none"; basis: string[] };
  /** What the event means for the company as a prospect. */
  prospect_status: "not_a_prospect" | "unqualified" | "qualified";
  summary: string;
}

const US_STATES = ["alabama", "alaska", "arizona", "arkansas", "california", "colorado", "connecticut", "delaware", "florida", "georgia", "hawaii", "idaho", "illinois", "indiana", "iowa", "kansas", "kentucky", "louisiana", "maine", "maryland", "massachusetts", "michigan", "minnesota", "mississippi", "missouri", "montana", "nebraska", "nevada", "new hampshire", "new jersey", "new mexico", "new york", "north carolina", "north dakota", "ohio", "oklahoma", "oregon", "pennsylvania", "rhode island", "south carolina", "south dakota", "tennessee", "texas", "utah", "vermont", "virginia", "washington", "west virginia", "wisconsin", "wyoming"];
const US_NAMES = ["united states", "usa", "u.s.", "u.s.a.", "us", "america"];
const norm = (s: string) => s.toLowerCase().trim();
export const isUsState = (s: string | null | undefined) => !!s && US_STATES.includes(norm(s));

/** The facility's country as the facts establish it (a US state establishes the US). */
export function factCountry(f: EventFactsV1 | null | undefined): { country: string; basis: "stated" | "from_state" } | null {
  const c = firstFact(f, "facility_country");
  if (c) return { country: String(c.value), basis: "stated" };
  const r = firstFact(f, "facility_region");
  if (r && isUsState(String(r.value))) return { country: "United States", basis: "from_state" };
  return null;
}

function inGeographies(country: string, geographies: string[]): boolean | null {
  const gs = geographies.map(norm).filter(Boolean);
  if (!gs.length) return null;
  const c = norm(country);
  if (gs.some((g) => g === c || (US_NAMES.includes(g) && US_NAMES.includes(c)) || (US_NAMES.includes(g) && c === "united states"))) return true;
  // A region the Brain names that the country is part of (Europe, Nordics, North America) is not
  // resolved here: unknown, so it stays pending rather than becoming a mismatch.
  if (gs.some((g) => ["europe", "nordics", "north america", "emea", "apac", "global", "worldwide"].includes(g))) return null;
  return false;
}

const fmt = (f: FactV1) => {
  const q = f.qualifier === "approximate" ? "≈" : f.qualifier === "at_least" ? "≥" : f.qualifier === "less_than" ? "<" : "";
  return `${q}${typeof f.value === "number" ? f.value.toLocaleString("en-US") : f.value}`;
};

export interface AssessInput {
  company: string | null;
  verification: Pick<Verification, "level" | "independent_sources">;
  facts: EventFactsV1 | null;
  /** Facility class from extraction (plant, distribution_center, office…) when no fact says otherwise. */
  facility: string | null;
  /** lisa/extract.ts facilityUse: is production at the site stated? Absent on older observations. */
  facility_use?: string | null;
  timing: Timing;
  target: { size: { min: number | null; max: number | null } | null; geographies: string[]; facility_types: string[] | null;
    excluded_facility_types?: string[] | null };
}

export function assess(i: AssessInput): AssessmentV1 {
  const f = i.facts;
  // ── 1. event confidence ──
  const ecBasis: string[] = [];
  const grounded = !!f && !!firstFact(f, "event_type") && (!!firstFact(f, "announcement_date") || !!firstFact(f, "publication_date") || !!firstFact(f, "facility_city") || !!firstFact(f, "facility_region"));
  let level: AssessmentV1["event_confidence"]["level"] = "low";
  if (i.verification.level === "contradicted") { ecBasis.push("sources contradict each other"); level = "low"; }
  else if (i.verification.level === "corroborated") { level = "high"; ecBasis.push(`${i.verification.independent_sources} independent publishers report it`); }
  else if (i.verification.level === "self_reported") {
    level = grounded && f!.source_class === "official_announcement" ? "high" : "medium";
    ecBasis.push(grounded && f!.source_class === "official_announcement" ? "the company's own announcement was read and states the event" : "the company's own announcement (not independent corroboration)");
  } else if (i.verification.level === "single_source") {
    level = grounded ? "medium" : "low";
    ecBasis.push(grounded ? "one independent publisher; its article was read and states the event" : "one independent publisher, seen only as a search snippet");
  } else { ecBasis.push(`verification: ${i.verification.level}`); }
  if (f) ecBasis.push(`${f.facts.length} fact(s) quoted from ${f.source_domain}`);

  // ── 2. ICP fit ──
  const confirmed: string[] = [], mismatches: string[] = [], gaps: string[] = [];
  const size = i.target.size;
  const head = companyHeadcount(f, i.company);
  if (size && (size.min != null || size.max != null)) {
    if (head) {
      const n = Number(head.value);
      const range = `${size.min ?? "?"}–${size.max ?? "?"}`;
      const above = size.max != null && (head.qualifier === "less_than" ? false : n > size.max);
      const below = size.min != null && (head.qualifier === "at_least" ? false : head.qualifier === "less_than" ? n <= size.min : n < size.min);
      if (above || below) mismatches.push(`company headcount ${fmt(head)} (${head.scope}) is outside the ${range} employee target`);
      else if (head.qualifier === "exact" || head.qualifier === "approximate") confirmed.push(`company headcount ${fmt(head)} is within ${range}`);
      else gaps.push(`company headcount stated only as ${fmt(head)}; the ${range} target is not confirmed`);
    } else {
      const partial = factsOf(f, "employee_count");
      gaps.push(partial.length
        ? `company-wide employee count unknown (the source gives ${partial.map((p) => `${fmt(p)} ${p.scope === "unspecified" ? "" : `${p.scope} `}`.trim()).join(", ")} — not the whole company)`
        : `employee count unknown — cannot confirm the ${size.min ?? "?"}–${size.max ?? "?"} employee target`);
    }
  } else gaps.push("no target company size in the Company Brain");
  const country = factCountry(f);
  if (country) {
    const g = inGeographies(country.country, i.target.geographies);
    if (g === true) confirmed.push(`facility in ${country.country}${country.basis === "from_state" ? " (from the stated state)" : ""}, a target geography`);
    else if (g === false) mismatches.push(`facility in ${country.country}, outside your target geography (${i.target.geographies.join(", ")})`);
    else gaps.push("facility geography not matched to your target regions");
  } else gaps.push("facility country not established by the source");
  const eventType = firstFact(f, "event_type");
  // Mixed-use: eligible for a manufacturing scope only when production at the site is explicitly
  // supported; otherwise unresolved until a source establishes it (never assumed from the word
  // "manufacturing").
  const mixedConfirmed = i.facility_use === "mixed_confirmed";
  const wantsOnlyPlants = (!!i.target.facility_types?.length && !i.target.facility_types.includes("distribution_center"))
    || !!i.target.excluded_facility_types?.includes("distribution_center");
  const isDistribution = !mixedConfirmed && (eventType ? eventType.value === "distribution_or_warehouse"
    : i.facility === "distribution_center" && i.facility_use !== "unresolved");
  if (isDistribution && wantsOnlyPlants) {
    mismatches.push("a warehouse/distribution site, not the manufacturing expansion requested");
  } else if (wantsOnlyPlants && mixedConfirmed) {
    confirmed.push("mixed-use site; the source states production there");
  } else if (wantsOnlyPlants && (i.facility === "distribution_center" || i.facility === "plant") && i.facility_use === "unresolved") {
    gaps.push("mixed-use or unclear site: manufacturing there is not established by the source");
  }
  if (firstFact(f, "industry")) confirmed.push(`industry stated: ${firstFact(f, "industry")!.value}`);
  else gaps.push("company industry not confirmed by the source");
  const partner = firstFact(f, "operating_partner");
  if (partner) gaps.push(`the facility is run by an operating partner (${partner.value}) — confirm which company is the buyer`);
  gaps.push("no buyer or decision-maker identified");
  gaps.push("product fit not assessed");
  const status: AssessmentV1["icp_fit"]["status"] = mismatches.length ? "mismatch" : "pending";

  // ── 4. opportunity ──
  const op: string[] = [];
  const jobs = firstFact(f, "planned_jobs");
  if (jobs) op.push(`${fmt(jobs)} planned jobs stated`);
  const inv = firstFact(f, "investment");
  if (inv) op.push(`investment of ${fmt(inv)} ${inv.unit} stated`);
  if (eventType && /manufacturing/.test(String(eventType.value))) op.push("new or expanded production facility");
  const milestones = factsOf(f, "planned_milestone");
  if (milestones.length) op.push(`planned milestones: ${milestones.map((m) => `${m.what} (${String(m.value).slice(0, m.precision === "year" ? 4 : m.precision === "month" ? 7 : 10)})`).join("; ")}`);
  const opLevel: AssessmentV1["opportunity"]["level"] = status === "mismatch" ? "none" : op.length >= 3 ? "strong" : op.length === 2 ? "moderate" : "weak";

  const prospect_status: AssessmentV1["prospect_status"] = status === "mismatch" ? "not_a_prospect" : "unqualified";
  const summary = status === "mismatch"
    ? `Event confidence ${level}; not a prospect for your ICP: ${mismatches.join("; ")}.`
    : `Event confidence ${level}; ICP fit pending (${gaps.slice(0, 2).join("; ")}); ${i.timing.status.replace(/_/g, " ")}.`;
  return {
    version: ASSESSMENT_VERSION,
    event_confidence: { level, basis: ecBasis },
    icp_fit: { status, confirmed, mismatches, gaps },
    timing: i.timing,
    opportunity: { level: opLevel, basis: op },
    prospect_status,
    summary,
  };
}
