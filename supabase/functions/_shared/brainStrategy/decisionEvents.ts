// COMPANY BRAIN · STRATEGIC INTELLIGENCE P5 — decision events: record, read, learn, propose.
// (2026-12-24; wired by W7/W8 through decisionActions.ts. Needs held migrations
// 20261224120000_brain_decision_events.sql and, for F1 reasons and notes, 20261225120000_brain_decision_feedback.sql;
// both are applied only in the local contract lane.)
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
  LEARNING_THRESHOLDS, learnFromDecisions, reviewLearned, type BrainScope, type DecisionEvent, type LearnedItemRef, type LearnedProposal,
  type LearnedReview, type LearningResult,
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
type Resp = PromiseLike<{ data: any; error: { message: string } | null }>; // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped Supabase client surface (as the deno-lint-ignore says)
export interface RpcDb { rpc(fn: string, params: Record<string, unknown>): Resp }
export interface QueryDb {
  // deno-lint-ignore no-explicit-any
  from(table: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped Supabase client surface (as the deno-lint-ignore says)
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

// ─────────────────────────────────────────────────────────── F1 feedback
export interface FeedbackRecordInput {
  workspace_id: string; actor_id: string; session_id: string;
  decision_event_ids: string[]; reasons: string[]; note: string | null;
  via: "at_decision" | "later" | "question_answer"; idempotency_key: string;
}
export type FeedbackRecordResult =
  | { outcome: "ok"; ids: string[]; replayed: boolean }
  | { outcome: "invalid" | "not_found"; reason: string }
  | { outcome: "session_invalid" | "not_member" | "forbidden_role" | "error"; reason?: string };

/** Through brain_decision_feedback_record (held 20261225120000), which re-checks session + membership + role. */
export async function recordFeedback(db: RpcDb, i: FeedbackRecordInput): Promise<FeedbackRecordResult> {
  const { data, error } = await db.rpc("brain_decision_feedback_record", {
    p_workspace_id: i.workspace_id, p_actor_id: i.actor_id, p_session_id: i.session_id,
    p_payload: { decision_event_ids: i.decision_event_ids, reasons: i.reasons, note: i.note, via: i.via },
    p_idempotency_key: i.idempotency_key,
  });
  if (error) return { outcome: "error", reason: error.message };
  return data as FeedbackRecordResult;
}

const missingFeedback = (m: string) => /brain_decision_feedback.*(does not exist|not find|schema cache)|PGRST20[02]/i.test(m);
export const FEEDBACK_READ_LIMIT = 4000;

/**
 * The latest reasons per decision in the learning window. `null` when the feedback migration is not
 * applied (decision events alone still work, as before F1).
 */
export async function readDecisionFeedback(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<Map<string, string[]> | null> {
  const since = new Date(now.getTime() - LEARNING_THRESHOLDS.WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await db.from("brain_decision_feedback")
    .select("decision_event_id, reasons, given_at")
    .eq("workspace_id", workspaceId).gte("given_at", since)
    .order("given_at", { ascending: false }).limit(FEEDBACK_READ_LIMIT);
  if (error) { if (missingFeedback(error.message)) return null; throw new Error(`decision feedback unavailable: ${error.message}`); }
  const out = new Map<string, string[]>();
  // Newest first: the first row per decision is the latest; a later correction replaces earlier reasons.
  for (const r of (data ?? []) as Array<{ decision_event_id: string; reasons: string[] | null }>) {
    if (!out.has(r.decision_event_id)) out.set(r.decision_event_id, Array.isArray(r.reasons) ? r.reasons : []);
  }
  return out;
}

/** Events with their latest feedback attached, plus whether feedback could be read at all. */
export async function readLearningInputs(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<{ events: DecisionEvent[]; feedback_available: boolean }> {
  const [raw, fb] = await Promise.all([readRawDecisionEvents(db, workspaceId, now), readDecisionFeedback(db, workspaceId, now)]);
  return { events: fb ? raw.map((e) => (fb.has(e.id) ? { ...e, reasons: fb.get(e.id)! } : e)) : raw, feedback_available: fb !== null };
}

/** The learning window's decisions WITH their latest feedback (when the feedback store exists). */
export async function readDecisionEvents(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<DecisionEvent[]> {
  return (await readLearningInputs(db, workspaceId, now)).events;
}

async function readRawDecisionEvents(db: QueryDb, workspaceId: string, now: Date = new Date()): Promise<DecisionEvent[]> {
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
  /** F1: ambiguous patterns asked as one question each (decision ids stay on the server). */
  questions: LearningResult["questions"];
  /** F1: approved learned rankings that newer decisions disagree with, or that are due a look. */
  reviews: LearnedReview[];
  explained: number; unexplained: number; explanations: Record<string, number>;
  baseline_rejection_rate: number | null; stated_without_value: number;
}

/** Approved learned rankings with the date they were approved (the memory row's last update). */
export function learnedItemsOf(ctx: SharedBrainContext): LearnedItemRef[] {
  return (ctx.preferences ?? []).filter((p) => p.category === "learned_ranking" && p.kind === "preference").flatMap((p) => {
    const v = (p.value ?? {}) as Record<string, unknown>;
    if (typeof v.feature !== "string" || typeof v.key !== "string" || (v.direction !== "prefer" && v.direction !== "deprioritize")) return [];
    return [{ memory_id: p.id, feature: v.feature, key: v.key, direction: v.direction, label: typeof v.label === "string" ? v.label : v.key,
      approved_at: p.updated_at, ...(typeof v.basis === "string" ? { basis: v.basis } : {}) }];
  });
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
  return {
    ready, refused, scope_questions: res.scope_questions, held: res.held, ignored_record_reasons: res.ignored_record_reasons, events_considered: events.length, already_waiting,
    questions: res.questions, reviews: reviewLearned(learnedItemsOf(ctx), events, opts.now ?? new Date()),
    explained: res.explained, unexplained: res.unexplained, explanations: res.explanations,
    baseline_rejection_rate: res.baseline_rejection_rate, stated_without_value: res.stated_without_value,
  };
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
export function learnedSummary(p: LearnedProposal): { dedupe_key: string; feature: string; key: string; direction: string; label: string; basis: "stated" | "inferred"; confidence: string; evidence_shown: number; rationale: string } {
  return { dedupe_key: p.dedupe_key, feature: p.value.feature, key: p.value.key, direction: p.value.direction, label: p.value.label,
    basis: p.value.basis, confidence: p.confidence, evidence_shown: p.evidence.length, rationale: p.rationale };
}
