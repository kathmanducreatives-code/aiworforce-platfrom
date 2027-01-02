// WHAT AN AGENT MAY ASK, and what it gets back. An agent names what it needs to KNOW. It never names a provider, an
// address to open or a price: those follow from the rules in planner.ts.

import type { LisaCategory } from "../lisa/types.ts";
import { canonical, sha256 } from "../discoveryProviders/alexandria/policy.ts";
import type { Agent } from "../discoveryProviders/alexandria/catalogue.ts";
import type { CustomerType } from "./customers.ts";
import type { EventView } from "./events.ts";
import type { Identity } from "./identity.ts";

/**
 * 3: the two upper steps of standing.ts need a proven identity, and no unproven address leaves the research as the company's own.
 * Added on 2027-01-02, without a new number because nothing that was there has changed its meaning: the fact `customer_type`,
 * `again`, `customer_type` in the result, and `evidence_id` and `published_about` on a topic source.
 */
export const RESEARCH_CONTRACT = "shared-research-3" as const;

export const FACTS = ["website", "site_proof", "country", "size", "industry", "customer_type", "developments", "event_details", "corroboration", "openings", "filing", "topic_sources", "search_interest"] as const;
export type Fact = typeof FACTS[number];
/** Facts about who the company is and whether it fits. They come first, because they decide whether the rest is worth buying. */
export const FIT_FACTS: ReadonlySet<Fact> = new Set(["website", "site_proof", "country", "size", "industry", "customer_type"]);

export const OBJECTIVES = {
  identify_company: ["website", "site_proof"],
  qualify_company: ["website", "site_proof", "country", "size", "industry", "customer_type"],
  company_developments: ["website", "site_proof", "country", "size", "industry", "developments", "event_details", "corroboration"],
  corroborate_event: ["website", "site_proof", "event_details", "corroboration"],
  company_hiring: ["website", "site_proof", "country", "size", "industry", "openings"],
  content_evidence: ["topic_sources", "search_interest"],
} as const satisfies Record<string, readonly Fact[]>;
export type Objective = keyof typeof OBJECTIVES;

/** What the request, the article or a person says about the company. Kept apart from what any provider says. */
export interface CompanySubject { kind: "company"; name: string; place?: string | null; country?: string | null; linkedin?: string | null; /** Only an address a person gave or that was proven before. */ site?: string | null; other_names?: string[] }
export interface TopicSubject { kind: "topic"; terms: string[]; geo?: string | null }

export type Fit = "fits" | "does_not_fit" | "unknown";
export interface ResearchRequest {
  contract: typeof RESEARCH_CONTRACT;
  workspace_id: string; request_id: string; agent: Agent; objective: Objective; subject: CompanySubject | TopicSubject;
  /** Exactly the facts that are missing. They must belong to the objective. */ need: Fact[];
  category: LisaCategory; watch_titles?: string[];
  /** From the APPROVED Company Brain. `fingerprint` says which version was read. */
  brain: { fingerprint: string | null; excluded_companies: string[]; excluded_sites: string[] };
  /** Ids of evidence the agent already holds. Stored evidence is always read as well. */ evidence: string[];
  window_days: number;
  limits: { usd: number; seconds: number; steps: number };
  /** Source ids this request may use. The switches can only make this list shorter. */ allowed: string[];
  /** False only when a person asked about this very company: then a company that does not fit is still researched. */ only_if_fit: boolean;
  /**
   * market      what happens there is worth knowing even if the company is no customer, or if it is open which company of
   *             that name it is. Allows ONE cheap search of public news in those cases, nothing dearer and nothing more
   * customers   only what helps to qualify a possible customer
   */
  scope: "market" | "customers";
  /**
   * A person wants it looked up once more: questions that were asked before and left something open may be bought again. Part
   * of what is approved. What is known stays known, and a charge that nobody has settled still blocks its question.
   */
  again?: boolean;
}

export type Stop = "answered" | "disabled" | "workspace_not_allowed" | "excluded_by_brain" | "not_a_fit" | "identity_unclear" | "budget" | "time" | "steps" | "nothing_worth_asking" | "charge_unclear" | "price_higher_than_approved" | "provider_stopped";
export interface Used { source: string; facts: Fact[]; outcome: Outcome; usd: number; /** Held at the maximum: the charge is not known. */ held_usd: number; reused: boolean; detail?: string }
/** refused: not sent. failed: sent, and known to have cost nothing. charge_unclear: never counted as free, never sent again. */
export type Outcome = "answered" | "nothing" | "refused" | "failed" | "charge_unclear";
/**
 * Not knowing has different reasons, and they call for different next steps:
 *   answered                   known well enough
 *   found_but_not_settled      something was found and is kept, but it is not certain enough to be the answer
 *   looked_and_found_nothing   the sources answered, and had nothing
 *   could_not_look             a source was asked and gave no usable answer
 *   not_looked                 nothing was asked; `why` says which rule held it back
 */
export type Coverage = "answered" | "found_but_not_settled" | "looked_and_found_nothing" | "could_not_look" | "not_looked";
export interface Missing { fact: Fact; state: Exclude<Coverage, "answered">; why: string }
export interface TopicSource { title: string; url: string; domain: string; excerpt: string; /** Only a day the source states itself. */ published_on: string | null; /** What the search result suggests ("3 weeks ago"). For a person, never as a date. */ published_about?: string | null; /** Its row in the evidence store: the same page with the same words keeps this id. */ evidence_id?: string }
export interface CompanyRecord { name: string; linkedin: string | null; site: string | null; country: string | null; size: { min: number; max: number | null } | null; industry: string | null; source: string; seen_on: string }

export interface ResearchResult {
  contract: typeof RESEARCH_CONTRACT; request_id: string; workspace_id: string; agent: Agent; objective: Objective;
  stop: Stop; answered: Fact[]; missing: Missing[];
  identity: Identity | null; record: CompanyRecord | null; /** Quotations from its own site. No verdict: ATLAS decides. Null: no settled site was read. */ customer_type: CustomerType | null; fit: Fit; events: EventView[]; topics: TopicSource[]; interest: unknown[];
  used: Used[]; spent_usd: number; held_usd: number; /** The stored statements this answer rests on. */ evidence: string[]; left_out: Record<string, number>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, AGENTS: readonly string[] = ["atlas", "lisa", "orion", "lyra"];
const text = (v: unknown, max: number) => typeof v === "string" && v.trim().length >= 2 && v.length <= max;
const texts = (v: unknown, most: number, max: number) => Array.isArray(v) && v.length <= most && v.every((x) => text(x, max));

/** Null when the request can be run. The reason is for a developer; it repeats nothing from the request. */
export function requestProblem(r: ResearchRequest): string | null {
  if (r.contract !== RESEARCH_CONTRACT) return "contract";
  if (!UUID.test(r.workspace_id)) return "workspace_id";
  if (!/^[A-Za-z0-9][A-Za-z0-9:_-]{2,79}$/.test(r.request_id)) return "request_id";
  if (!AGENTS.includes(r.agent)) return "agent";
  if (!Object.hasOwn(OBJECTIVES, r.objective)) return "objective";
  const facts: readonly Fact[] = OBJECTIVES[r.objective];
  if (!r.need.length || r.need.some((f) => !facts.includes(f))) return "need";
  const s = r.subject;
  if (s.kind === "company") {
    if (r.objective === "content_evidence" || !text(s.name, 120)) return "subject";
    if ([s.place, s.country, s.linkedin, s.site].some((v) => v !== undefined && v !== null && !text(v, 200)) || !texts(s.other_names ?? [], 5, 120)) return "subject";
  } else if (r.objective !== "content_evidence" || !texts(s.terms, 5, 80) || !s.terms.length) return "subject";
  if (!Number.isInteger(r.window_days) || r.window_days < 1 || r.window_days > 365) return "window_days";
  const l = r.limits;
  if (!(l.usd >= 0 && l.usd <= 5) || !(l.seconds >= 1 && l.seconds <= 300) || !Number.isInteger(l.steps) || l.steps < 0 || l.steps > 12) return "limits";
  if (r.scope !== "market" && r.scope !== "customers") return "scope";
  return texts(r.allowed, 30, 80) && texts(r.brain.excluded_companies, 2000, 200) && texts(r.brain.excluded_sites, 2000, 200) ? null : "lists";
}

/** What a person approves: this exact question, these sources and these limits. Any change needs a new approval. */
export const approvalHash = (r: ResearchRequest): Promise<string> =>
  sha256(canonical({ contract: r.contract, workspace: r.workspace_id, agent: r.agent, objective: r.objective, subject: r.subject, need: [...r.need].sort(), category: r.category, window: r.window_days, limits: r.limits, allowed: [...r.allowed].sort(), only_if_fit: r.only_if_fit, scope: r.scope, brain: r.brain.fingerprint, ...(r.again ? { again: true } : {}) }));
