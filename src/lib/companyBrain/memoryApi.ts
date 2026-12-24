// Company Brain memory — browser data access.
//
// READS go straight to the tables over RLS (members read their own workspace;
// nobody reads another). WRITES go through the `company-brain-memory` edge
// function, which checks the role and then calls SECURITY DEFINER functions
// that re-check it inside the write's own transaction. The browser cannot write
// these tables at all (no grant), so there is no client-side bypass to guard.
//
// Every write carries a fresh idempotency key, created once per user action and
// reused on retry, so a double-click or a network retry records one change.
import { supabase } from '@/integrations/supabase/client';
import {
  MEMORY_COLUMNS, type MemoryItem,
} from '../../../supabase/functions/_shared/brainMemoryModel.ts';
import type { MemoryProposal, MemoryHistoryRow, MemorySnapshot, RevisionRow } from './memoryTypes';

export type { MemoryProposal, MemoryHistoryRow, RevisionRow, MemorySnapshot } from './memoryTypes';

/** Thrown when this environment has no memory tables (the migration is not applied there). */
export class MemoryUnavailableError extends Error {
  constructor() { super('Company Brain memory is not enabled on this environment yet.'); }
}

const missing = (e: { message?: string; code?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|schema cache/i.test(e.message ?? ''));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const from = (t: string) => (supabase as any).from(t);

export async function fetchMemorySnapshot(workspaceId: string): Promise<MemorySnapshot> {
  const [items, proposals, history, revisions] = await Promise.all([
    from('company_brain_memory').select(MEMORY_COLUMNS).eq('workspace_id', workspaceId)
      .order('updated_at', { ascending: false }).limit(500),
    from('company_brain_memory_proposals')
      .select('id, proposed_by_agent, kind, category, fact_key, value_type, value, rationale, evidence, source_type, confidence, status, contradicts_memory_id, created_at, updated_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(200),
    from('company_brain_memory_history')
      .select('id, memory_id, proposal_id, change_kind, from_version, to_version, previous, current, actor_kind, actor_id, actor_agent, reason, created_at')
      .eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(200),
    fetchRevisions(workspaceId),
  ]);
  for (const r of [items, proposals, history, revisions]) {
    if (missing(r.error)) throw new MemoryUnavailableError();
    if (r.error) throw r.error;
  }
  return {
    items: (items.data ?? []) as MemoryItem[],
    proposals: (proposals.data ?? []) as MemoryProposal[],
    history: (history.data ?? []) as MemoryHistoryRow[],
    revisions: (revisions.data ?? []) as RevisionRow[],
  };
}

const REVISION_COLUMNS = 'id, revision, changed_sections, actor_kind, actor_id, written_at, redacted_at';

/**
 * Profile revisions with their B2.2 provenance (source, reference, reason). Where
 * the held B2.2 migration is not applied the columns do not exist: the same rows
 * are read without them and show as "no source recorded" — never a guessed one.
 */
async function fetchRevisions(workspaceId: string) {
  const q = (cols: string) => from('company_brain_revisions').select(cols)
    .eq('workspace_id', workspaceId).order('revision', { ascending: false }).limit(50);
  const withSource = await q(`${REVISION_COLUMNS}, source_kind, source_ref, reason`);
  const noColumn = withSource.error && (withSource.error.code === '42703' || /column .* does not exist/i.test(withSource.error.message ?? ''));
  return noColumn ? q(REVISION_COLUMNS) : withSource;
}

export interface MemoryWriteResult {
  outcome: string;
  memory_id?: string;
  version?: number;
  reason?: string;
  replayed?: boolean;
  status?: string;
}

/** A user-facing error that carries the server's outcome (stale, forbidden_role, …). */
export class MemoryWriteError extends Error {
  /** B2.3: for `needs_resolution`, how the item disagrees with the business profile. */
  constructor(public outcome: string, message: string, public conflict: string | null = null) { super(message); }
}

const OUTCOME_TEXT: Record<string, string> = {
  stale: 'Someone changed this a moment ago. The page now shows the latest version — please review and try again.',
  forbidden_role: 'Your role can view the Company Brain but not change it.',
  brain_role_forbidden: 'Your role can view the Company Brain but not change it.',
  not_member: 'You are no longer a member of this workspace.',
  session_invalid: 'Your session expired. Sign in again to continue.',
  not_pending: 'This proposal was already reviewed.',
  not_found: 'That item no longer exists.',
  idempotency_conflict: 'This request was already used for a different change. Please try again.',
  memory_unavailable: 'Company Brain memory is not enabled on this environment yet.',
  needs_resolution: 'This disagrees with your Company Brain. Review the difference and confirm to remember it anyway.',
};

export function memoryErrorText(outcome: string, reason?: string): string {
  return OUTCOME_TEXT[outcome] ?? (outcome === 'invalid' && reason ? `Not saved: ${reason}.` : 'Something went wrong. Nothing was changed.');
}

async function invokeMemory(body: Record<string, unknown>): Promise<MemoryWriteResult> {
  const { data, error } = await supabase.functions.invoke('company-brain-memory', { body });
  // A non-2xx response arrives as `error` with the JSON body on `context`.
  let payload = data as Record<string, unknown> | null;
  if (error) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const ctx = (error as any).context;
      payload = ctx && typeof ctx.json === 'function' ? await ctx.json() : null;
    } catch { payload = null; }
    const outcome = String(payload?.outcome ?? payload?.reason ?? payload?.error ?? 'error');
    throw new MemoryWriteError(outcome, memoryErrorText(outcome, String(payload?.reason ?? '')),
      typeof payload?.conflict === 'string' ? payload.conflict : null);
  }
  const out = (payload ?? {}) as unknown as MemoryWriteResult;
  if (!['ok', 'unchanged', 'already_recorded', 'created', 'duplicate_pending', 'already_known', 'contradiction', 'nothing_to_propose'].includes(out.outcome)) {
    throw new MemoryWriteError(out.outcome, memoryErrorText(out.outcome, out.reason));
  }
  return out;
}

export const newIdempotencyKey = (): string => `ui-${crypto.randomUUID()}`;

export function writeMemory(workspaceId: string, op: string, payload: Record<string, unknown>, idempotencyKey = newIdempotencyKey(), confirmConflict = false) {
  return invokeMemory({ action: 'write', workspace_id: workspaceId, op, payload, idempotency_key: idempotencyKey, ...(confirmConflict ? { confirm_conflict: true } : {}) });
}

export function reviewProposal(workspaceId: string, proposalId: string, decision: 'approve' | 'correct' | 'reject', extra: {
  correctedValue?: unknown; note?: string; expectedMemoryVersion?: number | null; idempotencyKey?: string; confirmConflict?: boolean;
} = {}) {
  return invokeMemory({
    action: 'review_proposal', workspace_id: workspaceId, proposal_id: proposalId, decision,
    corrected_value: extra.correctedValue, note: extra.note ?? null,
    expected_memory_version: extra.expectedMemoryVersion ?? null, idempotency_key: extra.idempotencyKey ?? newIdempotencyKey(),
    ...(extra.confirmConflict ? { confirm_conflict: true } : {}),
  });
}

export function redactMemory(workspaceId: string, target: 'memory' | 'revision', id: string, reason: string) {
  return invokeMemory({ action: 'redact', workspace_id: workspaceId, target, id, reason });
}

export interface AgentUsage {
  status: string;
  warnings: string[];
  applied: Array<{ memory_id: string; fact_key: string; effect: string }>;
  agents: Record<'orion' | 'atlas' | 'lyra' | 'lisa', string>;
}

export async function fetchAgentUsage(workspaceId: string): Promise<AgentUsage> {
  const { data, error } = await supabase.functions.invoke('company-brain-memory', { body: { action: 'context', workspace_id: workspaceId } });
  if (error) throw error;
  return data as AgentUsage;
}

/**
 * Remember that this signal was dismissed (or restored) — as a decision scoped
 * to THAT signal, so ORION stops briefing it. Best-effort: a viewer's dismissal
 * stays personal (the server refuses their Brain write), and an environment
 * without memory simply keeps the per-user review.
 */
export async function recordSignalDecision(workspaceId: string, signalId: string, dismissed: boolean): Promise<void> {
  try {
    await writeMemory(workspaceId, 'decide', {
      category: 'signal_dismissed', scope: 'signal', scope_ref: signalId,
      value: { outcome: dismissed ? 'dismissed' : 'restored', subject: { type: 'signal', ref: signalId } },
    });
  } catch { /* advisory: the review itself already saved */ }
}

// ───────────────────────────────────────── W7/W8: learning from decisions ────

export type DecisionSubjectKind = 'lead' | 'account' | 'signal' | 'recommendation';
export type DecisionSurface = 'orion_card' | 'orion_chat' | 'atlas_review' | 'lisa_signal' | 'company_brain_page';
export interface DecisionEventInput {
  subjectKind: DecisionSubjectKind;
  /** The record's id; for an ORION recommendation, the company's domain. */
  subjectRef: string;
  outcome: 'accepted' | 'rejected';
  surface: DecisionSurface;
  reasonCode?: string | null;
  idempotencyKey?: string;
}
export type DecisionEventResult =
  | { recorded: true; features: Record<string, unknown> }
  | { recorded: false; reason: 'unavailable' | 'not_found' | 'forbidden' | 'error' };

/**
 * Tell the Company Brain what a person decided about ONE record, so consistent patterns can later be
 * PROPOSED as ranking preferences (never applied without approval). The server reads the record's
 * features itself. Best-effort: a viewer, a record the server cannot find, or an environment without
 * the decision store simply records nothing, and the person's own action is unaffected.
 */
export async function recordDecisionEvent(workspaceId: string, d: DecisionEventInput): Promise<DecisionEventResult> {
  try {
    const { data, error } = await supabase.functions.invoke('company-brain-memory', { body: {
      action: 'record_decision', workspace_id: workspaceId, subject_kind: d.subjectKind, subject_ref: d.subjectRef,
      outcome: d.outcome, source_surface: d.surface, reason_code: d.reasonCode ?? null, idempotency_key: d.idempotencyKey ?? newIdempotencyKey(),
    } });
    if (error) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const status = (error as any).context?.status as number | undefined;
      return { recorded: false, reason: status === 503 ? 'unavailable' : status === 404 ? 'not_found' : status === 403 || status === 401 ? 'forbidden' : 'error' };
    }
    const out = (data ?? {}) as { outcome?: string; features?: Record<string, unknown> };
    return out.outcome === 'ok' ? { recorded: true, features: out.features ?? {} } : { recorded: false, reason: 'error' };
  } catch {
    return { recorded: false, reason: 'error' };
  }
}

export interface LearnedSummary { dedupe_key: string; feature: string; key: string; direction: 'prefer' | 'deprioritize'; label: string; confidence: string; evidence_shown: number; rationale: string }
export interface ScopeQuestionView { feature: string; key: string; label: string; accepted: number; subjects: number; question: string }
export interface LearningRun {
  mode: 'preview' | 'submit';
  decisions_considered: number;
  ignored_record_reasons: number;
  /** Suggestions already waiting in “Needs review” (not offered again until reviewed). */
  already_waiting: number;
  scope_questions: ScopeQuestionView[];
  caps: { per_run: number; used_last_day: number };
  ready?: LearnedSummary[];
  would_submit?: string[];
  submitted?: Array<LearnedSummary & { outcome: string; proposal_id?: string }>;
  deferred?: LearnedSummary[];
}
export class LearningUnavailableError extends Error {
  constructor() { super('Learning from decisions is not enabled on this environment yet.'); }
}

/** W8: preview what the team's decisions suggest, or queue the suggestions for review (editors). */
export async function runLearning(workspaceId: string, mode: 'preview' | 'submit'): Promise<LearningRun> {
  const { data, error } = await supabase.functions.invoke('company-brain-memory', { body: { action: 'learning_run', workspace_id: workspaceId, mode } });
  if (error) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ctx = (error as any).context;
    if (ctx?.status === 503) throw new LearningUnavailableError();
    let reason = 'error';
    try { const b = ctx && typeof ctx.json === 'function' ? await ctx.json() : null; reason = String(b?.error ?? b?.reason ?? 'error'); } catch { /* keep generic */ }
    throw new MemoryWriteError(reason, reason === 'brain_role_forbidden' ? 'Your role can see suggestions but not send them for review.' : 'Learning could not run. Nothing was changed.');
  }
  return data as LearningRun;
}

/**
 * After content is approved: ask the server to turn its angle into a LYRA
 * proposal (pending review). Best-effort; a viewer or an environment without
 * memory simply gets nothing.
 */
export async function proposeFromApprovedContent(workspaceId: string, contentItemId: string): Promise<void> {
  try {
    await invokeMemory({ action: 'content_approved', workspace_id: workspaceId, content_item_id: contentItemId });
  } catch { /* advisory */ }
}

/** B2.3: one proposal's live state (the chat's offer card reads it, so a reload shows what happened). */
export async function fetchProposal(workspaceId: string, proposalId: string):
  Promise<(MemoryProposal & { remembered?: { value_type: string; value: unknown } | null; contradicts_version?: number | null }) | null> {
  const { data, error } = await from('company_brain_memory_proposals')
    .select('id, proposed_by_agent, kind, category, fact_key, value_type, value, rationale, evidence, source_type, confidence, status, contradicts_memory_id, resulting_memory_id, created_at, updated_at')
    .eq('workspace_id', workspaceId).eq('id', proposalId).maybeSingle();
  if (missing(error)) throw new MemoryUnavailableError();
  if (error) throw error;
  if (!data) return null;
  // What was actually remembered (a person may have edited it before approving).
  let remembered: { value_type: string; value: unknown } | null = null;
  const rid = (data as { resulting_memory_id?: string | null }).resulting_memory_id;
  if (rid) {
    const m = await from('company_brain_memory').select('value_type, value').eq('workspace_id', workspaceId).eq('id', rid).maybeSingle();
    remembered = (m.data ?? null) as { value_type: string; value: unknown } | null;
  }
  // ORION-003: approving a CORRECTION replaces the active memory it contradicts, and the review
  // must name that memory's current version (the database refuses a blind replace).
  let contradicts_version: number | null = null;
  const cid = (data as { contradicts_memory_id?: string | null }).contradicts_memory_id;
  if (cid) {
    const c = await from('company_brain_memory').select('version').eq('workspace_id', workspaceId).eq('id', cid).maybeSingle();
    contradicts_version = typeof (c.data as { version?: unknown } | null)?.version === 'number' ? (c.data as { version: number }).version : null;
  }
  return { ...(data as MemoryProposal), remembered, contradicts_version };
}

/** B2.3: how many agent suggestions wait for review (the dashboard). Null where memory is not enabled. */
export async function countPendingProposals(workspaceId: string): Promise<number | null> {
  const { count, error } = await from('company_brain_memory_proposals')
    .select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).eq('status', 'pending');
  if (error) return null;
  return count ?? 0;
}

/** B2.3: the oldest pending agent suggestions, for the dashboard. Null where memory is not enabled. */
export async function fetchPendingProposals(workspaceId: string, limit = 3): Promise<{ total: number; items: MemoryProposal[] } | null> {
  const { data, count, error } = await from('company_brain_memory_proposals')
    .select('id, proposed_by_agent, kind, category, fact_key, value_type, value, rationale, evidence, source_type, confidence, status, contradicts_memory_id, created_at, updated_at', { count: 'exact' })
    .eq('workspace_id', workspaceId).eq('status', 'pending').order('created_at', { ascending: true }).limit(limit);
  if (error) return null;
  return { total: count ?? 0, items: (data ?? []) as MemoryProposal[] };
}
