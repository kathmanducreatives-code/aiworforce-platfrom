// COMPANY BRAIN · STRATEGIC INTELLIGENCE W7 + W8 — the two server flows behind company-brain-memory's
// `record_decision` and `learning_run` actions. The edge handler authenticates and pre-checks the
// role; these functions do the rest with the service-role client, so the DB-contract lane can run
// exactly what production runs.
//
//   recordDecisionAction  resolve the record in THIS workspace (features from storage) → the
//                         SECURITY DEFINER writer, which re-checks session + membership + role.
//   learningRunAction     read 120 days of decisions → learningPass → preview, or submit within the
//                         caps (PER_RUN / PER_DAY). Submitted proposals wait for a person.
//   decisionFeedbackAction F1: reasons / a note added to one decision later, or the team's answer to
//                         a learning question ("which mattered?"), recorded on exactly the decisions the
//                         question was about (found again here, never taken from the request).
// No model, no provider, no spend. Nothing here filters, excludes or changes policy.

import type { SharedBrainContext } from "../companyBrainContextLoader.ts";
import {
  capProposals, learnedProposalsLastDay, learnedSummary, learningPass, pendingLearnedKeys, readLearningInputs, recordDecision, recordFeedback,
  rejectedLearnedKeys, submitLearned, type DecisionSurface, type FeedbackRecordResult, type LearningPassResult, type QueryDb, type RpcDb,
} from "./decisionEvents.ts";
import { resolveDecisionSubject } from "./decisionSubject.ts";
import { reasonForAnswer, type DecisionEvent, type Feature } from "./decisionLearning.ts";
import { brainCorrectionsIn, suggestReasons } from "./feedbackLexicon.ts";

export type ServiceDb = RpcDb & QueryDb;

export interface RecordDecisionArgs {
  workspace_id: string; actor_id: string; session_id: string;
  subject_kind: DecisionEvent["subject_kind"]; subject_ref: string; outcome: DecisionEvent["outcome"];
  reason_code: string | null; source_surface: DecisionSurface; idempotency_key: string;
  /** F1, optional: reasons from the closed list (already checked against the outcome) and a note. */
  reasons?: string[]; note?: string | null;
}

const fbStatus = (o: FeedbackRecordResult["outcome"]) =>
  o === "ok" ? 200 : o === "invalid" ? 400 : o === "not_found" ? 404 : o === "session_invalid" ? 401 : o === "error" ? 500 : 403;
/** What the person's own words suggest. Offered to them, never applied. */
const suggestionsFor = (note: string | null | undefined, outcome: DecisionEvent["outcome"], given: string[]) => note
  ? { reasons: suggestReasons(note, outcome).filter((r) => !given.includes(r)), brain_corrections: brainCorrectionsIn(note) }
  : undefined;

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
  if (out.outcome !== "ok") return { status, body: { ...out } };
  // F1: the reasons and note, if any, go to the feedback store. The decision stands even if that fails.
  const reasons = a.reasons ?? [], note = a.note ?? null;
  let feedback: Record<string, unknown> | undefined;
  if (reasons.length || note) {
    const fb = await recordFeedback(db, {
      workspace_id: a.workspace_id, actor_id: a.actor_id, session_id: a.session_id, decision_event_ids: [out.id],
      reasons, note, via: "at_decision", idempotency_key: `${a.idempotency_key.slice(0, 190)}:fb`,
    });
    feedback = fb.outcome === "ok" ? { outcome: "ok", replayed: fb.replayed } : { outcome: fb.outcome === "error" ? "unavailable" : fb.outcome, reason: fb.reason ?? "" };
  }
  // The features recorded are returned so the UI can say what was learned from ("Logistics · Ohio").
  return { status, body: { ...out, features: subject.features, ...(subject.identity ? { identity: subject.identity } : {}), ...(feedback ? { feedback } : {}), ...(note ? { suggestions: suggestionsFor(note, a.outcome, reasons) } : {}) } };
}

export interface DecisionFeedbackArgs {
  workspace_id: string; actor_id: string; session_id: string; idempotency_key: string;
  target: { kind: "decision"; decision_event_id: string; reasons: string[]; note: string | null }
    | { kind: "question"; question_key: string; choices: string[] };
}

/** F1: feedback on one decision, or an answer to a learning question. `ctx` is needed for questions only. */
export async function decisionFeedbackAction(db: ServiceDb, ctx: SharedBrainContext | null, a: DecisionFeedbackArgs, now: Date = new Date()):
  Promise<{ status: number; body: Record<string, unknown> }> {
  const base = { workspace_id: a.workspace_id, actor_id: a.actor_id, session_id: a.session_id, idempotency_key: a.idempotency_key };
  if (a.target.kind === "decision") {
    const t = a.target;
    const fb = await recordFeedback(db, { ...base, decision_event_ids: [t.decision_event_id], reasons: t.reasons, note: t.note, via: "later" });
    const outcome = t.note ? (await outcomeOf(db, a.workspace_id, t.decision_event_id)) : null;
    return { status: fbStatus(fb.outcome), body: { ...fb, ...(fb.outcome === "ok" && t.note && outcome ? { suggestions: suggestionsFor(t.note, outcome, t.reasons) } : {}) } };
  }
  if (!ctx) return { status: 500, body: { outcome: "error", reason: "context required" } };
  const t = a.target;
  // The question is asked again from the stored decisions: an answer covers exactly what was asked.
  const { events } = await readLearningInputs(db, a.workspace_id, now);
  const pass = learningPass(ctx, events, { now });
  const q = pass.questions.find((x) => x.question_key === t.question_key);
  if (!q) return { status: 409, body: { outcome: "question_gone", reason: "this question no longer applies (the decisions changed)" } };
  let reasons: string[];
  if (t.choices.includes("other")) reasons = ["other"];
  else {
    const picked = t.choices.map((c) => q.options.find((o) => `${o.feature}:${o.key}` === c));
    if (picked.some((o) => !o)) return { status: 400, body: { outcome: "invalid", reason: "a choice is not one of this question's options" } };
    reasons = [...new Set(picked.map((o) => reasonForAnswer(o!.feature as Feature, q.direction)))];
  }
  const fb = await recordFeedback(db, { ...base, decision_event_ids: q.decision_ids, reasons, note: null, via: "question_answer" });
  return { status: fbStatus(fb.outcome), body: fb.outcome === "ok" ? { ...fb, ids: undefined, recorded_on: q.decision_ids.length, reasons } : { ...fb } };
}

async function outcomeOf(db: QueryDb, ws: string, id: string): Promise<DecisionEvent["outcome"] | null> {
  const { data } = await db.from("brain_decision_events").select("outcome").eq("workspace_id", ws).eq("id", id).maybeSingle();
  return data?.outcome === "accepted" || data?.outcome === "rejected" ? data.outcome : null;
}

type Summary = ReturnType<typeof learnedSummary>;
export interface LearningRunResult {
  ok: true; mode: "preview" | "submit"; decisions_considered: number; ignored_record_reasons: number; already_waiting: number;
  scope_questions: Array<Omit<LearningPassResult["scope_questions"][number], "evidence_refs">>;
  /** F1: "which mattered?" (decision ids stay on the server; an answer names the question_key). */
  questions: Array<Omit<LearningPassResult["questions"][number], "decision_ids">>;
  reviews: LearningPassResult["reviews"];
  evidence: { explained: number; unexplained: number; explanations: Record<string, number>; baseline_rejection_rate: number | null; stated_without_value: number; feedback_available: boolean };
  held: LearningPassResult["held"]; refused: LearningPassResult["refused"];
  caps: { per_run: number; used_last_day: number };
  /** preview only */
  ready?: Summary[]; would_submit?: string[];
  /** submit only */
  submitted?: Array<Summary & { outcome: string; proposal_id?: string }>; deferred?: Summary[];
}

export async function learningRunAction(db: ServiceDb, ctx: SharedBrainContext, mode: "preview" | "submit", now: Date = new Date()): Promise<LearningRunResult> {
  const ws = ctx.workspace_id;
  const [{ events, feedback_available }, rejected, pending] = await Promise.all([readLearningInputs(db, ws, now), rejectedLearnedKeys(db, ws), pendingLearnedKeys(db, ws)]);
  const pass = learningPass(ctx, events, { now, rejected_dedupe_keys: rejected, pending_dedupe_keys: pending });
  const used = await learnedProposalsLastDay(db, ws, now);
  const capped = capProposals(pass.ready, used);
  const base: LearningRunResult = {
    ok: true, mode, decisions_considered: pass.events_considered, ignored_record_reasons: pass.ignored_record_reasons, already_waiting: pass.already_waiting,
    scope_questions: pass.scope_questions.map(({ evidence_refs: _e, ...q }) => q),
    questions: pass.questions.map(({ decision_ids: _d, ...q }) => q),
    reviews: pass.reviews,
    evidence: { explained: pass.explained, unexplained: pass.unexplained, explanations: pass.explanations,
      baseline_rejection_rate: pass.baseline_rejection_rate, stated_without_value: pass.stated_without_value, feedback_available },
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
