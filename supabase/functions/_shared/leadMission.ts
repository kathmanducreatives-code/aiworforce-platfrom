// THE CANONICAL LEAD MISSION — one typed object, one authority.
//
// WHAT THIS REPLACES.
//
// A lead request used to travel as FIVE strings — `original_instruction`,
// `input`, `instruction`, `tool_input.query`, `tool_input.user_request` — written
// by different layers and read by different layers. Three separate authorities
// then re-derived intent from whichever string they happened to prefer:
// `routeQualifiedLead` in pilot-chat, `parseLeadEntityIntent` in run-agent, and
// `inferRouteFromRequest` in the route contract.
//
// On TEST task 8af17651-5fa2-48e2-af87-4bc923146243 that cost a whole run. The
// user asked for "founders of SaaS startups"; orchestrate rewrote the step
// instruction to "Find 5 jobs matching: Sales Operations OR ..."; the rewrite
// carries no company-stage word; route inference preferred it and resolved
// `general_company_first`. The preview card still showed the user's own sentence,
// because it reads a different carrier. Nothing was logged as wrong.
//
// A mission is INTERPRETED ONCE and then executed. `original_user_query` is
// immutable and is never the thing a planner rewrites.
//
// WHAT THIS DOES NOT REPLACE.
//
// The good contracts stay where they are and are imported, not copied:
//   * `companyBrainEffectivePolicy` still owns constraint compilation and is the
//     only place that decides what the Brain may tighten.
//   * `hiringActorCatalog` still owns Actor ids, enums and input limits.
//   * `companyFirstStages` still owns stage semantics and the fit gate.
//   * `hiringRouteContract` keeps its closed source sets for legacy tasks.
// This module owns the MISSION and nothing else.
//
// PURE. No network, provider, model or database access.

import { canonicalJson, sha256Hex } from "./planHash.ts";
import type { CapabilityId } from "./leadCapabilityGraph.ts";
import {
  readSignalsFromQuery,
  type SignalEvent, type SignalQualifier, type SignalSubject,
} from "./missionSignalDescriptor.ts";

export const LEAD_MISSION_VERSION = "lead-mission-v1" as const;

// ------------------------------------------------------------ provenance ----

/**
 * WHERE A FIELD CAME FROM. Ordered by authority, strongest first.
 *
 * This exists so "the Brain quietly added Recruiting Agencies" is a question with
 * an answer rather than an argument. Every field the gates enforce carries one.
 */
export const PROVENANCE_ORDER = [
  "explicit_user_request",
  "workflow_edit",
  // P3 freeze: a Company Brain value the workspace ENFORCES on every mission
  // (explicit numeric size, compiled by `compileEffectiveCompanyPolicy`). Same
  // precedence as the Brain; different meaning — hard, not a preference.
  "company_brain_policy",
  "company_brain",
  "system_default",
  "gpt_inference",
] as const;

export type FieldProvenance = typeof PROVENANCE_ORDER[number];

/** Lower index = stronger. A weaker source may FILL a field, never overwrite it. */
export function provenanceRank(p: FieldProvenance): number {
  const i = PROVENANCE_ORDER.indexOf(p);
  return i < 0 ? PROVENANCE_ORDER.length : i;
}

export function outranks(a: FieldProvenance, b: FieldProvenance): boolean {
  return provenanceRank(a) < provenanceRank(b);
}

// --------------------------------------------------------------- mission ----

export type TargetEntity = "company" | "person" | "job";

export type MissionType =
  | "qualified_lead_sourcing"
  | "company_research"
  | "job_research"
  | "known_company_enrichment";

export type RequestedOutput =
  | "contact_ready_leads"
  | "qualified_companies"
  | "job_listings"
  | "enriched_companies"
  /**
   * Social posts/comments as the requested artefact — "find LinkedIn posts
   * where founders complain about outbound".
   *
   * R1's gold fixture `social-01` had to record `output_intent: null` because
   * the contract could not express this, and noted that picking the nearest
   * wrong value is how a request with no executable provider becomes a
   * confident plan. The value exists now so the mission can state the request
   * honestly. It does NOT imply a provider exists: discovery for it is R3.
   */
  | "social_posts";

/**
 * IS THE COMPANY ITSELF THE THING THE USER ASKED FOR?
 *
 * ── WHY THIS IS A FUNCTION AND NOT A LITERAL AT TWO CALL SITES ─────────────
 *
 * It was a literal at one. `leadCapabilityEngine` decided how many rows a run
 * had to persist with an inline
 * `mission.requested_output === "qualified_companies"`, and quota counted
 * `qualified_company_keys` — the companies the Company Brain passed. But
 * `buildCompanyRowPersistencePlan`, which writes those same companies, never
 * received the mission and stamped every row `verdict: NEEDS_REVIEW`,
 * `quota_eligible: false`, on the reasoning that only a verified PERSON can be
 * quota-eligible.
 *
 * Both halves were internally consistent and they disagreed. Run e93380bd
 * counted 5 of 5 qualified, stopped on `quota_met` and reported SATISFIED,
 * while all five rows it wrote say `company_brain_status: "qualified"` beside
 * `quota_eligible: false` — so the Workbench, reading the rows, showed
 * Qualified 0 / In review 5 for a run the engine called complete.
 *
 * One function, read by the counter and by the writer, is what stops the two
 * from drifting again.
 *
 * ── AND WHY ONLY `qualified_companies` ─────────────────────────────────────
 *
 * `enriched_companies` is deliberately NOT here. The engine counts contact
 * identities for it, so a company row on an enrichment mission does not reach
 * quota and must not claim to. This predicate says exactly what the quota rule
 * says and nothing more.
 */
export function companyIsTheDeliverable(
  mission: { requested_output?: string | null } | null | undefined,
): boolean {
  return mission?.requested_output === "qualified_companies";
}

/**
 * HOW an opportunity is discovered and proven — not where the pipeline starts.
 *
 * Deliberately NOT `company_first`/`person_first`/`job_first`. That enum
 * described which entity the pipeline happened to touch first, which is an
 * implementation detail of one execution path; these describe the RESEARCH
 * SHAPE, which is what the user's sentence actually determines and what the
 * model can reason about.
 *
 * `multi_signal` is not a catch-all: it means the request requires two or more
 * of the others to hold TOGETHER (eval case `multi-01`, "recently funded AND
 * hiring SDRs"), which is a different question from either alone.
 *
 * Final output is always normalised to a COMPANY regardless of strategy.
 *
 * ── THIS IS THE CANONICAL RESEARCH VOCABULARY ──────────────────────────────
 *
 * `leadResearchPlaybooks.selectResearchPlaybooks` dispatches on it, one strategy
 * to one playbook, and two neighbouring vocabularies are deliberately NOT this
 * one:
 *
 *   `required_signals[].type` is OPEN and larger. A signal is a research shape
 *   only when there is a source you can search to ENUMERATE companies that have
 *   it — hiring and funding. `expansion`, `leadership_change` and `technology`
 *   are QUALIFIERS: things you prove about companies discovered some other way,
 *   which is why the registry gives expansion a *_verification stage. Promoting
 *   every signal type to a strategy is the thirty-name taxonomy
 *   `leadCapabilityGraph`'s header rejects. See `SIGNAL_RESEARCH_ROLES`.
 *
 *   `directives.source_strategy` is an EXECUTION PREFERENCE — which approved
 *   source to reach for first — not a research shape. See
 *   `SOURCE_STRATEGY_IMPLIED_SHAPE`.
 */
export const MISSION_STRATEGIES = [
  "hiring",
  "funding",
  "social",
  "news",
  "supplied_company",
  "multi_signal",
] as const;
export type MissionStrategy = typeof MISSION_STRATEGIES[number];

export function isMissionStrategy(s: string): s is MissionStrategy {
  return (MISSION_STRATEGIES as readonly string[]).includes(s);
}

/**
 * The count used for execution when the request states none.
 *
 * Separate from `requested_count` on purpose: the mission records what the USER
 * asked for, and null means they asked for nothing. Execution still needs a
 * number, so it applies this — see {@link effectiveRequestedCount}. Collapsing
 * the two is what made "the user said 5" indistinguishable from "we assumed 5".
 */
export const DEFAULT_REQUESTED_COUNT = 5;

/**
 * The number execution should use. Applies a default only when none was asked for.
 *
 * SUPPLIED COMPANIES ARE THE COUNT (RC08). "Check whether LlamaIndex has an open
 * sales role" names one company and states no number; the default of 5 made a
 * YES end `search_exhausted` "1 of 5" (quality run 2026-10-06). When the
 * mission names its companies, the request is exactly those companies. The
 * mission still records the honest null.
 */
export function effectiveRequestedCount(
  m: Pick<LeadMissionV1, "requested_count"> & { company_profile?: { known_companies?: readonly string[] } | null },
): number {
  if (m.requested_count != null) return m.requested_count;
  const supplied = m.company_profile?.known_companies?.length ?? 0;
  return supplied > 0 ? supplied : DEFAULT_REQUESTED_COUNT;
}

/**
 * One key per company a person would call the same name: case, spaces,
 * punctuation and symbols ignored ("Llama Index" = "LlamaIndex").
 *
 * Every Unicode letter, number and combining mark is kept — never transliterated,
 * never stripped of accents. An ASCII-only key emptied "Яндекс" and
 * "株式会社メルカリ" (the company was dropped and a direct check became paid
 * discovery) and folded "Ödeon" into "Deon" (PR #34 review).
 */
export function suppliedCompanyKey(name: string): string {
  return name.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, "");
}

/**
 * Supplied company names with spelling variants of one name removed; the first
 * spelling is kept (RC08). A name with no letters or numbers to key on is never
 * dropped: it stays, as its own company, matched only by its exact spelling.
 */
export function dedupeSuppliedCompanies(names: readonly string[]): string[] {
  const seen = new Set<string>();
  return names.filter((n) => {
    const raw = n.normalize("NFC").trim();
    if (!raw) return false;
    const k = suppliedCompanyKey(raw) || `\u0000${raw}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface MissionSignal {
  /** e.g. "hiring", "funding", "expansion", "leadership_change", "technology". */
  type: string;
  role_families?: string[];
  timeframe_days?: number;

  // ── THE STRUCTURED READING ────────────────────────────────────────────────
  //
  // `type` alone cannot hold what a B2B requirement actually says. These three
  // fields carry the rest, and `type` is kept as their alias so every existing
  // `s.type === "hiring"` comparison in the lead path keeps working unchanged.
  //
  // Optional because a mission may arrive from an older persisted record or a
  // hand-built fixture. Absent, the mission behaves exactly as it did before;
  // present, `subject` and `qualifier` are what stop a leadership post being
  // mistaken for a company post and an enterprise-seller role being mistaken
  // for any open role at all. See `missionSignalDescriptor`.

  /** WHAT HAPPENED. Always equal to `type` when present. */
  event?: SignalEvent;
  /** TO WHOM — company, or a person at it. Person subjects need identity first. */
  subject?: SignalSubject;
  /** ABOUT WHAT — role, topic, region, round. Narrows the event, never widens it. */
  qualifier?: SignalQualifier;
  /** The user's own words for this requirement. */
  phrase?: string;
}

/**
 * THE MACHINE VOCABULARY FOR `MissionSignal.type`.
 *
 * `type` is compared with `===` in six places across the lead path
 * (`leadCapabilityEngine`, `leadEntityIntent`, `leadMissionCompiler`,
 * `leadCommercialPrequalification`'s caller) and looked up by key in two more
 * (`SIGNAL_RESEARCH_ROLES`, `SIGNAL_SYNONYMS`). That makes it an ENUM, not
 * prose — and until now nothing said so.
 *
 * TEST run 486928e8 is what an unstated enum costs. GPT compiled "Find 10
 * qualified AI startups in the US currently hiring" into
 * `required_signals: [{ type: "currently hiring" }]`. Every one of those
 * comparisons is false against that string, so the run's ONLY signal was
 * invisible to the hiring-aware code: coverage called it "unrecognised", no
 * source was selected for it, and the commercial-roles rule excluded all 100
 * discovered companies. Two runs earlier the same day GPT had said "hiring" —
 * the free-text field is not even stable between calls, which is the proof
 * that it must be normalized rather than trusted.
 *
 * Kept beside `MissionSignal` so the type and its legal values are one
 * statement. `signalVocabularyAlignment.test.ts` asserts this list still
 * covers `SIGNAL_RESEARCH_ROLES`.
 */
export const MISSION_SIGNAL_TYPES = [
  "hiring",
  "funding",
  "expansion",
  "leadership_change",
  "technology",
  "product_launch",
] as const;
export type MissionSignalType = typeof MISSION_SIGNAL_TYPES[number];

/**
 * Reduce a signal phrase to the vocabulary above, or leave it alone.
 *
 * NOT an interpreter. It normalizes separators and case, then accepts a phrase
 * ONLY when it contains a vocabulary term as a whole word — "currently hiring"
 * and "actively_hiring" are the word `hiring` with an adverb attached, and
 * reading them as `hiring` is spelling, not inference.
 *
 * An unmatched phrase is returned VERBATIM (trimmed). That matters: the
 * downstream coverage report says "X is not a signal this system recognises",
 * and that sentence must keep naming what the model actually asked for. This
 * function exists to stop the vocabulary breaking, never to make an
 * unrecognised signal look recognised.
 */
export function canonicalSignalType(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) return trimmed;
  const normalized = trimmed.toLowerCase().replace(/[\s-]+/g, "_");
  for (const term of MISSION_SIGNAL_TYPES) {
    if (normalized === term) return term;
  }
  for (const term of MISSION_SIGNAL_TYPES) {
    // Whole-word (underscore-delimited) containment only. `hiring` matches
    // `currently_hiring` and `hiring_signal`; it does NOT match `rehiring`,
    // where the term is a fragment of a different word.
    if (new RegExp(`(^|_)${term}($|_)`).test(normalized)) return term;
  }
  return trimmed;
}

/** Does this signal ask for hiring evidence, whatever wording produced it? */
export function isHiringSignal(signal: Pick<MissionSignal, "type">): boolean {
  return canonicalSignalType(signal?.type ?? "") === "hiring";
}

/**
 * EVIDENCE THIS SYSTEM HAS NO WORD FOR.
 *
 * ── WHY A TABLE OF THINGS WE CANNOT DO ──────────────────────────────────────
 *
 * `MISSION_SIGNAL_TYPES` is the whole vocabulary, and a request that falls
 * outside it does not fail — it DISAPPEARS. "Find logistics companies showing
 * GTM headcount growth" parsed to `required_signals: []`, and a mission with no
 * signals is fully covered by definition, so the run reported complete success
 * at answering a question it had discarded. Ten structural missions were tried
 * and every one of them reported `fully_covered: true`, including three whose
 * entire requirement had vanished.
 *
 * The fix is not to invent types for these. A type with no evidence semantics
 * and no Actor is the fake support this architecture exists to refuse. The fix
 * is to RECORD THE MISS: the mission keeps a plain-language note of what it was
 * asked for and could not represent, and coverage refuses to call itself
 * complete while any note is present.
 *
 * Each entry names the EVIDENCE, not the phrasing, because that sentence is
 * shown to a user who then knows what they would need for the request to be
 * answerable.
 *
 * DETECTION ONLY. Nothing here routes, selects an Actor, or implies a
 * capability — matching a pattern produces a sentence and nothing else.
 */
const UNREPRESENTABLE_EVIDENCE: ReadonlyArray<readonly [RegExp, string]> = Object.freeze([
  // ── WHAT GRADUATED, AND WHY THIS LIST SHRANK ──────────────────────────────
  //
  // This table used to carry comments, leadership posts, company posts and
  // headcount growth. All four are now REPRESENTABLE: `SIGNAL_EVENTS` has
  // `post`, `comment` and `headcount_change`, and `SignalSubject` separates a
  // company posting from its CEO posting.
  //
  // Keeping them here would have been actively misleading. The flagship's
  // leadership requirement is read, structured and reported as a capability
  // gap with its own reason — and the stale note said, in the same shortfall,
  // that the requirement "was not represented in this mission at all". Two
  // sentences about one requirement, one of them false.
  //
  // Representation and support are different questions. A represented
  // requirement with no source is a capability gap, which
  // `actorEvidenceCapability` reports precisely. This table is only for
  // evidence the vocabulary cannot express AT ALL, so that a genuinely novel
  // request still cannot vanish into a mission with no signals.
  [/\breviews?\b|\bratings?\b|\bglassdoor\b|\btrustpilot\b|\bg2\b/,
   "public reviews or ratings — no registered source returns review data, and there is no signal type for it"],
  [/\bemployee (?:sentiment|satisfaction|morale)\b|\bculture score\b/,
   "employee sentiment — nothing registered measures it and no signal type expresses it"],
  [/\bweb ?traffic\b|\bvisitors?\b|\bpage ?views?\b|\bsimilarweb\b/,
   "web traffic or audience size — no registered source returns it"],
  [/\bchurn\b|\brevenue\b(?!\s+operations)|\barr\b|\bmrr\b|\bprofitab\w*\b/,
   "financial performance such as revenue, ARR or churn — no registered source returns company financials"],
]);

/**
 * Requirements the vocabulary cannot express, as user-legible sentences.
 *
 * Reads the user's own sentence and nothing else. Returns an empty array when
 * everything asked for is representable — which is the common case and must
 * stay cheap.
 */
export function unrepresentableEvidence(query: string): string[] {
  const t = String(query ?? "").toLowerCase();
  const out: string[] = [];
  for (const [re, description] of UNREPRESENTABLE_EVIDENCE) {
    if (re.test(t) && !out.includes(description)) out.push(description);
  }
  return out;
}

export interface MissionCompanyProfile {
  business_models: string[];
  verticals: string[];
  stages: string[];
  locations: string[];
  /** The interpreting model's location meaning; absence is unspecified, never HQ proof. */
  geography_scope?: "headquarters" | "presence";
  employee_range?: { min?: number; max?: number };
  /** Supplied domains/names. Non-empty means discovery is SKIPPED. */
  known_companies?: string[];
}

export interface MissionDecisionMakers {
  roles: string[];
  current_employment_required: boolean;
}

/**
 * The interpreting model's JUDGEMENT about the query, carried forward whole.
 *
 * Optional, because a deterministically-parsed mission has none. Present, it is
 * what every later stage must obey instead of re-deriving its own idea of what
 * the query wanted — the failure this whole compiler exists to remove.
 *
 * Deliberately NOT part of `missionHash`. The hash answers "is this the same
 * question?", and the question is the query, profile, signals and capabilities.
 * Directives are guidance about how to judge the answer; folding them in would
 * invalidate the resume state of every run whose guidance was reworded.
 */
export interface MissionDirectives {
  preferred_signals: string[];
  adjacent_signals: string[];
  excluded_signals: string[];
  required_evidence: string[];
  allowed_broadening: {
    role_families: string[];
    company_types: string[];
    geographies: string[];
    employee_range: { min: number | null; max: number | null };
  };
  disallowed_broadening: string[];
  evaluation_instructions: string;
  source_strategy: string[];
  requested_contact_ready_count: number | null;
  founder_unlock_recommended: boolean;
  /**
   * COST VERSUS DEPTH, expressed abstractly.
   *
   * The model and the user may influence how thoroughly a mission is pursued
   * WITHOUT naming a provider. Code reads this to choose among the Actors
   * already approved for a capability — which preserves the containment
   * property the whole design rests on: there is no field anywhere in which a
   * model can say "use memo23".
   */
  execution_preference?: ExecutionPreference;
}

export type ExecutionPreference = "economical" | "balanced" | "thorough";

export const EXECUTION_PREFERENCES: readonly ExecutionPreference[] =
  ["economical", "balanced", "thorough"];

export interface LeadMissionV1 {
  version: typeof LEAD_MISSION_VERSION;
  /**
   * WHY THIS RUN EXISTS, and therefore how it ends.
   *
   * `sourcing` (the default, and the value assumed whenever this is absent)
   * ends by turning qualified companies into leads. `monitoring` ends at
   * `signal_events` and must never write a lead row — a company that showed a
   * hiring signal is not thereby a prospect somebody asked to pursue, and a
   * workspace watching its ICP would otherwise accumulate a pipeline it never
   * requested.
   *
   * OPTIONAL so every existing mission, persisted checkpoint and hand-built
   * fixture keeps its exact behaviour without being rewritten. Read through
   * `missionObjective()` in `monitoringMission.ts`, which owns the default.
   *
   * Deliberately NOT part of `missionHash`: a monitoring run and a sourcing run
   * over the same cohort ask the same providers the same questions, so they
   * share checkpoint identity and neither re-buys what the other already has.
   */
  mission_objective?: "sourcing" | "monitoring";
  /** IMMUTABLE. The user's words, never a planner rewrite. */
  original_user_query: string;
  mission_type: MissionType;
  target_entity: TargetEntity;
  requested_output: RequestedOutput;
  /**
   * What the USER asked for. NULL means they asked for no particular number.
   *
   * Was non-nullable, which made "the user said 5" and "we assumed 5"
   * indistinguishable in the contract — `field_provenance.requested_count` was
   * the only place the difference survived, and nothing downstream read it.
   * Execution applies {@link DEFAULT_REQUESTED_COUNT} via
   * {@link effectiveRequestedCount}; the mission keeps the honest answer.
   */
  requested_count: number | null;

  company_profile: MissionCompanyProfile;
  required_signals: MissionSignal[];
  /**
   * What the request asked for that this system has no vocabulary for.
   *
   * Plain sentences, from {@link unrepresentableEvidence}. Non-empty means the
   * mission is KNOWN to be incomplete: `coverMissionSignals` will not report
   * full coverage while any entry is present, so a discarded requirement can no
   * longer be mistaken for a satisfied one.
   *
   * Deliberately NOT part of `missionHash`. It is derived from
   * `original_user_query`, which the hash already covers, so including it would
   * add no identity and would invalidate every stored checkpoint the first time
   * a sentence here is reworded.
   */
  unrepresented_requirements?: string[];
  decision_makers: MissionDecisionMakers;
  /**
   * How this opportunity is to be discovered and proven. Empty means the model
   * proposed none and execution falls back to whatever the capability graph
   * derives from signals — the pre-R2 behaviour, unchanged.
   */
  strategies?: MissionStrategy[];

  hard_constraints: Record<string, unknown>;
  soft_preferences: Record<string, unknown>;

  required_capabilities: CapabilityId[];
  prohibited_capabilities: CapabilityId[];

  field_provenance: Record<string, FieldProvenance>;
  /**
   * P5.2 — COMPANY BRAIN REFINEMENTS OF A FIELD THE USER CLOSED.
   *
   * The user said "B2B SaaS"; the Brain says "B2B SaaS (founder-led or small
   * teams)". The user's value stays exactly as stated and stays hard; the
   * Brain's extra words are recorded HERE and derive a `target` criterion
   * sourced to the Brain. They can rank a company, never reject one.
   *
   * Not part of `missionHash`: like `criteria`, they are a reading of the
   * Brain beside the question, not the question itself.
   */
  brain_refinements?: BrainRefinement[];
  confidence: number;
  /** Set only on the model-compiled path. See {@link MissionDirectives}. */
  directives?: MissionDirectives;
  /**
   * WHICH BUILD COMPILED THIS MISSION, and which contract generation it speaks.
   *
   * Carried on the mission itself because the mission is the object that
   * actually travels pilot-chat → orchestrate → run-agent. Anything stored
   * beside it can be dropped by an intermediate hop; this cannot.
   *
   * Deliberately NOT part of `missionHash` — the hash answers "is this the same
   * question?", and redeploying the planner does not change the question.
   */
  planner_runtime?: Record<string, unknown>;
  lead_intelligence_contract_version?: string;
  /**
   * DID THE MODEL ACTUALLY CONTRIBUTE TO THIS MISSION?
   *
   * `compileLeadMission` emits a `directives` object even when no proposal was
   * supplied, so `directives != null` proves the compiler ran — not that the
   * model did. Live task dc87ffa1 carried directives, a hiring signal and
   * confidence 0.6: structurally canonical, deterministically compiled.
   *
   * This is `CompiledMissionResult.parser_source` carried onto the mission, so
   * one persisted row answers the question. `gpt_validated` / `gpt_repaired`
   * mean the model contributed; `deterministic_fallback` means it did not.
   *
   * Not part of `missionHash`: how a mission was compiled does not change what
   * was asked.
   */
  mission_parser_source?: "gpt_validated" | "gpt_repaired" | "deterministic_fallback";

  // ── R1: CONSTRAINTS THE MISSION PREVIOUSLY COULD NOT CARRY ─────────────────
  //
  // Each of these existed only as regex output on the OTHER mission shape
  // (`LeadStrategyMission` in leadStrategyContract.ts, populated from
  // jobSearchSpec.ts). A request's hardest constraints therefore never reached
  // the canonical, persisted, spend-gating mission at all.
  //
  // All optional: every existing constructor and persisted row stays valid, and
  // readers treat absent as "not stated" rather than as false.

  /**
   * The request explicitly forbade widening — "exactly N", "strictly", "only",
   * "do not broaden". A broadening round that ignores this is not a style
   * difference; it answers a different question than the one asked.
   */
  no_broadening_requested?: boolean;
  /**
   * The literal role/signal words the user typed ("RevOps", "SDR"), verbatim
   * rather than mapped to a taxonomy key — the mapping is exactly where the
   * user's actual words were being lost.
   */
  required_signal_terms?: string[];
  /**
   * Actions the request forbids, in its own words: "do not send outreach", "do
   * not invent contacts". About what may be DONE, not what to look for.
   */
  prohibitions?: string[];
  /**
   * The geography was STATED by the user rather than inferred from workspace
   * context. A hard geography may never be widened; a soft one may.
   */
  geography_is_hard?: boolean;
  /**
   * What the interpreting model believed the user asked to RECEIVE.
   *
   * AUTHORITATIVE as of R2's cutover, and therefore usually EQUAL to
   * `requested_output` — `proposalToMissionCandidate` supplies one from the
   * other, and `target_entity` / `mission_type` are derived from it rather than
   * parsed again. It used to be recorded and ignored while a marker table in
   * this file overwrote all three, which meant the model interpreted every
   * field except the ones that decide what the run is for.
   *
   * It is still carried separately because the two are not the same claim:
   * this is what the MODEL said, `requested_output` is what the mission
   * EXECUTES, and a mission compiled without a model (the deterministic
   * workspace path) has the second and not the first.
   *
   * READ `requested_output`. This field is provenance.
   */
  proposed_output_intent?: RequestedOutput;

  // ── P1: THE CANONICAL MEANING ──────────────────────────────────────────────
  //
  // Hard / target / opportunity-signal / hypothesis criteria, each with its
  // source, window and confidence, plus the canonical signal kinds and every
  // correction the semantic pass made to the carriers above. Produced by
  // `compileMissionSemantics` (missionCriteria.ts) when a mission is compiled,
  // and re-derived after any Company Brain merge.
  //
  // Optional: missions compiled before P1 have neither, and every reader
  // derives criteria on the fly. NOT part of `missionHash` — they restate the
  // question the hashed fields already ask.
  criteria?: import("./missionCriteria.ts").MissionCriterion[];
  /** S3: present ⇒ `criteria` are the frozen, approved meaning (missionCriteriaReader.ts). */
  criteria_contract_version?: string;
  /** S3: fingerprint of the criteria and the fields they were derived from. */
  criteria_fingerprint?: string;
  /** S5: "migration" when a stored mission was frozen at its production meaning (option A). */
  criteria_freeze_origin?: "migration";
  /** S4: the model's validated understanding (contract v3), read by the criteria derivation. */
  understanding?: import("./missionUnderstanding.ts").ValidatedUnderstanding;
  mission_semantics?: import("./missionCriteria.ts").MissionSemanticsRecord;
}

/** Structural guard. Used to decide mission-path vs legacy-carrier path. */
export function isLeadMissionV1(x: unknown): x is LeadMissionV1 {
  if (!x || typeof x !== "object") return false;
  const m = x as Record<string, unknown>;
  return m.version === LEAD_MISSION_VERSION &&
    typeof m.original_user_query === "string" &&
    m.original_user_query.trim().length > 0 &&
    typeof m.company_profile === "object" && m.company_profile !== null &&
    Array.isArray(m.required_capabilities);
}

/** Stable identity of a mission, for idempotency and drift detection. */
export async function missionHash(m: LeadMissionV1): Promise<string> {
  return await sha256Hex(canonicalJson({
    v: m.version,
    q: m.original_user_query,
    t: m.mission_type,
    e: m.target_entity,
    o: m.requested_output,
    n: m.requested_count,
    c: m.company_profile,
    s: m.required_signals,
    d: m.decision_makers,
    rc: [...m.required_capabilities].sort(),
    pc: [...m.prohibited_capabilities].sort(),
  }));
}

// ---------------------------------------------- deterministic parsing -------
//
// The FALLBACK interpreter, and the reference the model is validated against. It
// reads only the user's own sentence — never a rewrite — so it cannot reproduce
// the failure this module exists to remove.

const STAGE_MARKERS = [
  "yc", "y combinator", "ycombinator", "startup", "start-up", "early stage",
  "early-stage", "seed stage", "seed-stage", "venture backed", "venture-backed",
  "pre-seed", "series a", "founding team",
];

const FOUNDER_MARKERS = ["founder", "co-founder", "cofounder", "ceo", "owner"];

const VERTICAL_MARKERS: ReadonlyArray<[RegExp, string]> = [
  [/\bb2b saas\b/, "b2b saas"],
  [/\bai saas\b/, "ai saas"],
  [/\bsaas\b/, "saas"],
  [/\bfintech\b/, "fintech"],
  [/\bcyber ?security\b/, "cybersecurity"],
  [/\bhealth ?tech\b/, "healthtech"],
  [/\be-?commerce\b/, "ecommerce"],
  [/\bmanufactur\w*\b/, "manufacturing"],
  [/\bindustrial\b/, "industrial"],
  [/\brecruiting agenc\w*\b/, "recruiting agencies"],
];

const ROLE_FAMILY_MARKERS: ReadonlyArray<[RegExp, string]> = [
  [/\bsales operations\b|\bsales ops\b/, "sales_ops"],
  [/\brevenue operations\b|\brev ?ops\b/, "rev_ops"],
  [/\bgtm operations\b|\bgtm ops\b/, "gtm_ops"],
  [/\bmarketing operations\b/, "marketing_ops"],
  [/\bcustomer success\b/, "customer_success"],
  [/\bsdr\b|\bbdr\b/, "sdr"],
  [/\bengineer\w*\b/, "engineering"],
];

// ── GEOGRAPHY, INCLUDING THE ADJECTIVE FORMS ────────────────────────────────
//
// "European companies" and "German companies" are how people actually write a
// location, and neither matched: `\beurope\b` fails on "european", and Germany
// was absent from the table entirely. Both requests therefore reached the
// geography gate with NO location — the constraint the user stated most plainly
// was the one silently dropped.
//
// Adjective and country forms are listed beside the noun they resolve to, so
// one entry owns one place and the canonical value cannot drift between them.
const GEO_MARKERS: ReadonlyArray<[RegExp, string]> = [
  [/\bunited states\b|\busa\b|\bu\.s\.\b|\bus\b|\bamerican?\b/, "United States"],
  [/\beurope(?:an)?\b|\beu\b|\bemea\b/, "Europe"],
  [/\bunited kingdom\b|\buk\b|\bbritish\b|\bbritain\b/, "United Kingdom"],
  [/\bgermany\b|\bgerman\b/, "Germany"],
  [/\bfrance\b|\bfrench\b/, "France"],
  [/\bnetherlands\b|\bdutch\b/, "Netherlands"],
  [/\bspain\b|\bspanish\b/, "Spain"],
  [/\bcanada\b|\bcanadian\b/, "Canada"],
  [/\bindia\b|\bindian\b/, "India"],
  [/\baustralia\b|\baustralian\b/, "Australia"],
  [/\bsingapore\b/, "Singapore"],
];

/** Escape a value for safe inclusion in a constructed RegExp. */
function escapeRe(v: string): string {
  return String(v).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function firstMatch(t: string, table: ReadonlyArray<[RegExp, string]>): string | null {
  for (const [re, v] of table) if (re.test(t)) return v;
  return null;
}
function allMatches(t: string, table: ReadonlyArray<[RegExp, string]>): string[] {
  const out: string[] = [];
  for (const [re, v] of table) if (re.test(t)) out.push(v);
  return [...new Set(out)];
}

// ── WHAT THE SENTENCE EXCLUDES, AND WHAT IT ONLY HOPES FOR (Q4) ─────────────
//
// The marker tables above were read over the whole sentence, so the words a
// cue governs counted as stated requirements: "B2B software …, excluding
// recruiting agencies" compiled a HARD `industry: recruiting agencies` (and the
// model's "B2B software" lost to it), and "…, ideally in the US" a HARD
// geography. A hedge before its phrase ("ideally", "preferably", "bonus if")
// governs the words after it up to the next clause break, and one after its
// phrase ("preferred", "a plus", "if possible") the words before it in its
// clause.
//
// AN EXCLUSION CUE GOVERNS ONLY THE COMPANY TYPE IT DIRECTLY INTRODUCES. It
// first governed everything up to the next punctuation mark, which turned
// requested industries into exclusions: "with no more than 50 employees in
// fintech" excluded fintech, "without a sales team in fintech" too, and "not a
// recruiting agency but a B2B software company" excluded both. So:
//   - "no more", "not yet", "not necessarily" … are not exclusion cues at all;
//   - the governed phrase ends at a clause break, a connective ("but", "and",
//     "with", "in", "that", "who" …) or a verb ("use", "hiring", "based" …);
//   - and it counts only when a company type is its HEAD: at most two modifiers
//     before the type and nothing after it but a company noun. "a sales team"
//     and "a fintech partner" name no company type; "a recruiting agency",
//     "fintech" and "agencies or consultancies" do.
// A phrase that names no type is left in the sentence as ordinary words.
const NOT_NEGATION_WORDS = "more|less|fewer|later|earlier|longer|older|younger|bigger|smaller|larger|necessarily|only|just|always|really|required|needed|mandatory|essential|sure";
const NOT_EXCLUSION = String.raw`(?!\s+(?:yet|${NOT_NEGATION_WORDS})\b)`;
const EXCLUSION_CUE = new RegExp(String.raw`\b(?:excluding|exclude[sd]?|except(?:\s+for)?|other than|without|but not|not|no)\b` + NOT_EXCLUSION, "g");
const HEDGE_BEFORE = /\b(?:ideally|preferably|bonus if|bonus points if|nice to have|prefer(?:ring)?|not necessarily)\b/g;
const HEDGE_AFTER = /\b(?:preferred|a plus|a bonus|if possible|would be nice|nice to have)\b/g;
const SPAN_BREAK = /[,;.!?()]/;
/** Words that end the phrase an exclusion cue introduces. */
const PHRASE_STOP = new Set([
  "but", "and", "with", "in", "into", "at", "on", "for", "from", "to", "by", "of", "as", "than", "that", "who",
  "which", "whose", "where", "while", "when", "because", "if", "unless", "so", "yet", "though", "although",
  "is", "are", "was", "were", "be", "been", "being", "has", "have", "having", "had", "do", "does", "did",
  "use", "uses", "using", "used", "hire", "hires", "hiring", "hired", "sell", "sells", "selling", "offer",
  "offers", "offering", "need", "needs", "want", "wants", "require", "requires", "build", "builds", "building",
  "serve", "serves", "serving", "work", "works", "working", "run", "runs", "running", "based", "located",
  "headquartered", "operating", "focused", "funded", "backed", "founded", "posting", "posted", "raising", "raised",
  "employees", "people", "staff", "headcount", "team", "teams",
]);
const DETERMINER = /^(?:a|an|any|the|other)\s+/;
/** What may follow a company type and still leave it the head ("fintech companies"). */
const COMPANY_NOUN = /^(?:compan(?:y|ies)|firms?|business(?:es)?|vendors?|startups?|providers?|agenc(?:y|ies)|shops?|players?|ones|orgs?|organi[sz]ations?|space|sector|industry)$/;
/**
 * Types a request can EXCLUDE that the vertical table does not carry ("no
 * agencies or consultancies"). Read only under an exclusion cue — never as a
 * vertical — and answered, like any type outside the vocabulary, by the
 * company's own cited words.
 */
const EXCLUDABLE_ONLY_MARKERS: ReadonlyArray<[RegExp, string]> = [
  [/\bstaffing (?:agenc\w*|firms?|compan\w*)\b/, "staffing agencies"],
  [/\bconsultanc\w*\b|\bconsulting (?:firms?|compan\w*)\b|\bconsultants?\b/, "consultancies"],
  [/\bagenc(?:y|ies)\b/, "agencies"],
];
const EXCLUDABLE_MARKERS: ReadonlyArray<[RegExp, string]> = [...VERTICAL_MARKERS, ...EXCLUDABLE_ONLY_MARKERS];

/** Words a cue governs, and the rest of the sentence with them blanked out. */
export interface GovernedText { inside: string; outside: string }

function blank(t: string, ranges: Array<[number, number]>): GovernedText {
  let outside = t;
  for (const [a, b] of ranges) outside = outside.slice(0, a) + " ".repeat(b - a) + outside.slice(b);
  return { inside: ranges.map(([a, b]) => t.slice(a, b)).join(" | "), outside };
}

function governed(text: string, before: RegExp, after?: RegExp): GovernedText {
  const t = String(text ?? "").toLowerCase();
  const ranges: Array<[number, number]> = [];
  for (const m of t.matchAll(before)) {
    const from = m.index! + m[0].length;
    const stop = t.slice(from).search(SPAN_BREAK);
    ranges.push([m.index!, stop < 0 ? t.length : from + stop]);
  }
  for (const m of after ? t.matchAll(after) : []) {
    let start = 0;
    for (let i = m.index! - 1; i >= 0; i--) if (SPAN_BREAK.test(t[i])) { start = i + 1; break; }
    ranges.push([start, m.index! + m[0].length]);
  }
  return blank(t, ranges);
}

/**
 * The bounded phrase after each match of `cue`: an optional determiner, then
 * at most `maxWords` words up to a clause break or a word in `stop`.
 */
function cuePhrases(t: string, cue: RegExp, stop: ReadonlySet<string>, maxWords: number) {
  const out: Array<{ start: number; end: number; phrase: string }> = [];
  for (const m of t.matchAll(cue)) {
    const from = m.index! + m[0].length;
    let end = from, words = 0;
    for (const w of t.slice(from).matchAll(/[a-z0-9][a-z0-9&'.-]*[a-z0-9]|[a-z0-9]|[^\sa-z0-9]/g)) {
      const word = w[0];
      if (SPAN_BREAK.test(word) || stop.has(word) || words >= maxWords) break;
      if (!/^[a-z0-9]/.test(word) && word !== "/" && word !== "&") break;
      end = from + w.index! + word.length;
      if (!/^(?:a|an|any|the|other|or|nor)$/.test(word)) words++;
    }
    out.push({ start: m.index!, end, phrase: t.slice(from, end).trim() });
  }
  return out;
}

/** True when `phrase` (one conjunct) is headed by `re`: ≤2 modifiers, then only a company noun. */
function headedBy(phrase: string, re: RegExp): boolean {
  const m = re.exec(phrase);
  if (!m) return false;
  const before = phrase.slice(0, m.index).trim(), after = phrase.slice(m.index + m[0].length).trim();
  return (before ? before.split(/\s+/).length : 0) <= 2 && (after === "" || COMPANY_NOUN.test(after));
}

/** The conjuncts of a governed phrase: "agencies or consultancies" is two. */
const conjuncts = (phrase: string) =>
  phrase.split(/\s+(?:or|nor)\s+|\s*[/&]\s*/).map((c) => c.replace(DETERMINER, "").trim()).filter(Boolean);

/**
 * The company-type phrases an exclusion cue ("excluding", "not a", "other
 * than" …) directly introduces. `proposed` types count as heads too, so a
 * model's "Staffing firms" is read in the user's own exclusion.
 */
export function exclusionGoverned(query: string, proposed: readonly string[] = []): GovernedText {
  const t = String(query ?? "").toLowerCase();
  const heads = [
    ...EXCLUDABLE_MARKERS.map(([re]) => re),
    ...proposed.map((p) => String(p ?? "").trim().toLowerCase()).filter(Boolean)
      .map((p) => new RegExp(`(?:^|\\b)${escapeRe(p)}(?:\\b|$)`)),
  ];
  const ranges = cuePhrases(t, EXCLUSION_CUE, PHRASE_STOP, 6)
    .filter(({ phrase }) => {
      const cs = conjuncts(phrase);
      return cs.length > 0 && cs.every((c) => heads.some((re) => headedBy(c, re)));
    })
    .map(({ start, end }): [number, number] => [start, end]);
  return blank(t, ranges);
}

/** The words a hedge ("ideally", "preferably", "… preferred") governs. */
export function hedgeGoverned(query: string): GovernedText {
  return governed(query, HEDGE_BEFORE, HEDGE_AFTER);
}

// ── A LOCATION NAMED ONLY TO EXCLUDE IT ─────────────────────────────────────
//
// "not based in the US" compiled a HARD United States: the geography table
// read the place and never the "not". No constraint can express an excluded
// location yet, so such a place is simply not the company's stated location —
// it never becomes a requirement — and the parse records it as a requirement
// nothing enforces (`unrepresented_requirements`). "not yet in the US" excludes
// too; "not necessarily in the US" is a hedge, not a negation, and ranks
// (HEDGE_BEFORE).
const NEGATED_GEO_CUE = new RegExp(
  String.raw`(?:\b(?:excluding|except(?:\s+for)?|other than|outside(?:\s+of)?|but not|not|no|never)\b(?!\s+(?:${NOT_NEGATION_WORDS})\b)` +
  String.raw`(?:\s+yet)?(?:\s+(?:based|located|headquartered|hq'?d|registered|incorporated))?(?:\s+(?:in|within|out of))?|\bnon-)`, "g");
const GEO_STOP = new Set([...PHRASE_STOP].filter((w) => w !== "in" && w !== "of"));

export function negatedGeoGoverned(query: string): GovernedText {
  const t = String(query ?? "").toLowerCase();
  const ranges = cuePhrases(t, NEGATED_GEO_CUE, GEO_STOP, 4)
    .filter(({ phrase }) => allMatches(phrase, GEO_MARKERS).length > 0)
    .map(({ start, end }): [number, number] => [start, end]);
  return blank(t, ranges);
}

/** Locations the request names only to exclude them ("not based in the US"). */
export function negatedLocations(query: string, proposed: readonly string[] = []): string[] {
  const g = negatedGeoGoverned(query);
  const outside = allMatches(g.outside, GEO_MARKERS);
  const out = allMatches(g.inside, GEO_MARKERS).filter((v) => !outside.includes(v));
  for (const p of proposed) if (onlyGoverned(p, g, GEO_MARKERS)) out.push(p);
  return [...new Set(out)];
}

const hasPhrase = (text: string, phrase: string) => {
  const p = String(phrase ?? "").trim().toLowerCase();
  return p.length > 0 && new RegExp(`(?:^|[^a-z0-9])${escapeRe(p)}(?:$|[^a-z0-9])`).test(text);
};

/**
 * A value the request names ONLY under the cue — never also as a plain
 * statement elsewhere in the sentence. Read through `table` when it knows the
 * value, so "the US" and a proposal's "United States" are the same place.
 */
function onlyGoverned(value: string, g: GovernedText, table: ReadonlyArray<[RegExp, string]>): boolean {
  const canon = allMatches(String(value ?? "").toLowerCase(), table);
  if (canon.length === 0) return hasPhrase(g.inside, value) && !hasPhrase(g.outside, value);
  const inside = allMatches(g.inside, table), outside = allMatches(g.outside, table);
  return canon.every((c) => inside.includes(c) && !outside.includes(c));
}

/** Company types the request names only to exclude them ("excluding recruiting agencies"). */
export function excludedCompanyTypes(query: string, proposed: readonly string[] = []): string[] {
  const g = exclusionGoverned(query, proposed);
  const outside = allMatches(g.outside, EXCLUDABLE_MARKERS);
  const out = g.inside.split(" | ").flatMap(conjunctTypes).filter((v) => !outside.includes(v));
  for (const p of proposed) if (onlyGoverned(p, g, EXCLUDABLE_MARKERS)) out.push(p.toLowerCase());
  return [...new Set(out)];
}

/**
 * The model's company types, read back as the request wrote them.
 *
 * ── WHY (first real-GPT A7 run, 2026-10-27, check I2) ───────────────────────
 *
 * "a US B2B software company" came back as `["B2B", "software", "company"]`.
 * Each fragment is in the request, so each became its own HARD industry
 * criterion — including "company", which is no industry at all — and none of
 * them was the phrase the user asked for.
 *
 * Two repairs, and neither changes what a company must be:
 *   * a bare entity noun ("company", "firms") is dropped: it names the kind of
 *     record, not a type of company, so it constrains nothing the user meant;
 *   * fragments the request writes CONTIGUOUSLY, in this order, as whole words
 *     ("B2B" + "software" → "B2B software") are rejoined into that phrase,
 *     spelled as the request spells it. Fragments the request writes apart
 *     ("fintech and software") stay apart.
 * Anything else is returned untouched.
 */
// Only nouns that name the RECORD, never a kind of company. "enterprise",
// "business" and "employer" are not here: "enterprise software", "business
// services" and "employer branding" are types (independent review of PR #194).
const ENTITY_NOUN_RE = /^(?:compan(?:y|ies)|firms?|organi[sz]ations?)$/i;
// A conjunction means alternatives (or a list): never fused into one phrase.
const CONJUNCTION_RE = /(?:^|\s)(?:or|and|nor)(?:\s|$)|[&,/|]/i;
export function normalizeProposedVerticals(query: string, proposed: readonly string[]): string[] {
  const q = String(query ?? "");
  const all = proposed.map((v) => String(v ?? "").trim()).filter(Boolean);
  const words = (v: string) => v.split(/\s+/).map(escapeRe).join("\\s+");
  const contiguous = (parts: string[]) =>
    q.match(new RegExp(`(?<![A-Za-z0-9])${parts.map(words).join("[\\s-]+")}(?![A-Za-z0-9])`, "i"))?.[0];
  // 1. Rejoin first, over every fragment, so a noun that is part of a type
  //    ("law" + "firm") is joined rather than dropped. Never across a
  //    conjunction, in a fragment or in the joined span.
  const joined: string[] = [];
  for (let i = 0; i < all.length;) {
    let j = all.length;
    let phrase: string | undefined;
    for (; j > i + 1; j--) {
      phrase = contiguous(all.slice(i, j));
      if (phrase && !CONJUNCTION_RE.test(phrase)) break;
      phrase = undefined;
    }
    if (j > i + 1 && phrase) {
      joined.push(phrase.replace(/\s+/g, " "));
      i = j;
    } else {
      joined.push(all[i]);
      i++;
    }
  }
  // 2. A bare record noun left on its own is no type; a trailing "company" /
  //    "companies" on a rejoined phrase is the same noun.
  const out = joined
    .filter((v) => !ENTITY_NOUN_RE.test(v))
    .map((v) => v.replace(/\s+compan(?:y|ies)$/i, "").trim())
    .filter(Boolean);
  return [...new Set(out)];
}

/** One type per conjunct: "agencies or consultancies" excludes both, "recruiting agencies" one. */
function conjunctTypes(span: string): string[] {
  const phrase = span.replace(EXCLUSION_CUE, " ").trim();
  return conjuncts(phrase).map((c) => firstMatch(c, EXCLUDABLE_MARKERS)).filter((v): v is string => v != null);
}

/** The hard constraint an exclusion compiles to: it can rule a company out, never in. */
export function excludedCompanyTypesConstraint(values: readonly string[]) {
  return { operator: "not_in", value: [...values], reason: "excluded in the user's own words" };
}

/** Locations the request states only as a preference ("ideally in the US"). */
export function hedgedLocations(query: string, proposed: readonly string[] = []): string[] {
  const g = hedgeGoverned(query);
  const outside = allMatches(g.outside, GEO_MARKERS);
  const out = allMatches(g.inside, GEO_MARKERS).filter((v) => !outside.includes(v));
  for (const p of proposed) if (onlyGoverned(p, g, GEO_MARKERS)) out.push(p);
  return [...new Set(out)];
}

/** True when `value` is one of `values`, read through the geography table. */
export function sameLocation(value: string, values: readonly string[]): boolean {
  const canon = (v: string) => allMatches(String(v).toLowerCase(), GEO_MARKERS)[0] ?? String(v).toLowerCase();
  return values.some((v) => canon(v) === canon(value));
}

/**
 * Explicit counts only. An absent count is a system default, not a guess.
 *
 * The entity noun may sit a few words after the number: "5 SDR hiring leads"
 * states a count just as plainly as "5 leads". The original pattern required
 * them to be adjacent, so "Find exactly 5 SDR hiring leads in London" resolved
 * to NO explicit count — the leading "exactly" also defeated the `find <n>`
 * fallback. The mission still carried 5, but `field_provenance.requested_count`
 * recorded it as `system_default`: a count the user had said "exactly" about,
 * attributed to us rather than to them. Found by the R1 gold fixtures
 * (tests/planner-eval/goldMissions.ts), which read the sentence rather than
 * this table.
 *
 * Intervening words are capped at three and must be bare words — no commas, no
 * digits — so "enrich the top 5, and draft ... outreach" still states nothing.
 */
export function extractRequestedCount(query: string): number | null {
  const m = query.match(/\b(\d{1,3})\s+(?:[a-z][a-z-]*\s+){0,3}(?:qualified\s+)?(?:leads?|companies|contacts?|founders?|people|jobs?|listings?)\b/i)
    ?? query.match(/\breturn\s+(\d{1,3})\b/i)
    ?? query.match(/\b(?:find|get|give me)\s+(?:exactly\s+|about\s+|around\s+|up to\s+)?(\d{1,3})\b/i);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n > 0 && n <= 500 ? n : null;
}

/** Supplied domains — the signal that discovery must be SKIPPED. */
export function extractKnownCompanies(query: string): string[] {
  // A LINKEDIN COMPANY PAGE IS ONE IDENTIFIER, NOT A DOMAIN.
  //
  // The domain pattern below matched the HOST of a pasted company page, so
  // "Qualify https://www.linkedin.com/company/wordware" produced
  // `known_companies: ["linkedin.com"]` — LinkedIn itself — and because this
  // deterministic reading outranks the model's `known_companies`, the user's
  // correct identifier was replaced by it. Pages are taken whole first, and
  // domains are read only from the text that remains.
  const pages = [...query.matchAll(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/company\/[^\s/?#,)]+\/?/gi)]
    .map((m) => m[0].replace(/[.,;:)]+$/, ""));
  const rest = pages.reduce((q, page) => q.split(page).join(" "), query);
  const domains = rest.match(/\b[a-z0-9][a-z0-9-]*\.(?:com|io|ai|co|net|org|dev|security)\b/gi) ?? [];
  return [...new Set([...pages, ...domains.map((d) => d.toLowerCase())])];
}

export interface DeterministicParseOpts {
  /** Explicit count from an upstream intake, if it already resolved one. */
  requestedCount?: number | null;
}

/**
 * Interpret the user's sentence with no model involved.
 *
 * Every field it sets is marked `explicit_user_request` when it came from the
 * user's words and `system_default` when it did not. Nothing here is
 * `gpt_inference` — that provenance is reserved for the model path.
 */
/**
 * Q3 — an employee range the sentence states outright, or null. Only explicit
 * company-size phrasing is read ("exactly 23 employees", "11–50 employees",
 * "between 11 and 50 people", "under 50 employees", "at least 200 staff",
 * "500+ employees"); a bare count with no qualifier is not guessed at.
 */
export function readEmployeeRange(text: string): { min?: number; max?: number } | null {
  const n = (v: string) => Number(v.replace(/,/g, ""));
  const UNIT = String.raw`(?:employees|people|persons|staff|headcount|team members)`;
  let m = new RegExp(String.raw`\bexactly\s+([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { min: n(m[1]), max: n(m[1]) };
  m = new RegExp(String.raw`\b(?:between\s+)?([\d,]+)\s*(?:-|–|to|and)\s*([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { min: n(m[1]), max: n(m[2]) };
  m = new RegExp(String.raw`\b(?:under|fewer than|less than|below)\s+([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { max: Math.max(0, n(m[1]) - 1) };
  m = new RegExp(String.raw`\b(?:at most|up to|no more than)\s+([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { max: n(m[1]) };
  m = new RegExp(String.raw`\b(?:over|more than|above)\s+([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { min: n(m[1]) + 1 };
  m = new RegExp(String.raw`\b(?:at least|no fewer than|minimum of)\s+([\d,]+)\s+${UNIT}\b`, "i").exec(text);
  if (m) return { min: n(m[1]) };
  m = new RegExp(String.raw`\b([\d,]+)\s*\+\s*${UNIT}\b`, "i").exec(text);
  if (m) return { min: n(m[1]) };
  return null;
}

export function parseLeadMissionDeterministic(
  originalUserQuery: string, opts: DeterministicParseOpts = {},
): LeadMissionV1 {
  const q = String(originalUserQuery ?? "");
  const t = q.toLowerCase();
  const prov: Record<string, FieldProvenance> = {};

  // Q4 — a company type named under an exclusion cue is excluded, never required.
  const verticals = allMatches(exclusionGoverned(t).outside, VERTICAL_MARKERS);
  if (verticals.length) prov["company_profile.verticals"] = "explicit_user_request";
  const excludedTypes = excludedCompanyTypes(q);

  const isStartup = STAGE_MARKERS.some((m) => t.includes(m));
  const stages = isStartup ? ["startup"] : [];
  if (isStartup) prov["company_profile.stages"] = "explicit_user_request";

  const known = extractKnownCompanies(q);
  if (known.length) prov["company_profile.known_companies"] = "explicit_user_request";

  // Q3 — THE SIZE THE CUSTOMER STATED. This reading used to carry no size at
  // all, so "exactly 23 employees" or "11–50 employees" vanished whenever it
  // was the compiler in use (the base of every compile, and the fallback).
  const employeeRange = readEmployeeRange(t);
  if (employeeRange) prov["company_profile.employee_range"] = "explicit_user_request";

  const roleFamilies = allMatches(t, ROLE_FAMILY_MARKERS);

  // WHAT THIS READING CANNOT CARRY. Read from the user's own sentence, before
  // any signal is derived, so the note survives even when nothing else matches.
  const unrepresented = unrepresentableEvidence(q);

  // ── SIGNALS: ONE READER, THE WHOLE SENTENCE ───────────────────────────────
  //
  // This used to be six independent regex tests, each pushing a bare
  // `{ type }`. That shape could record THAT a requirement existed and nothing
  // about what it required: "hiring enterprise sellers" and "hiring anyone"
  // produced identical signals, and "whose leadership posted about US
  // expansion" produced either nothing or — once expansion markers were added —
  // an EXPANSION requirement, claiming the company had expanded when all that
  // was asked was that a person talked about expanding.
  //
  // `readSignalsFromQuery` reads the sentence clause by clause and returns a
  // descriptor per requirement, carrying the subject and the qualifiers. The
  // role-family channel below is preserved: a descriptor sets `role_families`
  // from its own qualifier, and the sentence-wide marker scan still fills it
  // for a hiring signal whose clause did not name a family.
  const signals: MissionSignal[] = readSignalsFromQuery(q);
  for (const sig of signals) {
    if (sig.event !== "hiring") continue;
    if ((sig.role_families ?? []).length === 0 && roleFamilies.length > 0) {
      sig.role_families = [...roleFamilies];
      sig.qualifier = { ...(sig.qualifier ?? {}), role_families: [...roleFamilies] };
    }
    // A hiring requirement with no stated window still wants recent evidence;
    // the timeframe is applied here rather than inside the reader so the
    // reader stays a pure statement of what the sentence said.
  }
  for (const sig of signals) {
    if (sig.timeframe_days == null && sig.event !== "hiring" && sig.event !== "technology") {
      sig.timeframe_days = 180;
    }
  }

  // ── WHERE THE COMPANY IS, NOT WHERE THE SIGNAL POINTS ─────────────────────
  //
  // Geography used to be scanned from the whole sentence, which read the
  // flagship's "posted about US expansion" as a company location and produced
  // `locations: ["United States", "Europe"]` for a request that asked for
  // EUROPEAN companies talking about moving to the US. The geography gate then
  // had a constraint the user never stated, pointing at the wrong continent.
  //
  // A region inside a signal qualifier belongs to the SIGNAL. So the company
  // reading is taken from the sentence with those qualifier fragments removed:
  // whatever geography survives was stated about the company itself.
  //
  // Subtractive rather than positional on purpose — "companies in Europe
  // expanding into the US" and "US-expanding companies in Europe" say the same
  // thing in different orders, and both must read as Europe.
  let companyText = t;
  for (const sig of signals) {
    const q2 = sig.qualifier ?? {};
    if (q2.topic) companyText = companyText.split(q2.topic).join(" ");
    if (q2.region) {
      companyText = companyText.replace(
        new RegExp(`\\b(?:in ?to|into|to|in)\\s+(?:the\\s+)?${escapeRe(q2.region)}\\b`, "g"), " ");
      // A bare region left over from a social topic ("US expansion") is still
      // the signal's, never the company's.
      if (sig.event === "post" || sig.event === "comment") {
        companyText = companyText.replace(new RegExp(`\\b${escapeRe(q2.region)}\\b`, "g"), " ");
      }
    }
  }
  // Q4 — a location the request only hopes for ("ideally in the US") is not
  // the company's stated location; the compiled criterion ranks on it instead.
  // Nor is one it names only to exclude ("not based in the US").
  const locations = allMatches(hedgeGoverned(negatedGeoGoverned(companyText).outside).outside, GEO_MARKERS);
  const negated = negatedLocations(q);
  if (negated.length) {
    unrepresented.push(`an excluded location (${negated.join(", ")}) — no constraint expresses a location to exclude, so it is not enforced`);
  }
  if (locations.length) prov["company_profile.locations"] = "explicit_user_request";

  if (signals.length) prov["required_signals"] = "explicit_user_request";

  // TARGET ENTITY + OUTPUT. What the user asked to RECEIVE.
  // ── "POSTING" IS NOT "JOB POSTINGS" ──────────────────────────────────────
  //
  // This tested a bare `\bpostings?\b`, which matches the present participle in
  // "companies POSTING about AI". So a social-signal mission compiled to
  // `requested_output: job_listings`, and because the OUTPUT picks the plan, the
  // whole run became `job_discovery → job_deduplication → persistence`. The
  // signal was read correctly as `post/company` and then never used.
  //
  //   "companies posting on LinkedIn about AI"   → job_listings   ✗
  //   "companies that posted about AI"           → qualified      ✓
  //
  // The flagship benchmark was safe only by tense. Two fixes, both narrow:
  //
  //   1. `postings?` must be a NOUN — preceded by "job(s)" or standing where a
  //      noun stands ("browse the postings"). A participle after a subject is a
  //      verb and never a job board.
  //   2. Social language anywhere in the sentence settles it: nobody asks for
  //      job listings "about" a topic or "on LinkedIn".
  const socialPosting =
    /\bpost(?:ing|ed|s)?\s+(?:about|on|regarding)\b/.test(t) ||
    /\bon\s+linkedin\b/.test(t) ||
    /\bcomment(?:ing|ed|s)?\b/.test(t);
  const jobNoun =
    /\bjobs?\b|\bjob listings?\b|\bjob postings?\b|\bvacanc\w*\b|\bopen roles?\b/.test(t) ||
    // A bare "postings" as a noun: an article or a possessive in front of it.
    /\b(?:the|their|these|those|any|all)\s+postings?\b/.test(t);
  const wantsJobs = jobNoun && !socialPosting &&
    !FOUNDER_MARKERS.some((m) => t.includes(m));
  // ── PERSON NOUNS, WITHOUT CATCHING HEADCOUNT ─────────────────────────────
  //
  // "Find 5 PEOPLE matching my ICP" asked for people and compiled to
  // `target_entity: company`, because the list below covered decision-makers,
  // contacts and leads but not the plainest word for the thing.
  //
  // The hazard is that "people" is also the unit headcount is measured in — "a
  // team of 20 people", "companies with 500+ people" — and reading those as a
  // person request would turn every size-bounded company search into a
  // contact-ready mission. So a person noun counts only where a person noun
  // stands: after a verb of retrieval, or in front of a relative clause that
  // describes them.
  // A ROLE BEING HIRED IS NOT A PERSON REQUEST. "companies hiring Account
  // Executives that raised funding" read `executives that` as people and
  // compiled the demo request into a Founder/CEO contact mission; "company
  // hiring Account Executives in the last 7 days" did the same. A noun that
  // can be HIRED (executives, people) right after a hiring verb, up to three
  // title words between, names the opening, never the deliverable. Nouns that
  // are not hired ("hiring contacts", "hiring leads") are untouched.
  const NOT_HIRED = "(?<!\\b(?:hiring|recruiting|hire|hires|hired|recruit|recruits)\\s+(?:[a-z&/-]+\\s+){0,3})";
  const HIREABLE = "people|persons?|executives?";
  const NOT_HIREABLE = "prospects?|buyers?|decision[- ]makers?|contacts?|leads?";
  const personNoun = `(?:${NOT_HIRED}\\b(?:${HIREABLE})|\\b(?:${NOT_HIREABLE}))`;
  const personObject = new RegExp(
    // "find / get / show / give me [N] people ..."
    `\\b(?:find|get|show|give|list|source|surface)\\b[^.]{0,24}?${personNoun}\\b`,
  ).test(t) ||
    // "... people who / whose / that / at / matching / working ..."
    new RegExp(`${personNoun}\\s+(?:who|whose|that|at|in|matching|working|showing)\\b`)
      .test(t);
  // A HEADCOUNT PHRASE VETOES IT. "with 500 people", "a team of 20 people",
  // "under 100 people" are all sizes, never a request for individuals.
  const headcountPhrase =
    /\b(?:with|of|under|over|above|below|about|around|least|most|than|to)\s+[\d,+-]+\s*(?:people|persons|employees|staff|headcount)\b/
      .test(t) ||
    /\bteam\s+of\b/.test(t) ||
    /\b[\d,]+\s*[-–]\s*[\d,]+\s*(?:people|employees)\b/.test(t);

  const wantsPeople = FOUNDER_MARKERS.some((m) => t.includes(m)) ||
    (personObject && !headcountPhrase);
  const wantsEnrichOnly = known.length > 0 &&
    /\benrich\b|\bresearch\b|\blook ?up\b/.test(t) && !wantsPeople;

  let target_entity: TargetEntity;
  let requested_output: RequestedOutput;
  let mission_type: MissionType;
  if (wantsJobs) {
    target_entity = "job"; requested_output = "job_listings"; mission_type = "job_research";
  } else if (wantsEnrichOnly) {
    target_entity = "company"; requested_output = "enriched_companies";
    mission_type = "known_company_enrichment";
  } else if (wantsPeople) {
    target_entity = "person"; requested_output = "contact_ready_leads";
    mission_type = "qualified_lead_sourcing";
  } else {
    target_entity = "company"; requested_output = "qualified_companies";
    mission_type = "company_research";
  }
  prov["target_entity"] = "explicit_user_request";
  prov["requested_output"] = "explicit_user_request";

  // DECISION MAKERS. Founder language expands to the founder set, because a
  // "founder" request is satisfied by a co-founder or the CEO of a startup.
  const roles = FOUNDER_MARKERS.some((m) => t.includes(m))
    ? ["Founder", "Co-Founder", "CEO"]
    : (target_entity === "person" ? ["Founder", "Co-Founder", "CEO"] : []);
  if (roles.length) {
    prov["decision_makers.roles"] = FOUNDER_MARKERS.some((m) => t.includes(m))
      ? "explicit_user_request" : "system_default";
  }

  const explicitCount = opts.requestedCount ?? extractRequestedCount(q);
  prov["requested_count"] = explicitCount != null ? "explicit_user_request" : "system_default";

  return {
    version: LEAD_MISSION_VERSION,
    original_user_query: q,
    mission_type,
    target_entity,
    requested_output,
    // NULL when the request stated no count. Execution applies
    // DEFAULT_REQUESTED_COUNT via effectiveRequestedCount(); baking it in here
    // would report a number the user never asked for as though they had.
    requested_count: explicitCount,
    company_profile: {
      business_models: [],
      verticals,
      stages,
      locations,
      ...(known.length ? { known_companies: known } : {}),
      ...(employeeRange ? { employee_range: employeeRange } : {}),
    },
    required_signals: signals,
    // What the sentence asked for that no signal type can express. Recorded so
    // a discarded requirement cannot be reported as a satisfied one.
    ...(unrepresented.length ? { unrepresented_requirements: unrepresented } : {}),
    decision_makers: { roles, current_employment_required: roles.length > 0 },
    hard_constraints: excludedTypes.length ? { excluded_company_types: excludedCompanyTypesConstraint(excludedTypes) } : {},
    soft_preferences: {},
    required_capabilities: [],
    prohibited_capabilities: [],
    field_provenance: prov,
    confidence: 0.6,
  };
}

// ----------------------------------------------------- model validation -----

export interface MissionValidation {
  ok: boolean;
  mission: LeadMissionV1;
  errors: string[];
  repairs: string[];
  /** How the returned mission was produced. Persisted for audit. */
  source: "gpt_validated" | "gpt_repaired" | "deterministic_fallback";
}

const TARGET_ENTITIES: readonly TargetEntity[] = ["company", "person", "job"];
const MISSION_TYPES: readonly MissionType[] = [
  "qualified_lead_sourcing", "company_research", "job_research", "known_company_enrichment",
];
export const REQUESTED_OUTPUTS: readonly RequestedOutput[] = [
  "contact_ready_leads", "qualified_companies", "job_listings", "enriched_companies",
  "social_posts",
];

function strArray(x: unknown): string[] {
  return Array.isArray(x)
    ? [...new Set(x.map((s) => String(s ?? "").trim()).filter(Boolean))]
    : [];
}

/**
 * Validate a model-proposed mission against the schema.
 *
 * THE ONE THING THAT IS NEVER TAKEN FROM THE MODEL is `original_user_query`. It
 * is overwritten from the caller's copy unconditionally, so no amount of model
 * creativity can restate the user's goal — the exact failure mode that produced
 * "Find 5 jobs matching: ..." in place of a startup mission.
 *
 * Unknown Actor ids in `required_capabilities` are DROPPED and named. A planner
 * that reaches for a provider id is expressing something it has no authority to
 * express, and the safe reading is that it said nothing.
 */
export function validateLeadMission(
  candidate: unknown,
  ctx: { originalUserQuery: string; isCapabilityId: (s: string) => boolean; requestedCount?: number | null },
): MissionValidation {
  const errors: string[] = [];
  const repairs: string[] = [];
  const fallback = () => parseLeadMissionDeterministic(ctx.originalUserQuery, { requestedCount: ctx.requestedCount });

  if (!candidate || typeof candidate !== "object") {
    return { ok: false, mission: fallback(), errors: ["mission is not an object"], repairs, source: "deterministic_fallback" };
  }
  const c = candidate as Record<string, any>;
  const base = fallback();

  const mission_type = MISSION_TYPES.includes(c.mission_type) ? c.mission_type : base.mission_type;
  if (mission_type !== c.mission_type) repairs.push(`mission_type_repaired:${String(c.mission_type)}->${mission_type}`);

  const target_entity = TARGET_ENTITIES.includes(c.target_entity) ? c.target_entity : base.target_entity;
  if (target_entity !== c.target_entity) repairs.push(`target_entity_repaired:${String(c.target_entity)}->${target_entity}`);

  const requested_output = REQUESTED_OUTPUTS.includes(c.requested_output) ? c.requested_output : base.requested_output;
  if (requested_output !== c.requested_output) repairs.push(`requested_output_repaired:${String(c.requested_output)}->${requested_output}`);

  // An explicit null is a STATEMENT ("no count requested"), not a malformed
  // number, and must pass through without a repair entry.
  let requested_count: number | null;
  if (c.requested_count === null) {
    requested_count = null;
  } else {
    const nRaw = Number(c.requested_count);
    requested_count = Number.isFinite(nRaw) && nRaw > 0 && nRaw <= 500
      ? Math.trunc(nRaw) : base.requested_count;
    if (requested_count !== nRaw) {
      repairs.push(`requested_count_repaired:${String(c.requested_count)}->${requested_count}`);
    }
  }

  // CAPABILITIES: names only, never provider ids.
  const rawCaps = strArray(c.required_capabilities);
  const required_capabilities: CapabilityId[] = [];
  for (const s of rawCaps) {
    if (ctx.isCapabilityId(s)) required_capabilities.push(s as CapabilityId);
    else { repairs.push(`non_capability_dropped:${s}`); }
  }
  const prohibited_capabilities: CapabilityId[] = [];
  for (const s of strArray(c.prohibited_capabilities)) {
    if (ctx.isCapabilityId(s)) prohibited_capabilities.push(s as CapabilityId);
    else repairs.push(`non_capability_dropped:${s}`);
  }

  const cp = (c.company_profile ?? {}) as Record<string, any>;
  const er = (cp.employee_range ?? {}) as Record<string, any>;
  // AN ABSENT BOUND IS ABSENT. `Number(null)` and `Number("")` are 0, which is
  // finite, so "more than 100" ({min: 100, max: null}) compiled to a range
  // capped at 0 employees and failed every declared band (quality run RC03).
  const bound = (v: unknown): number | null => {
    if (v === null || v === undefined || (typeof v === "string" && !v.trim())) return null;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : null;
  };
  const minE = bound(er.min), maxE = bound(er.max);
  const employee_range = (minE !== null || maxE !== null)
    ? {
      ...(minE !== null ? { min: minE } : {}),
      ...(maxE !== null ? { max: maxE } : {}),
    }
    : base.company_profile.employee_range;

  const signals: MissionSignal[] = Array.isArray(c.required_signals)
    ? c.required_signals
      .filter((s: any) => s && typeof s === "object" && typeof s.type === "string" && s.type.trim())
      .map((s: any) => ({
        type: String(s.type).trim().toLowerCase(),
        ...(strArray(s.role_families).length ? { role_families: strArray(s.role_families) } : {}),
        ...(Number.isFinite(Number(s.timeframe_days)) ? { timeframe_days: Math.trunc(Number(s.timeframe_days)) } : {}),
        // ── THE STRUCTURED READING SURVIVES VALIDATION ────────────────────
        //
        // This mapper rebuilt each signal from `type`/`role_families`/
        // `timeframe_days` alone, which silently discarded the three fields
        // `MissionSignal` declares directly above as the ones that stop "an
        // enterprise-seller role being mistaken for any open role at all".
        //
        // The compiler would read "actively hiring sales roles" correctly,
        // produce `qualifier.role_terms = ["sales roles"]`, and then lose it
        // here — so the run verified hiring in general and reported it as
        // sales hiring. Carried through as-is; still optional, so an older
        // persisted mission without them behaves exactly as before.
        ...(typeof s.event === "string" ? { event: s.event } : {}),
        ...(typeof s.subject === "string" ? { subject: s.subject } : {}),
        ...(s.qualifier && typeof s.qualifier === "object" ? { qualifier: s.qualifier } : {}),
        ...(typeof s.phrase === "string" ? { phrase: s.phrase } : {}),
      }))
    : base.required_signals;

  const dm = (c.decision_makers ?? {}) as Record<string, any>;
  const dmRoles = strArray(dm.roles);

  const excluded = excludedCompanyTypes(ctx.originalUserQuery, strArray(cp.verticals));
  const prov: Record<string, FieldProvenance> = { ...base.field_provenance };
  // Anything the model supplied that the deterministic pass did NOT already
  // attribute to the user is model inference, and is marked as such.
  for (const k of [
    "company_profile.verticals", "company_profile.stages", "company_profile.locations",
    "company_profile.business_models", "decision_makers.roles", "required_signals",
  ]) {
    if (!prov[k]) prov[k] = "gpt_inference";
  }

  const mission: LeadMissionV1 = {
    version: LEAD_MISSION_VERSION,
    // NEVER from the model.
    original_user_query: ctx.originalUserQuery,
    mission_type,
    target_entity,
    requested_output,
    requested_count,
    company_profile: {
      business_models: strArray(cp.business_models),
      // CONSTRAINT ENFORCEMENT, NOT REINTERPRETATION — SO THIS PRECEDENCE STAYS.
      //
      // A marker the user's own sentence literally contains ("b2b saas",
      // "united states") outranks the model's restatement of the same field.
      // That is deliberately NOT the same thing as the output-intent override
      // removed below: this cannot decide what the run is FOR, it can only stop
      // the model widening or substituting a target the user stated — "United
      // States" becoming "North America, Canada, Mexico", or "B2B SaaS"
      // becoming "recruiting agencies in India" (tests 7 and 24 in
      // leadMissionCompiler.test.ts are those two cases).
      //
      // Its known cost is recorded rather than hidden: when the table matches a
      // sibling term the model stated more precisely, the model's term is
      // dropped and the compiler emits `company_types_overridden_by_user_words`
      // (leadMissionR1Contract.test.ts pins persona-01 as exactly that).
      //
      // Q4 — and a type the request names only to exclude it ("excluding
      // recruiting agencies") is never a vertical, whoever proposed it.
      verticals: base.company_profile.verticals.length
        ? base.company_profile.verticals
        : normalizeProposedVerticals(ctx.originalUserQuery,
          strArray(cp.verticals).filter((v) => !excluded.includes(v.toLowerCase()))),
      stages: base.company_profile.stages.length
        ? base.company_profile.stages : strArray(cp.stages),
      // Q4 — a location the request only hopes for is kept beside the stated
      // ones (it ranks), and is never what the stated ones override.
      // A location named only to exclude it is never one the company must be in.
      locations: (base.company_profile.locations.length
        ? [...new Set([...base.company_profile.locations, ...hedgedLocations(ctx.originalUserQuery, strArray(cp.locations))])]
        : strArray(cp.locations).length ? strArray(cp.locations) : hedgedLocations(ctx.originalUserQuery))
        .filter((l) => !sameLocation(l, negatedLocations(ctx.originalUserQuery, strArray(cp.locations)))),
      ...(cp.geography_scope === "headquarters" || cp.geography_scope === "presence"
        ? { geography_scope: cp.geography_scope } : {}),
      ...(employee_range ? { employee_range } : {}),
      // One entry per company: "LlamaIndex and Llama Index" is one company (RC08).
      ...(base.company_profile.known_companies?.length
        ? { known_companies: dedupeSuppliedCompanies(base.company_profile.known_companies) }
        : (strArray(cp.known_companies).length ? { known_companies: dedupeSuppliedCompanies(strArray(cp.known_companies)) } : {})),
    },
    required_signals: signals,
    // Carried from whichever reading produced it — the model-compiled path
    // inherits the deterministic parser's note via `base`.
    ...((base.unrepresented_requirements ?? []).length
      ? { unrepresented_requirements: base.unrepresented_requirements }
      : {}),
    decision_makers: {
      roles: dmRoles.length ? dmRoles : base.decision_makers.roles,
      current_employment_required: dm.current_employment_required !== false &&
        (dmRoles.length > 0 || base.decision_makers.roles.length > 0),
    },
    hard_constraints: {
      ...((c.hard_constraints && typeof c.hard_constraints === "object") ? c.hard_constraints : {}),
      ...(excluded.length ? { excluded_company_types: excludedCompanyTypesConstraint(excluded) } : {}),
    },
    soft_preferences: (c.soft_preferences && typeof c.soft_preferences === "object") ? c.soft_preferences : {},
    required_capabilities,
    prohibited_capabilities,
    field_provenance: prov,
    confidence: Number.isFinite(Number(c.confidence))
      ? Math.min(1, Math.max(0, Number(c.confidence))) : 0.7,

    // R2: research strategies. Unknown values are DROPPED and named rather than
    // passed through — a strategy the executor cannot route is a plan for work
    // that will not happen.
    ...(() => {
      const raw = strArray(c.strategies);
      const kept = raw.filter(isMissionStrategy);
      for (const s of raw) {
        if (!isMissionStrategy(s)) repairs.push(`unknown_strategy_dropped:${s}`);
      }
      return kept.length ? { strategies: kept } : {};
    })(),

    // R1 constraint carry-through. Omitted rather than defaulted when the
    // candidate did not state them: absent means "not stated", and writing
    // `false` would turn silence into a claim the request never made.
    ...(c.no_broadening_requested === true ? { no_broadening_requested: true } : {}),
    ...(strArray(c.required_signal_terms).length
      ? { required_signal_terms: strArray(c.required_signal_terms) } : {}),
    ...(strArray(c.prohibitions).length ? { prohibitions: strArray(c.prohibitions) } : {}),
    ...(c.geography_is_hard === true ? { geography_is_hard: true } : {}),
    ...(REQUESTED_OUTPUTS.includes(c.proposed_output_intent)
      ? { proposed_output_intent: c.proposed_output_intent as RequestedOutput } : {}),
  };

  // ── THE DISAGREEMENT IS RECORDED. IT IS NO LONGER RESOLVED BY THE REGEX ───
  //
  // This block used to overwrite `requested_output`, `target_entity` and
  // `mission_type` from the deterministic reading whenever the two differed —
  // the three fields that decide what the run is FOR, and the three every
  // downstream projection reads. So the model could be the interpreter of every
  // field except the ones that mattered most, and a marker table in this file
  // silently answered "what did the user ask to receive?" instead.
  //
  // `parseLeadMissionDeterministic` decides `wantsPeople` from the presence of
  // the substring "lead", "contact" or a founder word. "Find companies hiring
  // SDRs so I can build a target LIST" contains none; "show me the job listings
  // for my leads" contains two. It is a keyword scan, and it was outranking a
  // model that had read the sentence.
  //
  // The disagreement is worth SEEING — it is the single most useful signal that
  // one of the two readings is wrong — so it is still recorded as a repair, and
  // `proposed_output_intent` still carries what the model proposed. What changed
  // is that the model's answer now stands. Schema validity is still enforced
  // above: an unrecognised value already falls back to the deterministic base,
  // so this can only ever hand through a value the contract permits.
  if (base.requested_output !== mission.requested_output) {
    repairs.push(
      `output_intent_disagreement:deterministic=${base.requested_output}:model=${mission.requested_output}`,
    );
  }
  if (base.target_entity !== mission.target_entity) {
    repairs.push(
      `target_entity_disagreement:deterministic=${base.target_entity}:model=${mission.target_entity}`,
    );
  }

  return {
    ok: errors.length === 0,
    mission,
    errors,
    repairs,
    source: repairs.length ? "gpt_repaired" : "gpt_validated",
  };
}

// -------------------------------------------------- Company Brain merge -----

export interface BrainMergeInput {
  /** Brain ICP industries/verticals. */
  industries?: string[];
  business_models?: string[];
  stages?: string[];
  locations?: string[];
  employee_min?: number | null;
  employee_max?: number | null;
  /**
   * The size bounds are an explicit numeric Brain rule the run enforces as a
   * hard policy (`compileEffectiveCompanyPolicy`), not a preference. Canary
   * 2a215d44 excluded 30 employers on it while the card never showed it.
   */
  employee_policy?: boolean;
}

/** A Company Brain value that narrows a field the user already closed. */
export interface BrainRefinement {
  /** e.g. "company_profile.verticals" */
  field: string;
  /** The user's value it refines, exactly as the mission carries it. */
  user_value: string;
  /** The Brain's value, normalised. */
  brain_value: string;
  /** The Brain's extra words beyond the user's value ("founder-led or small teams"). */
  qualifier: string;
}

/**
 * What the Brain adds to a user value it contains. "b2b saas (founder-led or
 * small teams)" over "b2b saas" → "founder-led or small teams". Empty when the
 * Brain says nothing more.
 */
/** `needle` occurs in `hay` as whole words ("b2b saas" in "b2b saas (x)"; "ai" not in "retail"). */
export function containsPhrase(hay: string, needle: string): boolean {
  const n = needle.trim().toLowerCase();
  if (!n) return false;
  const esc = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${esc}([^a-z0-9]|$)`).test(hay.toLowerCase());
}

export function refinementQualifier(userValue: string, brainValue: string): string {
  if (!containsPhrase(brainValue, userValue)) return "";
  const i = brainValue.toLowerCase().indexOf(userValue.toLowerCase());
  if (i < 0) return "";
  const rest = `${brainValue.slice(0, i)} ${brainValue.slice(i + userValue.length)}`;
  return rest.replace(/[()[\]{}]/g, " ").replace(/^[\s,;:—–-]+|[\s,;:—–-]+$/g, "").replace(/\s+/g, " ").trim();
}

export interface BrainMergeResult {
  mission: LeadMissionV1;
  /** Brain values NOT applied because they would widen an explicit request. */
  rejected_broadening: Array<{ field: string; values: string[]; reason: string }>;
  applied: Array<{ field: string; values: string[] }>;
}

/**
 * Merge the Company Brain into a mission.
 *
 * PRECEDENCE: explicit_user_request > workflow_edit > company_brain > system_default.
 *
 * The Brain FILLS a field the user left open. It never widens one the user
 * closed. When the user says "SaaS startups" and the Brain targets
 * ["B2B SaaS", "AI SaaS", "Recruiting Agencies"], the mission keeps SaaS: the
 * two SaaS entries are compatible refinements and "Recruiting Agencies" is a
 * different business the user did not ask for. Adding it silently is how a
 * founder outreach list acquires staffing firms.
 *
 * Rejected values are RETURNED, not discarded, so the UI can offer the broader
 * scope as an explicit choice rather than taking it.
 *
 * ── A CLOSED FIELD IS NEVER REWRITTEN (P5.2) ──────────────────────────────
 *
 * The Brain used to REPLACE the user's list with its "compatible refinement":
 * canary 62c8b188 asked for "B2B SaaS" and ran with the hard, user-explicit
 * requirement "b2b saas (founder-led or small teams)" — words the user never
 * said, which no evidence can establish, so every candidate stayed pending.
 *
 * Now the user's value stays exactly as stated. A Brain value that CONTAINS a
 * user value and says more is recorded in `brain_refinements` and becomes a
 * target sourced to the Brain. A Brain value the user's value contains
 * ("saas" under "b2b saas") is broader and is simply not needed. Only a Brain
 * rule that is genuinely enforced policy (`employee_policy`) is ever hard.
 */
export function mergeCompanyBrainIntoMission(
  mission: LeadMissionV1, brain: BrainMergeInput,
): BrainMergeResult {
  const rejected: BrainMergeResult["rejected_broadening"] = [];
  const applied: BrainMergeResult["applied"] = [];
  const prov = { ...mission.field_provenance };
  const refinements: BrainRefinement[] = [...(mission.brain_refinements ?? [])];
  const cp: MissionCompanyProfile = {
    ...mission.company_profile,
    business_models: [...mission.company_profile.business_models],
    verticals: [...mission.company_profile.verticals],
    stages: [...mission.company_profile.stages],
    locations: [...mission.company_profile.locations],
  };

  const norm = (xs: readonly string[] | undefined) =>
    [...new Set((xs ?? []).map((s) => String(s ?? "").trim().toLowerCase()).filter(Boolean))];

  /**
   * Compatible = one is a refinement of the other ("saas" vs "b2b saas").
   * WHOLE WORDS: "ai" is not inside "retail".
   */
  const compatible = (userVal: string, brainVal: string) =>
    containsPhrase(userVal, brainVal) || containsPhrase(brainVal, userVal);

  const mergeList = (
    field: string, userList: string[], brainList: string[],
  ): string[] => {
    const b = norm(brainList);
    if (!b.length) return userList;
    const existing = prov[field];
    const userClosed = userList.length > 0 &&
      (existing === "explicit_user_request" || existing === "workflow_edit");

    if (!userClosed) {
      if (userList.length === 0) {
        prov[field] = "company_brain";
        applied.push({ field, values: b });
        return b;
      }
      return userList;
    }
    // The user closed this field. Their list stands EXACTLY as stated; a Brain
    // value that narrows one of their values is recorded beside it, never
    // written over it.
    const u = norm(userList);
    const widening = b.filter((x) => !u.some((y) => compatible(y, x)));
    if (widening.length) {
      rejected.push({
        field, values: widening,
        reason: `outside the user's explicit ${field.split(".").pop()}: ${u.join(", ")}`,
      });
    }
    const noted: string[] = [];
    for (const x of b) {
      const user = u.find((y) => x !== y && containsPhrase(x, y));
      if (!user) continue;
      const qualifier = refinementQualifier(user, x);
      if (!qualifier) continue;
      if (refinements.some((r) => r.field === field && r.user_value === user && r.brain_value === x)) continue;
      refinements.push({ field, user_value: user, brain_value: x, qualifier });
      noted.push(x);
    }
    if (noted.length) applied.push({ field, values: noted });
    return userList;
  };

  cp.verticals = mergeList("company_profile.verticals", cp.verticals, brain.industries ?? []);
  cp.business_models = mergeList("company_profile.business_models", cp.business_models, brain.business_models ?? []);
  cp.stages = mergeList("company_profile.stages", cp.stages, brain.stages ?? []);
  cp.locations = mergeList("company_profile.locations", cp.locations, brain.locations ?? []);

  // SIZE. The Brain fills an absent range; it may only TIGHTEN a present one,
  // mirroring companyBrainEffectivePolicy so the two cannot disagree.
  // A range the USER did not state (the model filled it — often by copying the Brain it was shown)
  // is not the user's: it must not outrank the Brain, and the Brain's range is attributed to the
  // Brain, never shown as "inferred" (Brain TEST 2026-12-01: 10–200 read as GPT-inferred).
  const sizeProv = prov["company_profile.employee_range"];
  const proposed = mission.company_profile.employee_range;
  const inUserWords = (n: number | null | undefined) => n != null && new RegExp(`(^|[^0-9])${n}([^0-9]|$)`).test(String(mission.original_user_query ?? "").replace(/,/g, ""));
  const userStatedSize = sizeProv === "explicit_user_request" || sizeProv === "workflow_edit"
    // …or the user's own words carry its numbers ("under 50 people") even though the deterministic pass missed them.
    || (!!proposed && (inUserWords(proposed.min) || inUserWords(proposed.max)));
  const userRange = userStatedSize ? mission.company_profile.employee_range : undefined;
  const bMin = brain.employee_min ?? null, bMax = brain.employee_max ?? null;
  if (bMin != null || bMax != null) {
    if (!userRange) {
      cp.employee_range = {
        ...(bMin != null ? { min: bMin } : {}), ...(bMax != null ? { max: bMax } : {}),
      };
      prov["company_profile.employee_range"] = brain.employee_policy ? "company_brain_policy" : "company_brain";
      applied.push({ field: "company_profile.employee_range", values: [`${bMin ?? ""}-${bMax ?? ""}`] });
    } else {
      const next = { ...userRange };
      if (bMin != null && (next.min == null || bMin > next.min)) next.min = bMin;
      if (bMax != null && (next.max == null || bMax < next.max)) next.max = bMax;
      if (bMin != null && next.min !== bMin && userRange.min != null && bMin < userRange.min) {
        rejected.push({ field: "company_profile.employee_range", values: [`min ${bMin}`], reason: "would widen the user's minimum" });
      }
      if (bMax != null && next.max !== bMax && userRange.max != null && bMax > userRange.max) {
        rejected.push({ field: "company_profile.employee_range", values: [`max ${bMax}`], reason: "would widen the user's maximum" });
      }
      cp.employee_range = next;
    }
  }

  return {
    mission: {
      ...mission, company_profile: cp, field_provenance: prov,
      ...(refinements.length ? { brain_refinements: refinements } : {}),
    },
    rejected_broadening: rejected,
    applied,
  };
}
