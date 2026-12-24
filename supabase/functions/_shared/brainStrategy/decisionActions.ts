// COMPANY BRAIN · STRATEGIC INTELLIGENCE W7 + W8 — the two server flows behind company-brain-memory's
// `record_decision` and `learning_run` actions. The edge handler authenticates and pre-checks the
// role; these functions do the rest with the service-role client, so the DB-contract lane can run
// exactly what production runs.
//
//   recordDecisionAction  resolve the record in THIS workspace (features from storage) → the
//                         SECURITY DEFINER writer, which re-checks session + membership + role.
//   learningRunAction     read 120 days of decisions → learningPass → preview, or submit within the
//                         caps (PER_RUN / PER_DAY). Submitted proposals wait for a person.
// No model, no provider, no spend. Nothing here filters, excludes or changes policy.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import {
  capProposals, learnedProposalsLastDay, learnedSummary, learningPass, pendingLearnedKeys, readDecisionEvents, recordDecision, rejectedLearnedKeys,
  submitLearned, type DecisionSurface, type LearningPassResult, type QueryDb, type RpcDb,
} from "./decisionEvents.ts";
import { resolveDecisionSubject } from "./decisionSubject.ts";
import type { DecisionEvent } from "./decisionLearning.ts";

export type ServiceDb = RpcDb & QueryDb;

export interface RecordDecisionArgs {
  workspace_id: string; actor_id: string; session_id: string;
  subject_kind: DecisionEvent["subject_kind"]; subject_ref: string; outcome: DecisionEvent["outcome"];
  reason_code: string | null; source_surface: DecisionSurface; idempotency_key: string;
}

/** {status, body}: the HTTP answer. 404 when the record is not in this workspace (nothing written). */
export async function recordDecisionAction(db: ServiceDb, a: RecordDecisionArgs): Promise<{ status: number; body: Record<string, unknown> }> {
  const subject = await resolveDecisionSubject(db, a.workspace_id, a.subject_kind, a.subject_ref);
  if (!subject.ok) return { status: 404, body: { outcome: "not_found", reason: "no such record in this workspace" } };
  const out = await recordDecision(db, {
    workspace_id: a.workspace_id, actor_id: a.actor_id, session_id: a.session_id, subject_kind: a.subject_kind,
    subject_ref: subject.subject_ref, outcome: a.outcome, reason_code: a.reason_code, source_surface: a.source_surface,
    features: subject.features, idempotency_key: a.idempotency_key,
  });
  if (out.outcome === "error") return { status: 500, body: { outcome: "error", reason: out.reason ?? "" } };
  const status = out.outcome === "ok" ? 200 : out.outcome === "invalid" ? 400 : out.outcome === "session_invalid" ? 401 : 403;
  // The features recorded are returned so the UI can say what was learned from ("Logistics · Ohio").
  return { status, body: out.outcome === "ok" ? { ...out, features: subject.features } : { ...out } };
}

type Summary = ReturnType<typeof learnedSummary>;
export interface LearningRunResult {
  ok: true; mode: "preview" | "submit"; decisions_considered: number; ignored_record_reasons: number; already_waiting: number;
  scope_questions: Array<Omit<LearningPassResult["scope_questions"][number], "evidence_refs">>;
  held: LearningPassResult["held"]; refused: LearningPassResult["refused"];
  caps: { per_run: number; used_last_day: number };
  /** preview only */
  ready?: Summary[]; would_submit?: string[];
  /** submit only */
  submitted?: Array<Summary & { outcome: string; proposal_id?: string }>; deferred?: Summary[];
}

export async function learningRunAction(db: ServiceDb, ctx: SharedBrainContext, mode: "preview" | "submit", now: Date = new Date()): Promise<LearningRunResult> {
  const ws = ctx.workspace_id;
  const [events, rejected, pending] = await Promise.all([readDecisionEvents(db, ws, now), rejectedLearnedKeys(db, ws), pendingLearnedKeys(db, ws)]);
  const pass = learningPass(ctx, events, { now, rejected_dedupe_keys: rejected, pending_dedupe_keys: pending });
  const used = await learnedProposalsLastDay(db, ws, now);
  const capped = capProposals(pass.ready, used);
  const base: LearningRunResult = {
    ok: true, mode, decisions_considered: pass.events_considered, ignored_record_reasons: pass.ignored_record_reasons, already_waiting: pass.already_waiting,
    scope_questions: pass.scope_questions.map(({ evidence_refs: _e, ...q }) => q),
    held: pass.held, refused: pass.refused,
    caps: { per_run: capped.budget, used_last_day: used },
  };
  if (mode === "preview") {
    return { ...base, ready: pass.ready.map(learnedSummary), would_submit: capped.submit.map((p) => p.dedupe_key) };
  }
  const submitted = await submitLearned(db, ws, capped.submit);
  return {
    ...base,
    submitted: submitted.map((s) => ({ ...s, ...learnedSummary(capped.submit.find((p) => p.dedupe_key === s.dedupe_key)!) })),
    deferred: capped.deferred.map(learnedSummary),
  };
}
