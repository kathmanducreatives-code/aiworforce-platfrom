// ONE WORKFORCE ROUTER (2026-12-07). PURE.
//
// ROOT CAUSE THIS REPLACES. pilot-chat decided WHICH AGENT and WHAT KIND OF WORK before it asked
// Chat Brain what the message meant: an @mention or a keyword (`workforceRouting.routeSpecialist`,
// `lisaModeForMessage`, `detectVerifyIntent`) sent the message straight into a LISA, ATLAS or LYRA
// prose turn, which returned before `understandRequest` ran. So:
//   - "@LISA find new expansion announcements" was answered as an analysis of OLD signals;
//   - every new phrasing needed one more regex;
//   - a request that spans agents ("find them, qualify them, recommend") could only ever reach ONE.
//
// NOW. Every message is understood first (RequestV1). The addressed agent (an @mention, a selected
// agent, the Signals panel) is a HINT that travels into understanding and into this function. It
// says whose work is meant. It never decides the objective. This function reads the understood
// parts and returns:
//   - a single agent turn (LISA discovery or analysis, ATLAS verification or planning, LYRA ideas);
//   - a MISSION, when the parts need more than one agent, with explicit dependencies; or
//   - "router", meaning the existing objective router serves it (ORION read and converse, compose,
//     ATLAS sourcing missions, market research, URL analysis), exactly as before.
//
// Deterministic text rules remain ONLY for approval, spend and plan controls (`directives.ts`)
// and, when understanding itself FAILED, as a labelled fallback (`fallbackDecision`) so an
// addressed agent still answers. The fallback is never the primary path.

import type { RequestPart, RequestV1 } from "../requestV1.ts";
import { routeSpecialist, type WorkforceAgent } from "../workforceRouting.ts";
import { lisaModeForMessage, type LisaMode } from "../lisaConverse.ts";
import type { Directives, PlanControl } from "./directives.ts";

export const WORKFORCE_ROUTE_VERSION = "workforce-route-1" as const;

/** Planner-facing work types. Each maps to ONE existing implementation (see the doc's matrix). */
export type WorkforceCapability =
  | "market_event_discovery"     // LISA: monitoring plan draft → approve → Run once (lisa-monitor)
  | "signal_analysis"            // LISA: recorded signals, scan history and plans (no provider)
  | "company_discovery"          // ATLAS: the existing sourcing mission (preview → Start)
  | "identity_resolution"        // ATLAS: LISA company → account (reuse; new identities need research)
  | "company_verification"       // ATLAS: lead-pipeline verify_plan / verify_run
  | "company_research_planning"  // ATLAS: qualification plan + signal → ATLAS handoff (planning only)
  | "decision_maker_discovery"   // ATLAS: people in buying roles at companies already in scope (lead action)
  | "contact_verification"       // ATLAS: contact evidence for those people (only when explicitly asked)
  | "opportunity_evaluation"     // ORION: evidence-backed evaluation (executive brief engine)
  | "opportunity_prioritisation" // ORION: ranking with the Company Brain
  | "content_ideas"              // LYRA: topics from verified intelligence
  | "content_draft"              // LYRA: compose → content_item DRAFT (never published)
  | "workspace_answer"           // ORION: read / converse through the existing router
  | "plan_control";              // run / stop / resume an EXISTING plan or mission

export interface TaskSpec {
  id: string;
  agent: WorkforceAgent;
  capability: WorkforceCapability;
  title: string;
  /** RequestV1 part ids this task serves. */
  part_ids: string[];
  /** Must be completed first. */
  depends_on: string[];
  /** Used when completed, but the task proceeds without it (labelled) if it is blocked. */
  soft_depends_on: string[];
  optional: boolean;
  /** What the task works with, when the request or the Company Brain supplied it. Editable before approval. */
  inputs?: {
    roles?: RoleInput;
    /** The output count the request asked of this step's part ("recommend the three best" → 3). R3. */
    count?: number;
  };
}

/** Roles for decision-maker work: the user's own words first, else the Company Brain's buyer personas. */
export interface RoleInput { values: string[]; basis: "request" | "company_brain" | "none"; editable: true }

export type LisaTurnMode = Exclude<LisaMode, "watch">;

export type WorkforceDecision = {
  version: typeof WORKFORCE_ROUTE_VERSION;
  basis: "understanding" | "fallback" | "directive";
  agent: WorkforceAgent;
  capability: WorkforceCapability;
  reason: string;
} & (
  | { kind: "lisa_discovery"; followup_analysis: boolean; part_ids: string[] }
  | { kind: "lisa_analysis"; mode: LisaTurnMode }
  | { kind: "atlas_verify"; requested_count: number | null }
  | { kind: "atlas_plan"; reference_origin: ReferenceOrigin; execution_requested: boolean }
  | { kind: "lyra_ideas" }
  | { kind: "mission"; tasks: TaskSpec[]; first: TaskSpec }
  | { kind: "plan_control"; control: PlanControl }
  | { kind: "router" }
);

export interface RouteContext {
  /** The agent the user addressed (selected in the UI, @mention, "ask X"). A hint. */
  addressed: WorkforceAgent | null;
  /** The Signals page panel's chip, when the message came from it. A hint. */
  panelMode: LisaMode | null;
  directives: Directives;
  /** Company Brain buyer persona titles: editable defaults for decision-maker work when no role was asked. */
  buyerPersonas?: string[] | null;
}

// ── what a part asks for ──────────────────────────────────────────────────────────────────────

/** News events LISA observes in the market. Hiring by COMPANY is ATLAS's job-postings source. */
const NEWS_EVENTS: ReadonlySet<string> = new Set(["expansion", "funding", "product_launch", "leadership_change"]);
/** Every event LISA can watch for when the subject is the market or a signal. */
const LISA_EVENTS: ReadonlySet<string> = new Set([...NEWS_EVENTS, "hiring", "technology", "headcount_change"]);
const LINKEDIN_URL = /linkedin\.com\//i;

export type ReferenceOrigin = "signals" | "leads" | "named" | null;
/**
 * WHERE a reference points: LISA's recorded signals, ATLAS's recorded companies, or a name. This is
 * reference resolution on the user's own words for the reference ("the companies LISA found",
 * "that expansion announcement"), not agent routing.
 */
const SIGNAL_REFERENCE = /\b(lisa|signals?|announcements?|announced|events?|news|expansions?|funding rounds?|launch(?:es)?|market changes?)\b/i;
export function referenceOrigin(part: RequestPart): ReferenceOrigin {
  const refs = part.subject.references ?? [];
  if (!refs.length) return part.subject.entity === "signal" ? "signals" : null;
  if (part.subject.entity === "signal" || refs.some((r) => SIGNAL_REFERENCE.test(r.value ?? ""))) return "signals";
  if (refs.some((r) => r.kind === "prior_result" || r.kind === "saved_set")) return "leads";
  return "named";
}

const isGroup = (part: RequestPart) =>
  (part.subject.references ?? []).some((r) => r.cardinality === "all") || (part.output.count ?? 0) > 1;
const events = (part: RequestPart) => (part.requirements ?? []).map((r) => r.event as string);
const hasRole = (part: RequestPart) => (part.subject.filters ?? []).some((f) => f.field === "role");
const isEngagement = (part: RequestPart) =>
  part.subject.entity === "content" || part.subject.entity === "competitor" ||
  events(part).some((e) => e === "post" || e === "comment") ||
  (part.subject.references ?? []).some((r) => LINKEDIN_URL.test(r.value ?? ""));

/** Work on PEOPLE (decision-makers, contacts): the subject is a person, or the part names a role. */
const isPersonWork = (part: RequestPart) => part.subject.entity === "person" || hasRole(part);
const heldRefs = (part: RequestPart) => (part.subject.references ?? []).some((r) => r.kind === "saved_set" || r.kind === "prior_result");

/** A company population defined ONLY by market news (no role, no job-posting evidence). */
const isMarketEventCompanySearch = (part: RequestPart) =>
  part.subject.entity === "company" && events(part).length > 0 && events(part).every((e) => NEWS_EVENTS.has(e)) && !hasRole(part);

interface PartWork { agent: WorkforceAgent; capability: WorkforceCapability; servedBy: "turn" | "router" }

/** What ONE understood part needs. Null: not workforce-specific (the router serves it). */
export function classifyPart(part: RequestPart, ctx: RouteContext, priorDiscovery: boolean, priorPeople = false): PartWork | null {
  const lisaHinted = ctx.addressed === "lisa" || ctx.panelMode !== null;
  const e = part.subject.entity;
  // PEOPLE AT COMPANIES ALREADY IN SCOPE (2026-12-16). Finding decision-makers at the companies an
  // earlier step produces (or the workspace holds) is decision-maker discovery, never a second company
  // verification. Checking the contact evidence of people an earlier step finds is contact verification.
  if ((part.objective === "research" || part.objective === "source") && isPersonWork(part) && !isEngagement(part)) {
    if (priorPeople && part.objective === "research") return { agent: "atlas", capability: "contact_verification", servedBy: "turn" };
    if (priorDiscovery || (part.objective === "research" && heldRefs(part))) return { agent: "atlas", capability: "decision_maker_discovery", servedBy: "turn" };
  }
  switch (part.objective) {
    case "source":
    case "monitor": {
      if (isEngagement(part)) return null;
      if (e === "signal" || e === "market") {
        const marketEvents = events(part).some((x) => LISA_EVENTS.has(x));
        if (part.objective === "monitor" || marketEvents || lisaHinted || e === "market") {
          return { agent: "lisa", capability: "market_event_discovery", servedBy: part.objective === "monitor" ? "router" : "turn" };
        }
        return null;
      }
      if (isMarketEventCompanySearch(part) || (lisaHinted && e === "company" && !hasRole(part))) {
        return { agent: "lisa", capability: "market_event_discovery", servedBy: part.objective === "monitor" ? "router" : "turn" };
      }
      if (part.objective === "monitor") return { agent: "lisa", capability: "market_event_discovery", servedBy: "router" };
      return { agent: "atlas", capability: "company_discovery", servedBy: "router" };
    }
    case "research": {
      if (e === "market" || isEngagement(part)) return null;
      // Reading facts out of the events a discovery in this message finds is LISA's work on those
      // events — never company research (normalizeParts usually folds it into the discovery).
      if (e === "signal" && priorDiscovery) return { agent: "lisa", capability: "signal_analysis", servedBy: "turn" };
      const origin = referenceOrigin(part);
      if (origin === "signals") return { agent: "atlas", capability: "company_research_planning", servedBy: "turn" };
      const savedSet = (part.subject.references ?? []).some((r) => r.kind === "saved_set");
      if ((origin === "leads" && (isGroup(part) || savedSet)) || priorDiscovery) {
        return { agent: "atlas", capability: "company_verification", servedBy: "turn" };
      }
      if (ctx.addressed === "atlas") return { agent: "atlas", capability: "company_research_planning", servedBy: "turn" };
      return null;
    }
    case "read":
    case "converse": {
      if (priorDiscovery && (e === "signal" || e === "market")) return { agent: "lisa", capability: "signal_analysis", servedBy: "turn" };
      if (priorDiscovery) return { agent: "orion", capability: "opportunity_evaluation", servedBy: "turn" };
      if (lisaHinted) return { agent: "lisa", capability: "signal_analysis", servedBy: "turn" };
      if (ctx.addressed === "atlas") return { agent: "atlas", capability: "company_research_planning", servedBy: "turn" };
      if (ctx.addressed === "lyra" || (part.objective === "converse" && e === "content")) return { agent: "lyra", capability: "content_ideas", servedBy: "turn" };
      return null;
    }
    case "compose":
      // Topics, ideas or angles (an answer) are LYRA's ideas; a post or draft (an artifact) is compose.
      if (part.output.shape !== "artifact") return { agent: "lyra", capability: "content_ideas", servedBy: "turn" };
      return { agent: "lyra", capability: "content_draft", servedBy: "router" };
  }
  return null;
}

// ── the decision ──────────────────────────────────────────────────────────────────────────────

const base = (basis: WorkforceDecision["basis"], agent: WorkforceAgent, capability: WorkforceCapability, reason: string) =>
  ({ version: WORKFORCE_ROUTE_VERSION, basis, agent, capability, reason });

const analysisMode = (ctx: RouteContext, part: RequestPart | undefined): LisaTurnMode => {
  if (ctx.panelMode === "brief" || ctx.panelMode === "ask" || ctx.panelMode === "analyze") return ctx.panelMode;
  return part?.objective === "read" && !(part.subject.references ?? []).length ? "brief" : "analyze";
};

/** Discovery-shaped work: what a later part may depend on. */
const PRODUCES: ReadonlySet<WorkforceCapability> = new Set(["market_event_discovery", "company_discovery", "company_verification", "company_research_planning", "identity_resolution", "decision_maker_discovery"]);
/** Work that yields PEOPLE a later part may check. */
const PRODUCES_PEOPLE: ReadonlySet<WorkforceCapability> = new Set(["decision_maker_discovery"]);

export function decideWorkforce(request: RequestV1, ctx: RouteContext): WorkforceDecision {
  // 1. Controls of EXISTING plans. Never create, never run: answered by the plan's own controls.
  if (ctx.directives.control) {
    const agent: WorkforceAgent = ctx.directives.control === "resume" ? "orion" : "lisa";
    return { ...base("directive", agent, "plan_control", `control: ${ctx.directives.control}`), kind: "plan_control", control: ctx.directives.control };
  }

  // 2. Every part, judged on its own (Chat Brain already split the message and set depends_on).
  const work: Array<{ part: RequestPart; w: PartWork | null }> = [];
  const doneBefore = new Set<string>();
  const peopleBefore = new Set<string>();
  const orionBefore = new Set<string>();
  for (const part of request.parts) {
    const deps = part.depends_on ?? [];
    const prior = deps.some((d) => doneBefore.has(d)) ||
      // a later part that names no dependency but follows discovery in the same message
      (deps.length === 0 && work.some((x) => x.w && PRODUCES.has(x.w.capability)) && (part.subject.references ?? []).some((r) => r.kind === "prior_result"));
    const priorPeople = deps.some((d) => peopleBefore.has(d));
    // A further analysis of ORION's own evaluation in this message ("then prioritise them") is ORION's work too.
    const afterOrion = (part.objective === "read" || part.objective === "converse") && deps.some((d) => orionBefore.has(d));
    let w = classifyPart(part, ctx, prior || afterOrion, priorPeople);
    if (w && ctx.directives.no_verify && (w.capability === "company_verification" || w.capability === "company_research_planning" || w.capability === "contact_verification") && prior) w = null;
    work.push({ part, w });
    if (w && PRODUCES.has(w.capability)) doneBefore.add(part.id);
    if (w && PRODUCES_PEOPLE.has(w.capability)) peopleBefore.add(part.id);
    if (w && w.capability === "opportunity_evaluation") orionBefore.add(part.id);
  }
  const servedAll = work.filter((x): x is { part: RequestPart; w: PartWork } => x.w !== null);
  // "LISA-only task": the user's explicit agent restriction narrows the plan to that agent's work.
  // Never when the restricted agent's work depends on another agent's step in this message (an
  // ORION recommendation over what LISA finds): dropping the producer would leave nothing to analyse,
  // so the full plan stands (and still needs approval step by step).
  const only = ctx.directives.only_agent ?? null;
  const kept = only ? servedAll.filter((x) => x.w.agent === only) : servedAll;
  const keptIds = new Set(kept.map((x) => x.part.id));
  const dependsOnDropped = (id: string, seen = new Set<string>()): boolean => {
    if (seen.has(id)) return false; seen.add(id);
    const p = request.parts.find((x) => x.id === id);
    return !!p && (p.depends_on ?? []).some((d) => (!keptIds.has(d) && servedAll.some((x) => x.part.id === d)) || dependsOnDropped(d, seen));
  };
  const served = only && kept.length && !kept.some((x) => dependsOnDropped(x.part.id)) ? kept : servedAll;
  if (served.length === 0 && ctx.panelMode === "watch") {
    return { ...base("understanding", "lisa", "market_event_discovery", "the Watch chip: LISA prepares a scan plan"),
      kind: "lisa_discovery", followup_analysis: false, part_ids: [] };
  }
  if (served.length === 0) {
    return { ...base("understanding", ctx.addressed ?? "orion", "workspace_answer", "no workforce-specific part: the objective router serves it"), kind: "router" };
  }

  // The Signals panel's Watch chip is an explicit UI choice (not a keyword): it is always discovery.
  if (ctx.panelMode === "watch" && !served.some((x) => x.w.capability === "market_event_discovery")) {
    return { ...base("understanding", "lisa", "market_event_discovery", "the Watch chip: LISA prepares a scan plan"),
      kind: "lisa_discovery", followup_analysis: false, part_ids: [] };
  }
  const agents = new Set(served.map((x) => x.w.agent));
  const caps = served.map((x) => x.w.capability);

  // 3. LISA discovery, optionally followed by LISA's analysis of what it finds: one LISA turn.
  if (agents.size === 1 && agents.has("lisa") && caps.includes("market_event_discovery")) {
    const discovery = served.filter((x) => x.w.capability === "market_event_discovery");
    // A plain `monitor` request keeps the existing monitor route (it is LISA's plan already).
    if (discovery.every((x) => x.w.servedBy === "router") && !caps.includes("signal_analysis")) {
      return { ...base("understanding", "lisa", "market_event_discovery", "monitor: LISA monitoring plan (existing route)"), kind: "router" };
    }
    return {
      ...base("understanding", "lisa", "market_event_discovery", "the request asks for NEW market events: LISA prepares a scan plan"),
      kind: "lisa_discovery", followup_analysis: caps.includes("signal_analysis"), part_ids: discovery.map((x) => x.part.id),
    };
  }

  // 4. More than one agent, or work on people (its availability and roles are shown step by step):
  // a mission with explicit dependencies.
  if (agents.size > 1 || caps.some((c) => c === "decision_maker_discovery" || c === "contact_verification")) return missionDecision(served, ctx);

  // 5. One agent, one kind of work.
  const { part, w } = served[0];
  switch (w.capability) {
    case "signal_analysis":
      return { ...base("understanding", "lisa", w.capability, "a question about recorded market signals"), kind: "lisa_analysis", mode: analysisMode(ctx, part) };
    case "company_verification":
      return { ...base("understanding", "atlas", w.capability, "existing companies to check: verify, never search again"), kind: "atlas_verify", requested_count: part.output.count ?? null };
    case "company_research_planning":
      return { ...base("understanding", "atlas", w.capability, "ATLAS plans the research; nothing is bought from chat"),
        kind: "atlas_plan", reference_origin: referenceOrigin(part), execution_requested: request.authority?.may_spend === true && !ctx.directives.plan_only };
    case "content_ideas":
      return { ...base("understanding", "lyra", w.capability, "content topics from verified intelligence"), kind: "lyra_ideas" };
    default:
      // company_discovery, content_draft, market_event_discovery served by router, ORION evaluation of held data
      return { ...base("understanding", w.agent, w.capability, "served by the existing surface for this objective"), kind: "router" };
  }
}

const TITLES: Record<WorkforceCapability, string> = {
  market_event_discovery: "Discover market events",
  signal_analysis: "Explain the signals found",
  company_discovery: "Find matching companies",
  identity_resolution: "Resolve company identities",
  company_verification: "Verify and qualify against the Company Brain",
  company_research_planning: "Plan research on the referenced companies",
  decision_maker_discovery: "Find the decision-makers",
  contact_verification: "Verify the contacts",
  opportunity_evaluation: "Evaluate and prioritise the opportunities",
  opportunity_prioritisation: "Prioritise the best opportunities",
  content_ideas: "Suggest content topics",
  content_draft: "Draft content (unpublished)",
  workspace_answer: "Answer from the workspace",
  plan_control: "Control an existing plan",
};

/** Steps that ACQUIRE new evidence about companies or people (ATLAS). */
const ACQUISITION: ReadonlySet<WorkforceCapability> = new Set(["identity_resolution", "company_verification", "company_research_planning", "decision_maker_discovery", "contact_verification"]);
const DISCOVERY_CAPS: ReadonlySet<WorkforceCapability> = new Set(["market_event_discovery", "company_discovery"]);
/** A qualifier on the requested OUTCOME that only verified evidence satisfies ("only verified companies"). */
const VERIFIED_DEMAND = /\b(verified|confirmed)\b/i;
export function demandsVerified(part: RequestPart): boolean {
  const c = part.constraints;
  return [...(c?.evidence ?? []), ...(c?.conditions ?? [])].some((x) => VERIFIED_DEMAND.test(String(x)));
}
/** What a verification must establish: required events and freshness, evidence, population filters. */
export function researchScope(part: RequestPart): string {
  const req = (part.requirements ?? []).map((r) => `${r.event}/${r.recency_days ?? ""}`).sort();
  const ev = (part.constraints?.evidence ?? []).map((x) => String(x).trim().toLowerCase()).sort();
  const filters = (part.subject.filters ?? []).filter((f) => f.field !== "role").map((f) => JSON.stringify([f.field, f.op, f.value])).sort();
  return JSON.stringify({ req, ev, filters, only: !!part.constraints?.requirements_exclusive });
}
/** Words that name people in general, not a role: "relevant decision-makers" leaves the roles open. */
const GENERIC_PEOPLE = /^(the |relevant |key |right |appropriate )?(decision[- ]?makers?|contacts?|people|persons?|buyers?|stakeholders?|leaders?|executives?)$/i;
const uniqCi = (xs: string[]) => { const seen = new Set<string>(); return xs.filter((x) => { const k = x.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; }); };
/** The user's own role words first; else the Company Brain's buyer personas as editable defaults. Never a question. */
export function rolesFor(part: RequestPart, ctx: RouteContext): RoleInput {
  const said = uniqCi([
    ...(part.subject.filters ?? []).filter((f) => f.field === "role" && f.op !== "not").flatMap((f) => Array.isArray(f.value) ? f.value : [f.value]),
    ...(part.requirements ?? []).flatMap((r) => r.qualifier?.role_terms ?? []),
  ].map((x) => String(x ?? "").trim()).filter((x) => x && !GENERIC_PEOPLE.test(x)));
  if (said.length) return { values: said, basis: "request", editable: true };
  const brain = uniqCi((ctx.buyerPersonas ?? []).map((x) => String(x ?? "").trim()).filter(Boolean)).slice(0, 8);
  return brain.length ? { values: brain, basis: "company_brain", editable: true } : { values: [], basis: "none", editable: true };
}

/**
 * The mission's task graph (2026-12-16). Each understood part is served by the step its outcome needs,
 * and steps are built ONCE per equivalent company population and research scope:
 *   • a POPULATION is what a step works on: the companies one discovery finds, or the held records a
 *     part references. Two asks over the same population share its identity resolution;
 *   • a verification is shared only when its scope (required events, freshness, evidence, filters) is
 *     the same — a genuinely different check of the same companies stays its own step (and its own cap);
 *   • decision-makers are their own step (never a second company verification), keyed by population and roles.
 * DEPENDENCIES FOLLOW THE REQUESTED OUTCOME. Acquisition depends hard on what it needs (decision-makers
 * on company identities; on verification only when the reading orders them after it; contact checks on
 * the people). Analysis (ORION) depends hard on discovery and SOFT on ATLAS's evidence — it proceeds on
 * what is available, labelled — unless the outcome itself demands verified evidence, which makes that
 * evidence hard. A hard step that is blocked blocks its dependents visibly (deriveMission): nothing
 * waits forever and nothing required is skipped.
 */
function missionDecision(served: Array<{ part: RequestPart; w: PartWork }>, ctx: RouteContext): WorkforceDecision {
  const tasks: TaskSpec[] = [];
  const byKey = new Map<string, TaskSpec>();
  const outcome = new Map<string, string[]>();     // part id → the task ids its dependents wait for
  const taskPop = new Map<string, string>();       // task id → the company population it works on
  const popDiscovery = new Map<string, string[]>(); // population → the discovery tasks that produce it
  const popFromEvents = new Set<string>();         // populations known only from market events (need identities)
  const partPop = new Map<string, string>();       // part id → its population (independent parts sharing one scan differ)
  let n = 0;
  const get = (id: string) => tasks.find((t) => t.id === id)!;
  const add = (key: string | null, agent: WorkforceAgent, capability: WorkforceCapability, part: RequestPart, pop: string,
    hard: string[], soft: string[] = [], optional = false, inputs?: TaskSpec["inputs"]): TaskSpec => {
    // REQUESTED OUTPUT COUNT (R3): "recommend the three best" is a constraint on the step that serves that
    // part, carried as data (the card, ORION's resume and the mission validator read it).
    const count = typeof part.output?.count === "number" && part.output.count > 0 ? part.output.count : null;
    if (count) inputs = { ...(inputs ?? {}), count };
    const found = key ? byKey.get(key) : undefined;
    if (found) {
      if (!found.part_ids.includes(part.id)) found.part_ids.push(part.id);
      if (count && found.inputs?.count == null) found.inputs = { ...(found.inputs ?? {}), count };
      return found;
    }
    const h = [...new Set(hard)];
    const t: TaskSpec = { id: `t${++n}`, agent, capability, title: TITLES[capability], part_ids: [part.id],
      depends_on: h, soft_depends_on: [...new Set(soft)].filter((x) => !h.includes(x)), optional, ...(inputs ? { inputs } : {}) };
    tasks.push(t); taskPop.set(t.id, pop); if (key) byKey.set(key, t);
    return t;
  };
  const closure = (ids: string[]): TaskSpec[] => {
    const seen = new Set<string>(); const out: TaskSpec[] = [];
    const visit = (id: string) => { if (seen.has(id)) return; seen.add(id); const t = get(id); if (!t) return; out.push(t); [...t.depends_on, ...t.soft_depends_on].forEach(visit); };
    ids.forEach(visit);
    return out;
  };
  const identityFor = (pop: string, part: RequestPart) => popFromEvents.has(pop)
    ? add(`identity|${pop}`, "atlas", "identity_resolution", part, pop, popDiscovery.get(pop) ?? []) : null;
  let lastDiscovery: string[] = [];
  let lisaDiscovery: TaskSpec | null = null;
  let orionFirst: TaskSpec | null = null;

  for (const { part, w } of served) {
    const explicit = [...new Set((part.depends_on ?? []).flatMap((d) => outcome.get(d) ?? []))];
    const deps = explicit.length ? explicit : DISCOVERY_CAPS.has(w.capability) ? [] : tasks.length ? [tasks[tasks.length - 1].id] : [];
    const refs = (part.subject.references ?? []).map((r) => `${r.kind}:${String(r.value ?? "").trim().toLowerCase()}`).sort();
    const upPops = [...new Set((explicit.length
      ? (part.depends_on ?? []).map((d) => partPop.get(d))
      : deps.map((d) => taskPop.get(d))).filter((x): x is string => !!x))].sort();
    const pop = upPops.length ? upPops.join("+") : refs.length ? `refs:${refs.join(",")}` : "workspace";
    let served_by: TaskSpec | null = null;
    switch (w.capability) {
      case "market_event_discovery": {
        // ONE LISA discovery per message: independent market-event parts are one scan plan.
        // Each part keeps its OWN population (different filters = different companies) inside the one scan.
        if (lisaDiscovery && deps.length === 0) {
          const t = lisaDiscovery; t.part_ids.push(part.id);
          const own = `pop:${t.id}/${part.id}`; partPop.set(part.id, own); popDiscovery.set(own, [t.id]); popFromEvents.add(own);
          served_by = t; break;
        }
        const t = add(null, w.agent, w.capability, part, "", deps);
        const own = `pop:${t.id}`; taskPop.set(t.id, own); partPop.set(part.id, own); popDiscovery.set(own, [t.id]); popFromEvents.add(own);
        lisaDiscovery = t; lastDiscovery = [t.id]; served_by = t;
        break;
      }
      case "company_discovery": {
        const t = add(null, w.agent, w.capability, part, "", deps);
        const own = `pop:${t.id}`; taskPop.set(t.id, own); partPop.set(part.id, own); popDiscovery.set(own, [t.id]);
        lastDiscovery = [t.id]; served_by = t;
        break;
      }
      case "company_verification":
      case "company_research_planning": {
        if (ctx.directives.no_verify) break;
        const identity = identityFor(pop, part);
        served_by = add(`verify|${pop}|${researchScope(part)}`, "atlas", "company_verification", part, pop, identity ? [identity.id] : deps);
        break;
      }
      case "decision_maker_discovery": {
        const identity = identityFor(pop, part);
        // Ordered after a verification by the reading: people at VERIFIED companies (hard). Otherwise the
        // population's verifications only label the result (soft) — ICP qualification is not a universal gate.
        const orderedAfter = deps.filter((d) => get(d)?.capability === "company_verification");
        const hard = [...(identity ? [identity.id] : deps.filter((d) => get(d)?.capability !== "company_verification")), ...orderedAfter];
        const soft = tasks.filter((t) => t.capability === "company_verification" && taskPop.get(t.id) === pop).map((t) => t.id);
        const roles = rolesFor(part, ctx);
        served_by = add(`dm|${pop}|${roles.values.map((r) => r.toLowerCase()).sort().join(",")}`, "atlas", "decision_maker_discovery", part, pop, hard, soft, false, { roles });
        break;
      }
      case "contact_verification":
        served_by = add(`cv|${deps.join(",")}|${researchScope(part)}`, "atlas", "contact_verification", part, pop, deps);
        break;
      case "opportunity_evaluation": {
        // ONE ORION step for evaluation and prioritisation (one outcome); a second ORION ask in the same
        // message is its own step after the first.
        const ups = closure(deps);
        const strict = demandsVerified(part);
        const hard = ups.filter((t) => !ACQUISITION.has(t.capability) || (strict && (t.capability === "company_verification" || t.capability === "contact_verification"))).map((t) => t.id);
        const soft = ups.filter((t) => ACQUISITION.has(t.capability) && t.capability !== "identity_resolution" && !hard.includes(t.id)).map((t) => t.id);
        served_by = orionFirst
          ? add(null, "orion", "opportunity_prioritisation", part, pop, [orionFirst.id, ...hard], soft)
          : add(null, "orion", "opportunity_evaluation", part, pop, hard.length || ups.length ? hard : lastDiscovery, soft);
        orionFirst ??= served_by;
        break;
      }
      case "signal_analysis":
        served_by = add(null, "lisa", "signal_analysis", part, pop, deps.length ? deps : lastDiscovery);
        break;
      case "content_draft":
      case "content_ideas":
        served_by = add(null, "lyra", w.capability, part, pop, deps, [], true);
        break;
      default:
        served_by = add(null, w.agent, w.capability, part, pop, deps);
    }
    if (served_by) outcome.set(part.id, [served_by.id]);
    if (!partPop.has(part.id)) partPop.set(part.id, pop);
  }
  const first = tasks.find((t) => t.depends_on.length === 0) ?? tasks[0];
  return {
    ...base("understanding", "orion", "opportunity_evaluation", `the request needs ${[...new Set(tasks.map((t) => t.agent))].join(", ")}: ORION coordinates a mission`),
    kind: "mission", tasks, first,
  };
}

// ── when understanding FAILED ─────────────────────────────────────────────────────────────────

/**
 * Understanding failed (provider outage, unreadable answer). An ADDRESSED agent still answers, from
 * the previous deterministic reading, labelled `basis: "fallback"`. An unaddressed message gets the
 * existing clarification (router). Never spends: every fallback turn is planning or analysis.
 */
export function fallbackDecision(message: string, ctx: RouteContext): WorkforceDecision {
  if (ctx.directives.control) {
    return { ...base("directive", ctx.directives.control === "resume" ? "orion" : "lisa", "plan_control", `control: ${ctx.directives.control}`), kind: "plan_control", control: ctx.directives.control };
  }
  const lisa = ctx.panelMode !== null || ctx.addressed === "lisa";
  if (lisa) {
    const mode = lisaModeForMessage(message, ctx.panelMode);
    if (mode === "watch") return { ...base("fallback", "lisa", "market_event_discovery", "understanding unavailable: discovery wording"), kind: "lisa_discovery", followup_analysis: false, part_ids: [] };
    return { ...base("fallback", "lisa", "signal_analysis", "understanding unavailable: analysis wording"), kind: "lisa_analysis", mode };
  }
  if (ctx.addressed === "atlas" || ctx.addressed === "lyra") {
    const s = routeSpecialist({ requested: ctx.addressed, message, recordedCompanies: [] });
    if (s.agent === "atlas" && !s.sourcing) return { ...base("fallback", "atlas", "company_research_planning", "understanding unavailable"), kind: "atlas_plan", reference_origin: null, execution_requested: false };
    if (s.agent === "lyra") return { ...base("fallback", "lyra", "content_ideas", "understanding unavailable"), kind: "lyra_ideas" };
  }
  return { ...base("fallback", ctx.addressed ?? "orion", "workspace_answer", "understanding unavailable: clarify"), kind: "router" };
}
