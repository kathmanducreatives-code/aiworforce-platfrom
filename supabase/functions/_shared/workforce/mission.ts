// WORKFORCE MISSION — one request served by several agents, with explicit dependencies (2026-12-07). PURE.
//
// PERSISTENCE: NONE OF ITS OWN. A mission is stored once, on the coordinating assistant message
// (`messages.metadata.workforce_mission`). Its STATE is never stored: it is DERIVED, every time it
// is shown or resumed, from the records each agent's own workflow already keeps —
//   LISA    monitoring_plans (draft → approved → active) and lisa_scan_runs (run_key `plan:<id>:…`),
//           then signal_events created by that scan;
//   ATLAS   lead_candidates from a discovery (plan_id) and their verification verdicts, and the
//           workspace's Apify connection status (never the key);
//   ORION   the evaluation it posted for this mission (a later message carrying the mission id);
//   LYRA    content_item drafts with source_signal_id.
// So a mission cannot drift from the work, needs no migration, and resuming it never repeats a
// step that already completed (LISA's discovery is found, not rerun).
//
// APPROVALS stay where they are: LISA's plan in Monitoring plans (Approve → Run once), ATLAS's
// discovery in its Start card, ATLAS's verification in its verify_plan card, LYRA's draft in Content.
// The mission only shows them in one place. Cross-agent proposals use the existing collaboration
// contract (`collab/contract.ts`, `agent_handoffs`) when that held migration is applied.

import type { RequestV1 } from "../requestV1.ts";
import type { WorkforceAgent } from "../workforceRouting.ts";
import type { Directives } from "./directives.ts";
import type { TaskSpec, WorkforceCapability } from "./route.ts";
import type { MissionCompleteness } from "./missionCompleteness.ts";

export const WORKFORCE_MISSION_VERSION = "workforce-mission-1" as const;

export type TaskStatus =
  | "planned" | "waiting" | "awaiting_approval" | "ready" | "executing"
  | "completed" | "blocked" | "failed" | "cancelled";
export type MissionStatus =
  | "planned" | "awaiting_approval" | "executing" | "blocked" | "completed" | "failed" | "cancelled";

export interface UnderstoodPart {
  id: string; objective: string; entity: string; events: string[];
  filters: Array<{ field: string; value: unknown }>;
  references: Array<{ kind: string; value: string; cardinality: string | null }>;
  depends_on: string[];
}

/** What every handoff between tasks carries (PART 4). IDs only, never copied facts. */
export interface HandoffContext {
  workspace_id: string;
  mission_id: string;
  task_id: string;
  account_ids: string[];
  signal_ids: string[];
  lead_ids: string[];
  /** `signal_events:<id>`, `lead_candidates:<id>`: the evidence stays where it is stored. */
  evidence_refs: string[];
  /** Evidence authority as recorded (LISA verification level, ATLAS verdict). Never upgraded here. */
  authority: Array<{ ref: string; level: string }>;
  brain_fingerprint: string | null;
  gaps: string[];
  provider_requirements: Array<{ provider: string; status: ProviderState; why: string }>;
  approval: "not_needed" | "required" | "granted";
}

export type ProviderState = "available" | "not_connected" | "unknown" | "not_needed" | "not_deployed";

export interface MissionTask extends TaskSpec {
  status: TaskStatus;
  /** One plain sentence: what is happening or what the user does next. */
  next: string;
  blocker: string | null;
  spend: { estimated_usd: number | null; actual_usd: number | null; note: string | null };
  outputs: Record<string, unknown>;
  handoff: HandoffContext;
}

export interface WorkforceMission {
  version: typeof WORKFORCE_MISSION_VERSION;
  mission_id: string;
  workspace_id: string;
  conversation_id: string;
  created_at: string;
  utterance: string;
  addressed: WorkforceAgent | null;
  understood: UnderstoodPart[];
  directives: Directives;
  tasks: MissionTask[];
  status: MissionStatus;
  unknowns: string[];
  /** One sentence for the card's footer: the final result, or what remains. */
  result: string | null;
  /**
   * The mission's spend estimate (2026-12-18): the sum of the steps that have a price, and the steps
   * that may cost money but have none yet. A total is never shown as $0 while a step is unpriced.
   */
  estimate?: { known_usd: number; unpriced_task_ids: string[] };
  /** R3: the mission checked against the request's own ask inventory (missionCompleteness.ts). */
  check?: MissionCompleteness;
}

export function understoodParts(request: RequestV1): UnderstoodPart[] {
  return request.parts.map((p) => ({
    id: p.id, objective: p.objective, entity: p.subject.entity,
    events: (p.requirements ?? []).map((r) => String(r.event)),
    filters: (p.subject.filters ?? []).map((f) => ({ field: f.field, value: f.value })),
    references: (p.subject.references ?? []).map((r) => ({ kind: r.kind, value: r.value, cardinality: r.cardinality ?? null })),
    depends_on: p.depends_on ?? [],
  }));
}

const emptyHandoff = (workspace_id: string, mission_id: string, task_id: string): HandoffContext => ({
  workspace_id, mission_id, task_id, account_ids: [], signal_ids: [], lead_ids: [], evidence_refs: [], authority: [],
  brain_fingerprint: null, gaps: [], provider_requirements: [], approval: "not_needed",
});

export function createMission(i: {
  mission_id: string; workspace_id: string; conversation_id: string; created_at: string;
  request: RequestV1; tasks: TaskSpec[]; addressed: WorkforceAgent | null; directives: Directives;
  brain_fingerprint?: string | null;
}): WorkforceMission {
  const rolesKnown = i.tasks.some((t) => t.capability === "decision_maker_discovery" && (t.inputs?.roles?.values.length ?? 0) > 0);
  const m: WorkforceMission = {
    version: WORKFORCE_MISSION_VERSION, mission_id: i.mission_id, workspace_id: i.workspace_id,
    conversation_id: i.conversation_id, created_at: i.created_at, utterance: i.request.utterance,
    addressed: i.addressed, understood: understoodParts(i.request), directives: i.directives,
    tasks: i.tasks.map((t) => ({
      ...t, status: "planned", next: "", blocker: null, spend: { estimated_usd: null, actual_usd: null, note: null }, outputs: {},
      handoff: { ...emptyHandoff(i.workspace_id, i.mission_id, t.id), brain_fingerprint: i.brain_fingerprint ?? null },
    })),
    status: "planned",
    // A non-blocking question about which roles to target is not asked when the roles are already
    // known (the user's words, or the Company Brain's buyer personas as editable defaults).
    unknowns: (i.request.ambiguity ?? [])
      .filter((a) => !(rolesKnown && !a.blocking && /\b(role|persona|title|decision)/i.test(`${a.field} ${a.question}`)))
      .map((a) => a.question).filter(Boolean),
    result: null,
  };
  return deriveMission(m, EMPTY_FACTS);
}

// ── facts: read from each agent's own records by the caller ─────────────────────────────────

export interface MissionFacts {
  /** The LISA monitoring plan created for this mission (source_ref = this conversation, after the mission). */
  monitoringPlan: { id: string; status: string; estimated_usd: number | null; title: string | null } | null;
  /** Its latest scan run. */
  scan: { status: string; credits: number; model_usd: number; provider_calls: number } | null;
  /** Signals stored by that scan (or recorded since the mission began). */
  signals: Array<{ id: string; company: string | null; account_id: string | null; level: string; useful: boolean }>;
  /** An ATLAS discovery started for this mission. */
  atlasDiscovery: { plan_id: string; leads: number } | null;
  /** ATLAS leads in scope, with their verification verdict (null = never verified). */
  leads: Array<{ id: string; account_id: string | null; name: string | null; verdict: string | null }>;
  /** Workspace Apify connection (status only; the key is never read here). */
  apify: ProviderState;
  /** ORION's evaluation for this mission, when posted. */
  orion: { evaluated_at: string; recommendations: number } | null;
  /** LYRA drafts made from this mission's signals. */
  lyraDrafts: number;
  /** The user cancelled the mission (a stop of its LISA plan, or rejection). */
  cancelled: boolean;
  /**
   * Can ATLAS find decision-makers / check contact evidence on this deployment? The lead-action
   * function that does it (run-lead-action) is not deployed on Brain TEST: "not_deployed" until it is.
   * Optional so facts written before this field read as not deployed.
   */
  peopleCapability?: ProviderState;
}

export const EMPTY_FACTS: MissionFacts = {
  monitoringPlan: null, scan: null, signals: [], atlasDiscovery: null, leads: [], apify: "unknown",
  orion: null, lyraDrafts: 0, cancelled: false, peopleCapability: "not_deployed",
};

const SCAN_DONE = new Set(["ok", "partial", "empty"]);
const SCAN_FAILED = new Set(["failed", "budget_exhausted", "abandoned"]);
const PEOPLE_BLOCKER = "Finding decision-makers and checking contact evidence is not available on this workspace yet (the lead-action service is not deployed). Nothing will run and no price is quoted until it is.";
const rolesText = (t: MissionTask) => {
  const r = t.inputs?.roles;
  if (!r || !r.values.length) return "no roles given yet (add them before approval)";
  return `${r.values.join(", ")}${r.basis === "company_brain" ? " (from your Company Brain buyer personas — edit before approval)" : ""}`;
};
const APIFY_BLOCKER = "Apify is not connected for this workspace: connect your own Apify key in Integrations → Lead data providers. Nothing else is blocked.";
/** Steps that can cost money. ORION's evaluation, LISA's analysis and LYRA's drafts are free here. */
const PAID: ReadonlySet<string> = new Set(["market_event_discovery", "company_discovery", "identity_resolution", "company_verification",
  "company_research_planning", "decision_maker_discovery", "contact_verification"]);

/** Recompute every task's status, next step, spend and handoff from the facts. Total and pure. */
export function deriveMission(mission: WorkforceMission, f: MissionFacts): WorkforceMission {
  const done = new Map<string, TaskStatus>();
  const tasks: MissionTask[] = [];
  const sigIds = f.signals.map((s) => s.id);
  const useful = f.signals.filter((s) => s.useful);
  const resolvedAccounts = [...new Set(f.signals.map((s) => s.account_id).filter((x): x is string => !!x))];
  const unresolved = f.signals.filter((s) => !s.account_id && s.company).map((s) => s.company as string);
  const verified = f.leads.filter((l) => l.verdict === "qualified" || l.verdict === "rejected" || l.verdict === "pending");

  for (const t0 of mission.tasks) {
    const t: MissionTask = { ...t0, outputs: {}, blocker: null, handoff: { ...t0.handoff } };
    const hard = t.depends_on.map((d) => done.get(d));
    const hardReady = hard.every((s) => s === "completed");
    const hardDead = hard.some((s) => s === "failed" || s === "cancelled");
    const softStates = t.soft_depends_on.map((d) => done.get(d));
    const set = (status: TaskStatus, next: string, blocker: string | null = null) => { t.status = status; t.next = next; t.blocker = blocker; };
    t.handoff.signal_ids = sigIds;
    t.handoff.evidence_refs = sigIds.map((id) => `signal_events:${id}`);
    t.handoff.authority = f.signals.map((s) => ({ ref: `signal_events:${s.id}`, level: s.level }));

    if (f.cancelled) { set("cancelled", "Cancelled."); tasks.push(t); done.set(t.id, t.status); continue; }
    if (hardDead) { set("cancelled", "An earlier step did not complete, so this one will not run."); tasks.push(t); done.set(t.id, t.status); continue; }
    // A REQUIRED earlier step that is blocked blocks this one visibly: never a silent bypass, never an
    // endless wait. (Verification keeps its own rule below: it reports its own provider blocker.)
    const blockedOn = t.depends_on.filter((d) => done.get(d) === "blocked");
    const stepNo = (id: string) => `step ${mission.tasks.findIndex((x) => x.id === id) + 1}`;
    if (blockedOn.length && t.capability !== "company_verification") {
      set("blocked", `Needs ${blockedOn.map(stepNo).join(" and ")} first, which ${blockedOn.length === 1 ? "is" : "are"} blocked.`,
        tasks.find((x) => x.id === blockedOn[0])?.blocker ?? null);
      tasks.push(t); done.set(t.id, t.status); continue;
    }

    switch (t.capability as WorkforceCapability) {
      case "market_event_discovery": {
        const p = f.monitoringPlan;
        t.handoff.approval = p && (p.status === "approved" || p.status === "active") ? "granted" : "required";
        t.handoff.provider_requirements = [{ provider: "firecrawl", status: "available", why: "news and web search for market events (platform key, capped per run)" }];
        t.spend = { estimated_usd: p?.estimated_usd ?? null, actual_usd: f.scan ? Number(f.scan.model_usd ?? 0) : null,
          note: f.scan ? `${f.scan.provider_calls} provider requests, ${f.scan.credits} Firecrawl credits` : "capped per run; charged only after Run once" };
        if (!p) set("planned", "LISA prepares the scan plan.");
        else if (p.status === "rejected") set("cancelled", "The scan plan was rejected.");
        else if (p.status === "paused") set("cancelled", "The scan plan is paused.");
        else if (p.status === "draft") set("awaiting_approval", "Approve the scan plan on the Signals page → Monitoring plans, then press Run once.");
        else if (!f.scan) set("ready", "Approved. Press Run once on the Signals page to collect the events.");
        else if (f.scan.status === "running") set("executing", "LISA is scanning.");
        else if (SCAN_FAILED.has(f.scan.status)) set("failed", `The scan ended as ${f.scan.status}.`);
        else if (SCAN_DONE.has(f.scan.status)) {
          set("completed", `${f.signals.length} market events stored, ${useful.length} with corroborated or self-reported evidence.`);
          t.outputs = { signals: f.signals.length, useful: useful.length };
        } else set("executing", "LISA is scanning.");
        break;
      }
      case "company_discovery": {
        t.handoff.approval = f.atlasDiscovery ? "granted" : "required";
        if (f.atlasDiscovery) { set("completed", `${f.atlasDiscovery.leads} companies found.`); t.outputs = { plan_id: f.atlasDiscovery.plan_id, leads: f.atlasDiscovery.leads }; }
        else set("awaiting_approval", "Review ATLAS's discovery preview and press Start (the paid step).");
        break;
      }
      case "identity_resolution": {
        t.handoff.account_ids = resolvedAccounts;
        t.handoff.provider_requirements = [{ provider: "apify", status: f.apify, why: "read the LinkedIn company record for a company not yet in your workspace" }];
        if (!hardReady) { set("waiting", "Waits for LISA's events."); break; }
        t.outputs = { resolved: resolvedAccounts.length, provisional: unresolved.length };
        if (!unresolved.length) set("completed", `${resolvedAccounts.length} companies matched to existing accounts.`);
        else if (f.apify !== "available") {
          set("blocked", `${resolvedAccounts.length} matched to existing accounts; ${unresolved.length} stay provisional (name only — never treated as a confirmed identity).`, APIFY_BLOCKER);
        } else { t.handoff.approval = "required"; set("awaiting_approval", `${unresolved.length} companies need ATLAS research to confirm who they are. Approve ATLAS's research plan.`); }
        break;
      }
      case "company_verification": {
        t.handoff.lead_ids = f.leads.map((l) => l.id);
        t.handoff.account_ids = [...new Set([...resolvedAccounts, ...f.leads.map((l) => l.account_id).filter((x): x is string => !!x)])];
        t.handoff.provider_requirements = [{ provider: "apify", status: f.apify, why: "LinkedIn company record and official website for ATLAS verification" }];
        t.handoff.gaps = f.leads.filter((l) => !l.verdict).map((l) => `${l.name ?? l.id}: not verified`);
        t.spend = { estimated_usd: 0.25, actual_usd: null, note: "worst case at the default cap; planning is free" };
        if (!hardReady && !hard.every((s) => s === "completed" || s === "blocked")) { set("waiting", "Waits for the companies to verify."); break; }
        if (f.leads.length && verified.length === f.leads.length) { set("completed", `${verified.length} companies verified.`); t.outputs = { verified: verified.length }; break; }
        if (f.apify !== "available") { set("blocked", "Verification is planned, not run: no qualification has been invented.", APIFY_BLOCKER); break; }
        t.handoff.approval = "required";
        set("awaiting_approval", "Review ATLAS's verification plan (free) and approve its capped spend.");
        break;
      }
      case "decision_maker_discovery":
      case "contact_verification": {
        const cap = f.peopleCapability ?? "not_deployed";
        t.handoff.provider_requirements = [{ provider: "lead_actions", status: cap,
          why: t.capability === "decision_maker_discovery" ? "find people in the requested roles at the companies in scope" : "check the contact evidence of the people found" }];
        t.spend = { estimated_usd: null, actual_usd: null, note: cap === "available" ? "priced by ATLAS's plan before approval" : "no price: the capability is not available here" };
        const what = t.capability === "decision_maker_discovery" ? `Roles: ${rolesText(t)}.` : "Contact evidence for the decision-makers found.";
        if (cap !== "available") { set("blocked", `${what} Planned, not run.`, PEOPLE_BLOCKER); break; }
        if (!hardReady) { set("waiting", `${what} Waits for the companies.`); break; }
        t.handoff.approval = "required";
        set("awaiting_approval", `${what} Review ATLAS's plan and approve it before anything runs.`);
        break;
      }
      case "opportunity_evaluation":
      case "opportunity_prioritisation": {
        // The requested number of recommendations (R3: "recommend the three best") is part of the step.
        const want = t.inputs?.count ?? null;
        const top = want ? ` Recommends the ${want} best, as asked.` : "";
        if (!hardReady) { set("waiting", `Waits for the discovery.${top}`); break; }
        const unverified = softStates.some((s) => s !== undefined && s !== "completed");
        if (f.orion) {
          const n = want ? Math.min(want, f.orion.recommendations) : f.orion.recommendations;
          set("completed", `Evaluated${unverified ? " from unverified evidence (ATLAS's checks are not complete)" : ""}; ${n} ${want ? `of the ${want} requested ` : ""}recommendation${n === 1 ? "" : "s"}.`);
        } else set("ready", `Ready: ask ORION to resume this mission to evaluate and prioritise${unverified ? " (on unverified evidence where ATLAS has not checked it, labelled as such)" : ""}.${top}`);
        break;
      }
      case "signal_analysis":
        if (!hardReady) set("waiting", "Waits for the scan's evidence; nothing has been analysed yet.");
        else set("ready", "Ready: ask LISA to analyse the new signals.");
        break;
      case "content_draft":
      case "content_ideas":
        if (!hardReady) set("waiting", "Optional. Waits for ORION's evaluation.");
        else if (f.lyraDrafts) set("completed", `${f.lyraDrafts} drafts saved (unpublished).`);
        else set("ready", "Optional: on the Signals page, open a verified signal → Turn into post. LYRA saves a draft; nothing is published.");
        break;
      default:
        set(hardReady ? "ready" : "waiting", hardReady ? "Ready." : "Waits for an earlier step.");
    }
    tasks.push(t);
    done.set(t.id, t.status);
  }

  const required = tasks.filter((t) => !t.optional);
  const any = (s: TaskStatus) => required.some((t) => t.status === s);
  const status: MissionStatus =
    f.cancelled || (required.length > 0 && required.every((t) => t.status === "cancelled")) ? "cancelled"
    : any("failed") ? "failed"
    : required.every((t) => t.status === "completed") ? "completed"
    : any("executing") ? "executing"
    : any("awaiting_approval") ? "awaiting_approval"
    : any("blocked") ? "blocked"
    : "planned";
  const unknowns = [...new Set([...mission.unknowns,
    ...(f.apify !== "available" && tasks.some((t) => t.status === "blocked" && t.blocker === APIFY_BLOCKER)
      ? ["Company identity, size, industry and business model are unverified until ATLAS can read them (Apify)."] : []),
    ...(unresolved.length ? [`${unresolved.length} companies are known by name only.`] : []),
  ])];
  const blocked = tasks.filter((t) => t.status === "blocked");
  // WHY each step is blocked, named for what it is: a provider the workspace has not connected is not
  // the same thing as a service that is not deployed here (hosted 0b8a6d75: the undeployed lead-action
  // service was summarised as "blocked by a provider").
  const byProvider = blocked.filter((t) => t.blocker === APIFY_BLOCKER).length;
  const byService = blocked.filter((t) => t.blocker === PEOPLE_BLOCKER).length;
  const other = blocked.length - byProvider - byService;
  const why = [
    byProvider ? `${byProvider} wait${byProvider === 1 ? "s" : ""} for a provider connection (Apify)` : "",
    byService ? `${byService} need${byService === 1 ? "s" : ""} a capability that is not deployed on this workspace` : "",
    other ? `${other} blocked` : "",
  ].filter(Boolean).join(", ");
  // What still moves (R3): "every other step continues" only when another step can. A one-step mission,
  // or one whose remaining steps all wait on the blocked one, says that nothing else runs yet.
  const moving = tasks.filter((t) => !["blocked", "cancelled", "completed", "failed"].includes(t.status)).length;
  const rest = moving ? `The other ${moving === 1 ? "step continues" : `${moving} steps continue`}`
    : tasks.length === 1 ? "Nothing else is planned in this mission" : "No other step can run until it is resolved";
  const resumable = tasks.some((t) => t.capability === "market_event_discovery" || t.capability === "company_discovery") ? " without repeating discovery" : "";
  const result = status === "completed" ? "All steps completed."
    : blocked.length ? `${blocked.length} step${blocked.length === 1 ? "" : "s"} blocked: ${why}. ${rest}, and the mission can be resumed${resumable}.`
    : null;
  const live = tasks.filter((t) => t.status !== "cancelled" && t.status !== "completed");
  const estimate = {
    known_usd: Math.round(live.reduce((s, t) => s + (t.spend.estimated_usd ?? 0), 0) * 1000) / 1000,
    unpriced_task_ids: live.filter((t) => PAID.has(t.capability) && t.spend.estimated_usd == null).map((t) => t.id),
  };
  return { ...mission, tasks, status, unknowns, result, estimate };
}

const AGENT_NAME: Record<WorkforceAgent, string> = { orion: "ORION", lisa: "LISA", atlas: "ATLAS", lyra: "LYRA" };
const STATUS_WORDS: Record<TaskStatus, string> = {
  planned: "planned", waiting: "waiting", awaiting_approval: "awaiting your approval", ready: "ready",
  executing: "running", completed: "done", blocked: "blocked", failed: "failed", cancelled: "cancelled",
};

/** The estimate line: priced steps summed, unpriced steps named — never "$0" while one is unpriced. */
export function estimateText(m: WorkforceMission): string {
  const e = m.estimate;
  if (!e) return "";
  const steps = e.unpriced_task_ids.map((id) => m.tasks.findIndex((t) => t.id === id) + 1);
  const known = `$${e.known_usd.toFixed(2)}`;
  if (!steps.length) return `Estimated: ${known}${e.known_usd === 0 ? " (no paid step)" : ""}.`;
  const list = `step${steps.length === 1 ? "" : "s"} ${steps.join(", ")}`;
  return e.known_usd > 0
    ? `Estimated: ${known} for the priced steps, plus ${list}, not priced yet.`
    : `Estimated: not priced yet (${list}).`;
}

/** Distinct agents a mission involves. */
export const missionAgents = (m: Pick<WorkforceMission, "tasks">) => new Set(m.tasks.map((t) => t.agent)).size;

/**
 * The sentence that introduces a mission card. "More than one agent" only when that is true: a
 * people step is a mission because it is approval-gated, even when ATLAS is the only agent.
 */
export function missionLead(m: Pick<WorkforceMission, "tasks">): string {
  return missionAgents(m) > 1
    ? "This needs more than one agent, so I planned it as a mission."
    : `This is one ${AGENT_NAME[m.tasks[0]?.agent ?? "atlas"]} task with an approval-gated step, so I planned it as a mission.`;
}

/** The mission as chat text (the card shows the same data; this is the accessible fallback). */
export function renderMission(m: WorkforceMission): string {
  const understood = m.understood.map((p) => {
    const ev = p.events.length ? ` (${p.events.join(", ")})` : "";
    const filters = p.filters.map((f) => `${f.field}: ${Array.isArray(f.value) ? f.value.join("/") : typeof f.value === "object" ? JSON.stringify(f.value) : String(f.value)}`).join("; ");
    return `${p.objective} ${p.entity}${ev}${filters ? ` — ${filters}` : ""}`;
  }).join(" → ");
  const lines = m.tasks.map((t, i) => {
    const deps = t.depends_on.length ? ` · after ${t.depends_on.map((d) => d.replace("t", "step ")).join(", ")}` : "";
    return `${i + 1}. **${AGENT_NAME[t.agent]}** — ${t.title}${t.optional ? " (optional)" : ""}: *${STATUS_WORDS[t.status]}*${deps}. ${t.next}${t.blocker ? ` **Blocked:** ${t.blocker}` : ""}`;
  });
  return [
    `**Mission** (${m.status.replace("_", " ")}). I understood: ${understood}.`,
    ...lines,
    m.unknowns.length ? `Unknown so far: ${m.unknowns.join(" ")}` : "",
    m.estimate ? estimateText(m) : "",
    "Nothing is bought or published from this chat: each paid step waits for its own approval.",
    m.result ?? "",
  ].filter(Boolean).join("\n\n");
}
