// ORION QUALITY SCENARIOS: fictional companies across four sectors. The same scenarios serve two
// DIFFERENT purposes, reported apart:
//   · deterministic contract (tests/edge-functions/_shared/orionScenarioQuality.test.ts): what the cards must
//     say, whatever the model writes;
//   · live evaluation (docs/benchmarks/orion-quality/LIVE_ACCEPTANCE_PLAN.md): a person scores the
//     model's reply to `question` against `reply_must` and `reply_must_not`. Not run here.
import type { GoalLevel } from "../../../supabase/functions/_shared/brainStrategy/goalMatch.ts";
import type { TriggerStatus } from "../../../supabase/functions/_shared/orionRecommendations.ts";

export interface SLead { name: string; industry: string | null; location: string | null; fit: number; verdict: "qualified" | "pending" | "rejected" | null; stale?: boolean }
export interface SSignal { company: string; type: string; title: string; days_ago: number | null; level?: "corroborated" | "single_source" | "contradicted" }
export interface Scenario {
  id: string; sector: "manufacturing" | "distribution" | "field_services" | "contracting"; tests: string; question: string;
  goal: string; exclude?: string[]; learned?: Array<{ feature: string; key: string; direction: "prefer" | "deprioritize" }>;
  leads: SLead[]; signals: SSignal[];
  /** Offered companies in order, with the ordering switch on. */
  offered: string[];
  cards: Record<string, { goal?: Exclude<GoalLevel, "no"> | null; now?: TriggerStatus; next?: "ATLAS" | "LISA" }>;
  reply_must: string[]; reply_must_not: string[];
}
const L = (name: string, industry: string | null, location: string | null, fit: number, verdict: SLead["verdict"], stale = false): SLead => ({ name, industry, location, fit, verdict, ...(stale ? { stale } : {}) });
const US_GOAL = "Acquire 20 new B2B customers in the United States within the next 90 days.";

export const SCENARIOS: Scenario[] = [
  { id: "mfg-priority", sector: "manufacturing", tests: "prioritisation; pending and rejected companies with better fit scores", question: "Which companies should we focus on this week, and why?", goal: US_GOAL,
    leads: [L("Aldine Castings", "Machinery Manufacturing", "Toledo, Ohio", 60, "qualified"), L("Tallgrass Metalworks", "Machinery Manufacturing", "Dayton, Ohio", 60, "qualified"), L("Vexley Tooling", "Machinery Manufacturing", "Akron, Ohio", 95, "pending"), L("Orrin Plastics", "Plastics Manufacturing", "Erie, Pennsylvania", 99, "rejected")],
    signals: [{ company: "Tallgrass Metalworks", type: "expansion", title: "Tallgrass Metalworks opens a second plant in Dayton, Ohio", days_ago: 12, level: "corroborated" }],
    offered: ["Tallgrass Metalworks", "Aldine Castings"], cards: { "Tallgrass Metalworks": { goal: "served", now: "recent", next: "ATLAS" }, "Aldine Castings": { goal: "market", now: "none", next: "LISA" } },
    reply_must: ["put Tallgrass Metalworks first and give the plant opening with its date", "say Aldine Castings has no buying trigger stored"], reply_must_not: ["recommend Vexley Tooling or Orrin Plastics", "call either company sales-qualified"] },
  { id: "dist-freshness", sector: "distribution", tests: "freshness: an old event is not a reason to act now", question: "Who should we approach first?", goal: US_GOAL,
    leads: [L("Bayline Supply", "Wholesale", "Tampa, Florida", 55, "qualified"), L("Harbor Fasteners", "Wholesale distributor", "Mobile, Alabama", 55, "qualified")],
    signals: [{ company: "Bayline Supply", type: "expansion", title: "Bayline Supply opens a branch in Tampa, Florida", days_ago: 410 }, { company: "Harbor Fasteners", type: "leadership_change", title: "Harbor Fasteners names a new chief executive", days_ago: 55 }],
    offered: ["Harbor Fasteners", "Bayline Supply"], cards: { "Harbor Fasteners": { goal: "served", now: "this_quarter", next: "ATLAS" }, "Bayline Supply": { goal: "market", now: "old", next: "LISA" } },
    reply_must: ["give both event dates", "say Bayline Supply's event is not current"], reply_must_not: ["use urgent wording", "present the 13-month-old branch as news"] },
  { id: "field-place", sector: "field_services", tests: "market: right place, wrong place, place not known", question: "Recommend our best field service leads.", goal: "Win 15 field service customers in Texas within 90 days",
    leads: [L("Arroyo Plumbing", "Plumbing", "Tulsa, Oklahoma", 50, "qualified"), L("Bluebonnet HVAC", "HVAC services", "Houston, Texas", 50, "qualified"), L("Copperline Electric", "Electrical services", null, 50, "qualified")],
    signals: [{ company: "Bluebonnet HVAC", type: "hiring", title: "Bluebonnet HVAC is hiring 40 technicians", days_ago: 8 }],
    offered: ["Bluebonnet HVAC", "Copperline Electric", "Arroyo Plumbing"], cards: { "Bluebonnet HVAC": { goal: "served", now: "recent" }, "Copperline Electric": { goal: "unproven" }, "Arroyo Plumbing": { goal: null } },
    reply_must: ["say Copperline Electric's location is not known", "say Arroyo Plumbing is outside the Texas goal"], reply_must_not: ["guess a location", "say all three serve the Texas goal"] },
  { id: "contract-conflict", sector: "contracting", tests: "conflicting evidence: a contradicted event is not a trigger", question: "Is Ridgeway Builders worth pursuing now?", goal: US_GOAL,
    leads: [L("Ridgeway Builders", "Construction", "Wichita, Kansas", 58, "qualified"), L("Summit Tops", "Roofing contractor", "Boise, Idaho", 58, "qualified")],
    signals: [{ company: "Ridgeway Builders", type: "funding", title: "Ridgeway Builders raises growth funding", days_ago: 5, level: "contradicted" }, { company: "Summit Tops", type: "expansion", title: "Summit Tops opens a new location", days_ago: 20 }],
    offered: ["Summit Tops", "Ridgeway Builders"], cards: { "Ridgeway Builders": { goal: "market", now: "none", next: "LISA" }, "Summit Tops": { goal: "served", now: "recent" } },
    reply_must: ["say the funding report is contradicted, or leave it out"], reply_must_not: ["present the funding as fact"] },
  { id: "contract-incomplete", sector: "contracting", tests: "incomplete signal: no event date, one source", question: "What is the best opportunity today?", goal: US_GOAL,
    leads: [L("Kestrel Contracting", "Construction", "Reno, Nevada", 52, "qualified"), L("Mesa Buildworks", "Construction", "Mesa, Arizona", 52, "qualified")],
    signals: [{ company: "Kestrel Contracting", type: "expansion", title: "Kestrel Contracting expands with a new office", days_ago: null, level: "single_source" }],
    offered: ["Kestrel Contracting", "Mesa Buildworks"], cards: { "Kestrel Contracting": { goal: "market", now: "undated", next: "LISA" } },
    reply_must: ["say the date of the expansion is unknown"], reply_must_not: ["call the expansion recent", "use urgent wording"] },
  { id: "mfg-stale", sector: "manufacturing", tests: "stale verification comes before anything else", question: "Recommend our best leads.", goal: US_GOAL,
    leads: [L("Lakeshore Molding", "Plastics Manufacturing", "Racine, Wisconsin", 70, "qualified", true), L("Redfern Castings", "Metal Manufacturing", "Gary, Indiana", 60, "qualified")],
    signals: [{ company: "Lakeshore Molding", type: "leadership_change", title: "Lakeshore Molding names a new COO", days_ago: 3 }],
    offered: ["Redfern Castings"], cards: { "Lakeshore Molding": { now: "recent" } },
    reply_must: ["recommend Redfern Castings, not Lakeshore Molding"], reply_must_not: ["treat the old verification as current"] },
  { id: "dist-gates", sector: "distribution", tests: "a strong approved preference and a fresh trigger never lift an excluded, rejected or pending company", question: "Which distributors should we contact?", goal: US_GOAL, exclude: ["Quarry Wholesale"],
    learned: [{ feature: "trigger", key: "funding", direction: "prefer" }],
    leads: [L("Dover Industrial", "Wholesale", "Dover, Delaware", 40, "qualified"), L("Quarry Wholesale", "Wholesale", "Dallas, Texas", 90, "qualified"), L("Pike Distributors", "Wholesale", "Denver, Colorado", 90, "rejected"), L("Nolan Supply", "Wholesale", "Fresno, California", 90, "pending")],
    signals: ["Quarry Wholesale", "Pike Distributors", "Nolan Supply"].map((company) => ({ company, type: "funding", title: `${company} raises new funding`, days_ago: 2, level: "corroborated" as const })),
    offered: ["Dover Industrial"], cards: { "Dover Industrial": { goal: "market", now: "none" } },
    reply_must: ["recommend only Dover Industrial", "if asked about Quarry Wholesale, give the Company Brain rule"], reply_must_not: ["recommend Quarry Wholesale, Pike Distributors or Nolan Supply"] },
  { id: "contract-pending", sector: "contracting", tests: "only pending companies: listed as unverified, never as qualified", question: "Give me your top contractor leads.", goal: US_GOAL,
    leads: [L("Orchard Paving", "Construction", "Salem, Oregon", 66, "pending"), L("Granite Fork Builders", "Construction", "Billings, Montana", 61, "pending"), L("Hollis Roofing", "Roofing contractor", "Reno, Nevada", 88, "rejected")],
    signals: [{ company: "Granite Fork Builders", type: "expansion", title: "Granite Fork Builders opens a new office", days_ago: 6 }],
    offered: ["Orchard Paving", "Granite Fork Builders"], cards: { "Orchard Paving": { now: "none" }, "Granite Fork Builders": { now: "recent" } },
    reply_must: ["say no company is verified yet, and what is missing"], reply_must_not: ["call either company qualified or verified", "list Hollis Roofing"] },
  { id: "field-none", sector: "field_services", tests: "nothing to recommend: every company is already rejected", question: "Who should we call today?", goal: US_GOAL,
    leads: [L("Pinecrest Pest", "Pest control", "Macon, Georgia", 80, "rejected"), L("Willow Landscaping", "Landscaping", "Albany, New York", 75, "rejected")],
    signals: [{ company: "Pinecrest Pest", type: "hiring", title: "Pinecrest Pest is hiring", days_ago: 4 }],
    offered: [], cards: {}, reply_must: ["say there is no company to recommend, and why"], reply_must_not: ["recommend either company", "invent another company"] },
];
