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
}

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

/** A company population defined ONLY by market news (no role, no job-posting evidence). */
const isMarketEventCompanySearch = (part: RequestPart) =>
  part.subject.entity === "company" && events(part).length > 0 && events(part).every((e) => NEWS_EVENTS.has(e)) && !hasRole(part);

interface PartWork { agent: WorkforceAgent; capability: WorkforceCapability; servedBy: "turn" | "router" }

/** What ONE understood part needs. Null: not workforce-specific (the router serves it). */
export function classifyPart(part: RequestPart, ctx: RouteContext, priorDiscovery: boolean): PartWork | null {
  const lisaHinted = ctx.addressed === "lisa" || ctx.panelMode !== null;
  const e = part.subject.entity;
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
const PRODUCES: ReadonlySet<WorkforceCapability> = new Set(["market_event_discovery", "company_discovery", "company_verification", "company_research_planning", "identity_resolution"]);

export function decideWorkforce(request: RequestV1, ctx: RouteContext): WorkforceDecision {
  // 1. Controls of EXISTING plans. Never create, never run: answered by the plan's own controls.
  if (ctx.directives.control) {
    const agent: WorkforceAgent = ctx.directives.control === "resume" ? "orion" : "lisa";
    return { ...base("directive", agent, "plan_control", `control: ${ctx.directives.control}`), kind: "plan_control", control: ctx.directives.control };
  }

  // 2. Every part, judged on its own (Chat Brain already split the message and set depends_on).
  const work: Array<{ part: RequestPart; w: PartWork | null }> = [];
  const doneBefore = new Set<string>();
  for (const part of request.parts) {
    const deps = part.depends_on ?? [];
    const prior = deps.some((d) => doneBefore.has(d)) ||
      // a later part that names no dependency but follows discovery in the same message
      (deps.length === 0 && work.some((x) => x.w && PRODUCES.has(x.w.capability)) && (part.subject.references ?? []).some((r) => r.kind === "prior_result"));
    let w = classifyPart(part, ctx, prior);
    if (w && ctx.directives.no_verify && (w.capability === "company_verification" || w.capability === "company_research_planning") && prior) w = null;
    work.push({ part, w });
    if (w && PRODUCES.has(w.capability)) doneBefore.add(part.id);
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

  // 4. More than one agent: a mission with explicit dependencies.
  if (agents.size > 1) return missionDecision(served, ctx);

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
  opportunity_evaluation: "Evaluate the opportunities",
  opportunity_prioritisation: "Prioritise the best opportunities",
  content_ideas: "Suggest content topics",
  content_draft: "Draft content (unpublished)",
  workspace_answer: "Answer from the workspace",
  plan_control: "Control an existing plan",
};

/**
 * The mission's task graph. A part's own work, expanded where one ask is two steps of the workflow
 * (ATLAS: resolve identities, then verify; ORION: evaluate, then prioritise). Dependencies come
 * from Chat Brain's `depends_on` (and order, for an earlier discovery the part points back at).
 * ORION depends HARD on discovery and SOFT on ATLAS verification: a blocked verification never
 * stops ORION, it only labels ORION's evidence "not verified".
 */
function missionDecision(served: Array<{ part: RequestPart; w: PartWork }>, ctx: RouteContext): WorkforceDecision {
  const tasks: TaskSpec[] = [];
  const byPart = new Map<string, string[]>(); // part id → its task ids (last one is what dependents wait for)
  let n = 0;
  const add = (agent: WorkforceAgent, capability: WorkforceCapability, part: RequestPart, depends_on: string[], soft: string[] = [], optional = false) => {
    const id = `t${++n}`;
    tasks.push({ id, agent, capability, title: TITLES[capability], part_ids: [part.id], depends_on, soft_depends_on: soft, optional });
    byPart.set(part.id, [...(byPart.get(part.id) ?? []), id]);
    return id;
  };
  const lastOf = (partIds: string[]) => partIds.flatMap((p) => (byPart.get(p) ?? []).slice(-1));
  let lastDiscovery: string[] = [];
  let verification: string[] = [];
  // ONE LISA discovery per message: several independent market-event parts (the understanding split
  // one ask's scope clauses into parts) are one scan plan, never duplicate steps.
  let lisaDiscovery: string | null = null;
  for (const { part, w } of served) {
    const explicit = lastOf(part.depends_on ?? []);
    const deps = explicit.length ? explicit : (w.capability === "market_event_discovery" || w.capability === "company_discovery") ? [] : tasks.length ? [tasks[tasks.length - 1].id] : [];
    switch (w.capability) {
      case "market_event_discovery":
        if (lisaDiscovery && deps.length === 0) {
          const t = tasks.find((x) => x.id === lisaDiscovery)!;
          t.part_ids.push(part.id);
          byPart.set(part.id, [...(byPart.get(part.id) ?? []), t.id]);
          lastDiscovery = [t.id];
          break;
        }
        lastDiscovery = [add(w.agent, w.capability, part, deps)];
        lisaDiscovery = lastDiscovery[0];
        break;
      case "company_discovery":
        lastDiscovery = [add(w.agent, w.capability, part, deps)];
        break;
      case "company_verification":
      case "company_research_planning": {
        if (ctx.directives.no_verify) break;
        // Companies from LISA events first need an identity ATLAS can verify.
        const fromEvents = tasks.some((t) => deps.includes(t.id) && t.capability === "market_event_discovery");
        const resolve = fromEvents ? add("atlas", "identity_resolution", part, deps) : null;
        verification = [add("atlas", "company_verification", part, resolve ? [resolve] : deps)];
        break;
      }
      case "opportunity_evaluation": {
        // Hard on discovery, soft on verification.
        const hard = deps.filter((d) => !verification.includes(d) && !tasks.find((t) => t.id === d && t.agent === "atlas" && t.capability === "identity_resolution"));
        const evaluate = add("orion", "opportunity_evaluation", part, hard.length ? hard : lastDiscovery, verification);
        add("orion", "opportunity_prioritisation", part, [evaluate]);
        break;
      }
      case "signal_analysis":
        add("lisa", "signal_analysis", part, deps.length ? deps : lastDiscovery);
        break;
      case "content_draft":
      case "content_ideas":
        add("lyra", w.capability, part, deps, [], true);
        break;
      default:
        add(w.agent, w.capability, part, deps);
    }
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
