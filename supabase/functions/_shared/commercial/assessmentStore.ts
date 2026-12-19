// COMMERCIAL ASSESSMENT STORAGE AND SINGLE FLIGHT (architecture rev 3 §7.3, §8.3–§8.5; M-1).
//
// Prompt-independent on purpose: the prompt and output contract are ORION's open decision, so the
// model call and the validator are INJECTED. What is fixed here is everything that must hold
// whatever the prompt is:
//
//   * an assessment is derived intelligence keyed by (workspace, account, context hash). Workspace
//     and account are part of the database key, not the hash. The hash covers everything else the
//     answer depends on (ContextInputs below); the task kind is excluded on purpose, so ATLAS and
//     ORION reuse the same assessment. The Brain and the evidence are referenced by hash, never copied;
//   * at most one model call per context at a time (claim + lease), at most `max_attempts` per
//     context ever, and none without an approved budget line with room in it;
//   * reuse makes no model call; a duplicate request for a stored context makes no second call;
//   * CRASH RECOVERY. The provider's answer is stored together with its metered cost in ONE
//     transaction before it is validated or used. If the worker dies after that, the next claimant
//     ADOPTS the stored answer: no second model call by Agentory. If it dies between sending the call
//     and storing the answer, the attempt is UNCERTAIN: recorded at its reserved upper bound (never
//     $0), counted against the attempt limit, and corrected to the metered cost if that worker later
//     reports the answer.
//
// WHAT THIS DOES NOT PROMISE: exactly-once billing by the model provider. Model APIs offer no
// idempotency for completions; a request that timed out may still have been processed and billed,
// and the retry after it may be billed again. Agentory records each attempt once, the uncertain one
// at its upper bound, so recorded spend is never below what the provider can have billed. The
// `attempt_key` handed to callModel identifies the attempt in our logs and traces only; it is not
// a provider idempotency key and must not be described as one.
//
// DUPLICATE ACCOUNTS. Assessments are keyed by account_id. Two accounts of one workspace with the
// same domain (pre-existing duplicates; there is no domain uniqueness yet) are assessed, recorded
// and decided separately: separate model calls, separate spend, possibly different results, and a
// user decision on one does not apply to the other. Nothing here merges or deletes accounts; the
// claim returns `duplicate_account_ids` so a person can see the duplicates and merge them.

export const ASSESSMENT_STAGE = "commercial_assessment" as const;

/**
 * Everything an assessment's answer depends on, besides the workspace and account (which are the
 * database key). A change to any of these makes a new context, and so a new assessment:
 *
 *   brain_slice_hash      hash of the Company Brain slice the prompt uses: goals, positioning,
 *                         offer and strengths, preferences, mandatory rules and exclusions. The
 *                         caller hashes the compiled slice (never the whole profile, so unrelated
 *                         Brain edits do not invalidate every assessment);
 *   evidence_fingerprint  the account's verified facts and evidence references (ids + versions);
 *   signal_fingerprint    the signals considered (ids + versions);
 *   eligibility           the deterministic verdict, its pending checks and basis — an assessment
 *                         never decides eligibility, but its wording depends on it;
 *   user_decision         the user's recorded decision on the account ("" when none);
 *   evaluator_version     the criteria / scoring rubric version the validator applies;
 *   prompt_version, schema_version, model, model_params (reasoning effort, max output tokens and
 *                         any other parameter that changes the answer).
 */
export interface ContextInputs {
  brain_slice_hash: string;
  evidence_fingerprint: string;
  signal_fingerprint: string;
  eligibility: { status: string; pending_on: readonly string[]; basis: string };
  user_decision: string;
  evaluator_version: string;
  prompt_version: string;
  schema_version: string;
  model: string;
  model_params: Readonly<Record<string, string | number | boolean | null>>;
}

export class ContextInputError extends Error {}

const REQUIRED_NON_EMPTY = ["brain_slice_hash", "evidence_fingerprint", "signal_fingerprint", "evaluator_version",
  "prompt_version", "schema_version", "model"] as const;

/** Refuses an incomplete context: a missing component would silently match a different context. */
export function validateContextInputs(i: ContextInputs): void {
  for (const k of REQUIRED_NON_EMPTY) {
    if (typeof i[k] !== "string" || !i[k].trim()) throw new ContextInputError(`context input ${k} is required`);
  }
  if (typeof i.user_decision !== "string") throw new ContextInputError("context input user_decision must be a string (\"\" when none)");
  if (!i.eligibility || typeof i.eligibility.status !== "string" || !i.eligibility.status.trim() || typeof i.eligibility.basis !== "string" || !Array.isArray(i.eligibility.pending_on)) {
    throw new ContextInputError("context input eligibility is incomplete");
  }
  if (!i.model_params || typeof i.model_params !== "object" || Array.isArray(i.model_params)) throw new ContextInputError("context input model_params is required");
}

/** Canonical JSON: object keys sorted at every level, arrays kept in order. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v ?? null);
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(",")}}`;
}

export async function contextHash(i: ContextInputs): Promise<string> {
  validateContextInputs(i);
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonicalJson({
    ...i, eligibility: { ...i.eligibility, pending_on: [...i.eligibility.pending_on].sort() },
  }))));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** What to store as input_summary: the components themselves (hashes and versions, no content). */
export function contextSummary(i: ContextInputs): Record<string, unknown> {
  validateContextInputs(i);
  return { ...i, eligibility: { ...i.eligibility, pending_on: [...i.eligibility.pending_on].sort() } };
}

export type AssessmentRef = { id: string; context_hash: string; completed_at?: string; expires_at?: string | null } | null;

/** What a consumer shows, from the account's reference and the context it would compute now. */
export function assessmentState(ref: AssessmentRef, currentHash: string, now: Date = new Date()): "none" | "current" | "stale" {
  if (!ref) return "none";
  if (ref.context_hash !== currentHash) return "stale";
  if (ref.expires_at && Date.parse(ref.expires_at) <= now.getTime()) return "stale";
  return "current";
}

export interface BudgetLine {
  line_id: string;              // e.g. the verify plan hash + ":assessmentModelUsd"
  line_cap_usd: number;         // the approved cap of that line
  workspace_ceiling_usd?: number | null;  // the owner-set monthly assessment ceiling (null = none set)
  period_days?: number;
}

export interface CallSpec {
  model: string; role?: string; provider_id?: string;
  prompt_version: string; schema_version: string;
  input_summary: Record<string, unknown>;
  max_attempts?: number;
}

/** Other accounts of the workspace with the same domain: for display and a human merge only. */
type Dups = { duplicate_account_ids?: string[] };
export type ClaimOutcome = Dups & (
  | { outcome: "reuse"; assessment_id: string; status: "current" | "superseded"; result: unknown }
  | { outcome: "in_progress"; assessment_id: string; lease_until: string }
  | { outcome: "adopt"; assessment_id: string; call_id: string | null; response: unknown }
  | { outcome: "call"; assessment_id: string; call_id: string; attempt: number; attempt_key: string }
  | { outcome: "refused"; reason: "attempts_exhausted" | "budget_line_exhausted" | "workspace_ceiling_exhausted" | "account_not_in_workspace" | "failed"; assessment_id?: string });

export interface AssessmentStore {
  claim(i: { workspaceId: string; accountId: string; contextHash: string; worker: string; leaseSeconds: number; reserveUsd: number; budget: BudgetLine; call: CallSpec }): Promise<ClaimOutcome>;
  recordResponse(i: { workspaceId: string; callId: string; worker: string; response: unknown; costUsd: number; usage: Record<string, unknown> }): Promise<{ ok: boolean; accepted?: boolean; reason?: string }>;
  failCall(i: { workspaceId: string; callId: string; worker: string; failureCode: string; charged: boolean }): Promise<{ ok: boolean; reason?: string }>;
  complete(i: { workspaceId: string; assessmentId: string; worker: string; outcome: "current" | "failed"; result?: unknown; failureReason?: string; expiresAt?: string | null }): Promise<{ ok: boolean; status?: string; reason?: string; ref_written?: boolean; ref_skipped?: string }>;
}

interface Rpc { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }> }

export function supabaseAssessmentStore(admin: Rpc): AssessmentStore {
  const call = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  return {
    claim: (i) => call("commercial_assessment_claim", {
      p_workspace_id: i.workspaceId, p_account_id: i.accountId, p_context_hash: i.contextHash, p_worker: i.worker,
      p_lease_seconds: i.leaseSeconds, p_reserve_usd: i.reserveUsd, p_budget: i.budget, p_call: i.call,
    }),
    recordResponse: (i) => call("commercial_assessment_record_response", {
      p_workspace_id: i.workspaceId, p_call_id: i.callId, p_worker: i.worker, p_response: i.response, p_cost_usd: i.costUsd, p_usage: i.usage,
    }),
    failCall: (i) => call("commercial_assessment_fail_call", { p_workspace_id: i.workspaceId, p_call_id: i.callId, p_worker: i.worker, p_failure_code: i.failureCode, p_charged: i.charged }),
    complete: (i) => call("commercial_assessment_complete", {
      p_workspace_id: i.workspaceId, p_assessment_id: i.assessmentId, p_worker: i.worker, p_outcome: i.outcome, p_result: i.result ?? null,
      p_failure_reason: i.failureReason ?? null, p_expires_at: i.expiresAt ?? null,
    }),
  };
}

/** A transport failure. `charged: false` only when the provider certainly did not process it. */
export class ModelCallError extends Error {
  constructor(message: string, readonly code: string, readonly charged: boolean) { super(message); }
}

export interface RunDeps {
  store: AssessmentStore;
  worker: string;
  leaseSeconds?: number;
  /** Upper bound of one call (input + max output tokens at list price). */
  reserveUsd: number;
  budget: BudgetLine;
  call: CallSpec;
  /**
   * Makes exactly one model call. Throws ModelCallError on transport failure. `attemptKey` names the
   * attempt for logs and traces; it is NOT a provider idempotency key (there is none for completions).
   */
  callModel(i: { attemptKey: string }): Promise<{ response: unknown; usage: Record<string, unknown> }>;
  /** Metered cost from the usage the provider reported (modelCostModel prices). */
  price(usage: Record<string, unknown>): number;
  /** The output contract (ORION, pending): a validated result or a reason it failed. */
  validate(response: unknown): { ok: true; result: unknown; expiresAt?: string | null } | { ok: false; reason: string };
  /**
   * Claims per call of runAssessment (default 2: one retry after a transport failure, rev 3 §8.5).
   * 1 = no automatic retry: a transport failure ends the run as `failed` (D2 / pilot policy).
   */
  maxRounds?: number;
}

export type RunOutcome =
  | { state: "current"; assessment_id: string; result: unknown; reused: boolean; model_calls: number }
  | { state: "in_progress"; assessment_id: string }
  | { state: "not_assessed_budget"; reason: string }
  | { state: "failed"; reason: string; assessment_id?: string; model_calls: number };

/**
 * One assessment for one account and context. At most one model call per claim, and at most one
 * retry after a transport failure (each retry is a new claim: lease, attempt limit and budget again).
 */
export async function runAssessment(d: RunDeps, i: { workspaceId: string; accountId: string; contextHash: string }): Promise<RunOutcome> {
  let calls = 0;
  const rounds = Math.max(1, Math.min(2, Math.floor(d.maxRounds ?? 2)));
  for (let round = 0; round < rounds; round++) {
    const c = await d.store.claim({ ...i, worker: d.worker, leaseSeconds: d.leaseSeconds ?? 120, reserveUsd: d.reserveUsd, budget: d.budget, call: d.call });
    if (c.outcome === "reuse") return { state: "current", assessment_id: c.assessment_id, result: c.result, reused: true, model_calls: calls };
    if (c.outcome === "in_progress") return { state: "in_progress", assessment_id: c.assessment_id };
    if (c.outcome === "refused") {
      if (c.reason === "budget_line_exhausted" || c.reason === "workspace_ceiling_exhausted") return { state: "not_assessed_budget", reason: c.reason };
      return { state: "failed", reason: c.reason, assessment_id: c.assessment_id, model_calls: calls };
    }
    let response: unknown;
    if (c.outcome === "adopt") {
      response = c.response;                       // recorded with the worker that died: no new call
    } else {
      let got: { response: unknown; usage: Record<string, unknown> };
      try {
        calls++;
        got = await d.callModel({ attemptKey: c.attempt_key });
      } catch (e) {
        const err = e instanceof ModelCallError ? e : new ModelCallError(String((e as Error)?.message ?? e), "transport_error", true);
        await d.store.failCall({ workspaceId: i.workspaceId, callId: c.call_id, worker: d.worker, failureCode: err.code, charged: err.charged });
        continue;                                  // one more claim at most
      }
      const rec = await d.store.recordResponse({ workspaceId: i.workspaceId, callId: c.call_id, worker: d.worker, response: got.response, costUsd: d.price(got.usage), usage: got.usage });
      if (!rec.ok || rec.accepted === false) return { state: "failed", reason: rec.reason ?? "lease_lost", assessment_id: c.assessment_id, model_calls: calls };
      response = got.response;
    }
    const v = d.validate(response);
    const done = await d.store.complete(v.ok
      ? { workspaceId: i.workspaceId, assessmentId: c.assessment_id, worker: d.worker, outcome: "current", result: v.result, expiresAt: v.expiresAt ?? null }
      : { workspaceId: i.workspaceId, assessmentId: c.assessment_id, worker: d.worker, outcome: "failed", failureReason: `validation: ${v.reason}` });
    if (!done.ok) return { state: "failed", reason: done.reason ?? "complete_refused", assessment_id: c.assessment_id, model_calls: calls };
    if (!v.ok) return { state: "failed", reason: `validation: ${v.reason}`, assessment_id: c.assessment_id, model_calls: calls };
    return { state: "current", assessment_id: c.assessment_id, result: v.result, reused: false, model_calls: calls };
  }
  return { state: "failed", reason: rounds === 1 ? "transport_failed" : "transport_failed_twice", model_calls: calls };
}
