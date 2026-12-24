// COMPANY BRAIN · STRATEGIC INTELLIGENCE P5 — decision events: record, read, learn, propose.
// (2026-12-24; NOT wired: no edge function imports this yet. Needs held migration
// 20261224120000_brain_decision_events.sql, which is applied only in the local contract lane.)
//
//   recordDecision      a person accepted / rejected a lead, account, signal or recommendation.
//                       Goes through brain_decision_record, which re-checks session + membership +
//                       role in the writing transaction; a viewer's decision is refused.
//   readDecisionEvents  the learning window (120 days) for one workspace, newest first, bounded.
//   brainScopeOf        the Brain's hard scope (targets, exclusions, size, personas) for learning.
//   learningPass        decisionLearning.learnFromDecisions + the client-side proposal validator.
//                       Returns proposals READY to submit; it writes nothing.
//   submitLearned       hands proposals to company_brain_proposal_submit. They are served only
//                       after a person approves them on the Company Brain page.
//
// Nothing here gates, filters or excludes. Learned items are `preference` / `learned_ranking`, which
// rank only (precedence: Brain preference < Brain policy < the user's explicit request).

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import { proposalError, type ProposalInput } from "../brainMemoryModel.ts";
import {
  LEARNING_THRESHOLDS, learnFromDecisions, type BrainScope, type DecisionEvent, type LearnedProposal, type LearningResult,
} from "./decisionLearning.ts";

export const DECISION_SURFACES = ["orion_card", "orion_chat", "atlas_review", "lisa_signal", "company_brain_page"] as const;
export type DecisionSurface = typeof DECISION_SURFACES[number];
/** The agent that submits learned proposals (the strategist; any of the four is allowed by SQL). */
export const LEARNING_AGENT = "orion";
/** Rows read per learning pass: enough for 120 days of a busy team, bounded either way. */
export const DECISION_READ_LIMIT = 2000;

export interface DecisionRecordInput {
  workspace_id: string;
  actor_id: string;
  session_id: string;
  subject_kind: DecisionEvent["subject_kind"];
  subject_ref: string;
  outcome: DecisionEvent["outcome"];
  reason_code?: string | null;
  source_surface: DecisionSurface;
  /** What the person SAW. Unknown keys and wrong types are dropped by the database. */
  features: DecisionEvent["features"];
  idempotency_key: string;
}
export type DecisionRecordResult =
  | { outcome: "ok"; id: string; replayed: boolean }
  | { outcome: "invalid"; reason: string }
  | { outcome: "session_invalid" | "not_member" | "forbidden_role" | "error"; reason?: string };

// deno-lint-ignore no-explicit-any
type Resp = PromiseLike<{ data: any; error: { message: string } | null }>;
export interface RpcDb { rpc(fn: string, params: Record<string, unknown>): Resp }
export interface QueryDb {
  // deno-lint-ignore no-explicit-any
  from(table: string): any;
}

export async function recordDecision(db: RpcDb, i: DecisionRecordInput): Promise<DecisionRecordResult> {
  const { data, error } = await db.rpc("brain_decision_record", {
    p_workspace_id: i.workspace_id, p_actor_id: i.actor_id, p_session_id: i.session_id,
    p_payload: {
      subject_kind: i.subject_kind, subject_ref: i.subject_ref, outcome: i.outcome, reason_code: i.reason_code ?? null,
      source_surface: i.source_surface, features: i.features ?? {},
    },
    p_idempotency_key: i.idempotency_key,
  });
  if (error) return { outcome: "error", reason: error.message };
  return data as DecisionRecordResult;
}

export async function readDecisionEvents(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<DecisionEvent[]> {
  const since = new Date(now.getTime() - LEARNING_THRESHOLDS.WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await db.from("brain_decision_events")
    .select("id, subject_kind, subject_ref, outcome, reason_code, features, decided_by, decided_at")
    .eq("workspace_id", workspaceId).gte("decided_at", since)
    .order("decided_at", { ascending: false }).limit(DECISION_READ_LIMIT);
  if (error) throw new Error(`decision events unavailable: ${error.message}`);
  return ((data ?? []) as Array<Record<string, unknown>>).map((r) => ({
    id: String(r.id), subject_kind: r.subject_kind as DecisionEvent["subject_kind"], subject_ref: String(r.subject_ref),
    outcome: r.outcome as DecisionEvent["outcome"], reason_code: (r.reason_code as string | null) ?? null,
    decided_at: new Date(String(r.decided_at)).toISOString(), decided_by: String(r.decided_by),
    features: (r.features ?? {}) as DecisionEvent["features"],
  }));
}

/** dedupe_keys of learned proposals still waiting for a person: not offered again until reviewed. */
export async function pendingLearnedKeys(db: QueryDb, workspaceId: string): Promise<Set<string>> {
  const { data, error } = await db.from("company_brain_memory_proposals").select("dedupe_key")
    .eq("workspace_id", workspaceId).eq("category", "learned_ranking").eq("status", "pending").limit(1000);
  if (error) throw new Error(`proposals unavailable: ${error.message}`);
  return new Set(((data ?? []) as Array<{ dedupe_key: string }>).map((r) => r.dedupe_key));
}

/** dedupe_keys of learned proposals a person already rejected: never proposed again. */
export async function rejectedLearnedKeys(db: QueryDb, workspaceId: string): Promise<Set<string>> {
  const { data, error } = await db.from("company_brain_memory_proposals").select("dedupe_key")
    .eq("workspace_id", workspaceId).eq("category", "learned_ranking").eq("status", "rejected").limit(1000);
  if (error) throw new Error(`proposals unavailable: ${error.message}`);
  return new Set(((data ?? []) as Array<{ dedupe_key: string }>).map((r) => r.dedupe_key));
}

const strs = (v: unknown): string[] => Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
const num = (v: unknown): number | null => typeof v === "number" && Number.isFinite(v) ? v : null;

/** The hard scope learning must stay inside. Exclusions come from the profile AND approved memory. */
export function brainScopeOf(ctx: SharedBrainContext): BrainScope {
  const c = (ctx.canonical ?? {}) as unknown as Record<string, Record<string, unknown> | undefined>;
  const t = c.target_customer ?? {};
  const size = (t.company_size ?? {}) as Record<string, unknown>;
  const dq = c.disqualifiers ?? {};
  const personas = c.buyer_personas ?? {};
  const uniq = (xs: string[]) => [...new Map(xs.map((x) => [x.trim().toLowerCase(), x.trim()])).values()];
  return {
    industries: uniq(strs(t.industries)),
    excluded_industries: uniq([...strs(dq.industries), ...(ctx.exclusions?.industries ?? [])]),
    geography: uniq(strs(t.geography)),
    size: { min: num(size.min), max: num(size.max) },
    personas: uniq(strs((personas as Record<string, unknown>).titles)),
  };
}

export interface LearningPassResult {
  ready: LearnedProposal[];
  /** Proposals the client-side validator refused (should never happen; kept visible, not dropped silently). */
  refused: Array<{ dedupe_key: string; reason: string }>;
  scope_questions: LearningResult["scope_questions"];
  held: LearningResult["held"];
  ignored_record_reasons: number;
  events_considered: number;
  /** Patterns already waiting in the review queue (not offered again, so they never use a run's slots). */
  already_waiting: number;
}

export function learningPass(
  ctx: SharedBrainContext, events: ReadonlyArray<DecisionEvent>,
  opts: { now?: Date; rejected_dedupe_keys?: ReadonlySet<string>; pending_dedupe_keys?: ReadonlySet<string> } = {},
): LearningPassResult {
  const res = learnFromDecisions(events, brainScopeOf(ctx), { now: opts.now, rejected_dedupe_keys: opts.rejected_dedupe_keys });
  // Already approved and served: proposing it again would only queue a duplicate for review.
  const known = new Set((ctx.strategy?.learned ?? []).map((l) => `${l.feature}|${l.key}|${l.direction}`));
  const ready: LearnedProposal[] = [], refused: LearningPassResult["refused"] = [];
  let already_waiting = 0;
  for (const p of res.proposals) {
    if (known.has(`${p.value.feature}|${p.value.key}|${p.value.direction}`)) continue;
    if (opts.pending_dedupe_keys?.has(p.dedupe_key)) { already_waiting++; continue; }
    const err = proposalError(p as unknown as ProposalInput, LEARNING_AGENT);
    if (err) refused.push({ dedupe_key: p.dedupe_key, reason: err }); else ready.push(p);
  }
  return { ready, refused, scope_questions: res.scope_questions, held: res.held, ignored_record_reasons: res.ignored_record_reasons, events_considered: events.length, already_waiting };
}

export async function submitLearned(db: RpcDb, workspaceId: string, proposals: ReadonlyArray<LearnedProposal>): Promise<Array<{ dedupe_key: string; outcome: string; proposal_id?: string }>> {
  const out: Array<{ dedupe_key: string; outcome: string; proposal_id?: string }> = [];
  for (const p of proposals) {
    const { data, error } = await db.rpc("company_brain_proposal_submit", { p_workspace_id: workspaceId, p_agent: LEARNING_AGENT, p_payload: p });
    out.push(error ? { dedupe_key: p.dedupe_key, outcome: "error" } : { dedupe_key: p.dedupe_key, outcome: String(data?.outcome), proposal_id: data?.proposal_id });
  }
  return out;
}

// ─────────────────────────────────────────────────────────── W8 volume caps
// A person reviews every learned proposal, so the queue must stay readable: at most PER_RUN per run
// and PER_DAY per workspace in any 24 hours. What does not fit waits for the next run (the pattern
// is still there); nothing is dropped from the decisions themselves.
export const LEARNING_CAPS = { PER_RUN: 3, PER_DAY: 5 } as const;

/** Learned proposals created for this workspace in the last 24 hours (any status). */
export async function learnedProposalsLastDay(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<number> {
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const { data, error } = await db.from("company_brain_memory_proposals").select("id")
    .eq("workspace_id", workspaceId).eq("category", "learned_ranking").gte("created_at", since).limit(100);
  if (error) throw new Error(`proposals unavailable: ${error.message}`);
  return (data ?? []).length;
}

/** Pure: which ready proposals go now (strongest evidence first) and which wait for a later run. */
export function capProposals(ready: ReadonlyArray<LearnedProposal>, usedToday: number):
  { submit: LearnedProposal[]; deferred: LearnedProposal[]; budget: number } {
  const budget = Math.max(0, Math.min(LEARNING_CAPS.PER_RUN, LEARNING_CAPS.PER_DAY - usedToday));
  const ordered = [...ready].sort((a, b) =>
    (a.confidence === b.confidence ? 0 : a.confidence === "high" ? -1 : 1) ||
    b.evidence.length - a.evidence.length || a.dedupe_key.localeCompare(b.dedupe_key));
  return { submit: ordered.slice(0, budget), deferred: ordered.slice(budget), budget };
}

/** What a person sees for one learned proposal (preview and the run's answer). Never raw evidence ids. */
export function learnedSummary(p: LearnedProposal): { dedupe_key: string; feature: string; key: string; direction: string; label: string; confidence: string; evidence_shown: number; rationale: string } {
  return { dedupe_key: p.dedupe_key, feature: p.value.feature, key: p.value.key, direction: p.value.direction, label: p.value.label,
    confidence: p.confidence, evidence_shown: p.evidence.length, rationale: p.rationale };
}
