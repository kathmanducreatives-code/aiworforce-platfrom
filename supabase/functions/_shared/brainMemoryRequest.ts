// company-brain-memory: request parsing and outcome mapping (pure).
//
// The edge handler is a thin shell around this: parse → role pre-check →
// RPC (which re-authorizes in its own transaction) → map the outcome. Keeping
// the parsing here makes every refusal testable without a server.

import { MEMORY_SCOPES, decisionScopeError, valueMatchesType } from "./brainMemoryModel.ts";
import type { BrainPermission } from "./brainRole.ts";
import { ALL_REASONS, MAX_REASONS, reasonFitsOutcome } from "./brainStrategy/decisionLearning.ts";
import { containsContactData } from "./lisa/persistence.ts";

export const MEMORY_OPS = ["set", "correct", "decide", "retract", "dispute", "mark_stale", "reactivate"] as const;
export type MemoryOp = typeof MEMORY_OPS[number];

export type MemoryRequest =
  | { action: "context"; workspace_id: string }
  | { action: "write"; workspace_id: string; op: MemoryOp; payload: Record<string, unknown>; idempotency_key: string; confirm_conflict: boolean }
  | { action: "review_proposal"; workspace_id: string; proposal_id: string; decision: "approve" | "correct" | "reject";
      corrected_value: unknown; note: string | null; expected_memory_version: number | null; idempotency_key: string; confirm_conflict: boolean }
  | { action: "redact"; workspace_id: string; target: "memory" | "revision"; id: string; reason: string }
  | { action: "content_approved"; workspace_id: string; content_item_id: string }
  // W7 (2026-12-24): a person accepted / rejected a record. The FEATURES are read by the server from
  // the stored record in this workspace; the request only names it.
  | { action: "record_decision"; workspace_id: string; subject_kind: DecisionSubjectKind; subject_ref: string;
      outcome: "accepted" | "rejected"; reason_code: string | null; source_surface: string; idempotency_key: string;
      /** F1: optional reasons from the closed list, and an optional note (never counted, never contact data). */
      reasons: string[]; note: string | null }
  // W8: run the learning pass. preview = read-only; submit = queue capped proposals for a person's review.
  | { action: "learning_run"; workspace_id: string; mode: "preview" | "submit" }
  // F1: reasons / a note added later to ONE decision, or the team's answer to a learning question
  // ("which mattered?"). The question's decisions are found again by the server, never sent.
  | { action: "decision_feedback"; workspace_id: string; idempotency_key: string;
      target: { kind: "decision"; decision_event_id: string; reasons: string[]; note: string | null }
        | { kind: "question"; question_key: string; choices: string[] } };

export const DECISION_SUBJECT_KINDS = ["lead", "account", "signal", "recommendation"] as const;
export type DecisionSubjectKind = typeof DECISION_SUBJECT_KINDS[number];
export const DECISION_SURFACE_NAMES = ["orion_card", "orion_chat", "atlas_review", "lisa_signal", "company_brain_page"] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^\d{4}-\d{2}-\d{2}(T[\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/;
const s = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Which Brain permission an action needs before any RPC is sent. */
export function permissionForMemoryAction(action: MemoryRequest["action"]): BrainPermission {
  if (action === "context") return "read";
  if (action === "redact") return "activate";
  // Seeing what the team's decisions suggest is reading; queueing proposals and recording decisions edit.
  if (action === "learning_run") return "read";
  return "edit";
}

export const NOTE_MAX = 280;
/** F1: optional reasons + note. Reasons are checked against the outcome when it is known. */
function parseFeedback(b: Record<string, unknown>, outcome: "accepted" | "rejected" | null):
  { ok: true; reasons: string[]; note: string | null } | { ok: false; error: string } {
  if (b.reasons !== undefined && b.reasons !== null && !Array.isArray(b.reasons)) return { ok: false, error: "reasons must be a list" };
  const reasons = [...new Set(((b.reasons as unknown[]) ?? []).map((r) => s(r).toLowerCase()).filter(Boolean))];
  if (reasons.length > MAX_REASONS) return { ok: false, error: `at most ${MAX_REASONS} reasons` };
  const unknown = reasons.find((r) => !ALL_REASONS.includes(r));
  if (unknown) return { ok: false, error: `unknown reason: ${unknown}` };
  if (outcome) { const misfit = reasons.find((r) => !reasonFitsOutcome(r, outcome)); if (misfit) return { ok: false, error: `"${misfit}" cannot explain a decision that was ${outcome}` }; }
  if (b.note !== undefined && b.note !== null && typeof b.note !== "string") return { ok: false, error: "note must be text" };
  const note = s(b.note) || null;
  if (note && note.length > NOTE_MAX) return { ok: false, error: `note too long (max ${NOTE_MAX} characters)` };
  if (note && containsContactData(note)) return { ok: false, error: "a note cannot contain contact details" };
  return { ok: true, reasons, note };
}

export function parseMemoryRequest(body: unknown): { ok: true; req: MemoryRequest } | { ok: false; error: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, error: "body must be an object" };
  const b = body as Record<string, unknown>;
  const workspace_id = s(b.workspace_id);
  if (!UUID.test(workspace_id)) return { ok: false, error: "workspace_id must be a uuid" };
  const action = s(b.action);
  const idem = s(b.idempotency_key);
  const needKey = () => (idem.length >= 8 && idem.length <= 200 ? null : "idempotency_key required (8-200 chars)");

  switch (action) {
    case "context":
      return { ok: true, req: { action, workspace_id } };

    case "write": {
      const op = s(b.op) as MemoryOp;
      if (!(MEMORY_OPS as readonly string[]).includes(op)) return { ok: false, error: "unknown op" };
      const k = needKey(); if (k) return { ok: false, error: k };
      const p = b.payload;
      if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, error: "payload must be an object" };
      const payload = { ...(p as Record<string, unknown>) };
      // A browser cannot claim a provenance it does not have.
      if ("source_type" in payload && !["user_provided", "corroborated", "provider_returned"].includes(String(payload.source_type))) {
        return { ok: false, error: "source_type not allowed for a user write" };
      }
      for (const f of ["created_by_kind", "created_by_agent", "approval_status", "approved_by", "proposal_id", "verification_status"]) {
        if (f in payload) return { ok: false, error: `${f} is set by the server, never by the request` };
      }
      for (const f of ["expires_at", "review_at", "observed_at"]) {
        if (payload[f] != null && !ISO.test(String(payload[f]))) return { ok: false, error: `${f} must be an ISO date` };
      }
      if (["retract", "dispute", "mark_stale", "reactivate"].includes(op)) {
        if (!UUID.test(s(payload.memory_id))) return { ok: false, error: "memory_id must be a uuid" };
        if (!Number.isInteger(payload.expected_version)) return { ok: false, error: "expected_version required" };
      } else {
        const scope = s(payload.scope) || "workspace";
        if (!(MEMORY_SCOPES as readonly string[]).includes(scope)) return { ok: false, error: "unknown scope" };
        if (op === "decide") {
          const err = decisionScopeError(s(payload.category), scope, s(payload.scope_ref) || null);
          if (err) return { ok: false, error: err };
          const v = payload.value as Record<string, unknown> | undefined;
          if (!v || typeof v.outcome !== "string") return { ok: false, error: "a decision needs value.outcome" };
        } else if (!valueMatchesType(s(payload.value_type), payload.value)) {
          return { ok: false, error: "value does not match value_type" };
        }
        if (payload.expected_version != null && !Number.isInteger(payload.expected_version)) {
          return { ok: false, error: "expected_version must be an integer" };
        }
      }
      // B2.3: a person who saw the disagreement with the profile and chose to remember anyway.
      return { ok: true, req: { action, workspace_id, op, payload, idempotency_key: idem, confirm_conflict: b.confirm_conflict === true } };
    }

    case "review_proposal": {
      const decision = s(b.decision) as "approve" | "correct" | "reject";
      if (!["approve", "correct", "reject"].includes(decision)) return { ok: false, error: "decision must be approve, correct or reject" };
      if (!UUID.test(s(b.proposal_id))) return { ok: false, error: "proposal_id must be a uuid" };
      const k = needKey(); if (k) return { ok: false, error: k };
      if (decision === "correct" && b.corrected_value === undefined) return { ok: false, error: "correct needs corrected_value" };
      const ev = b.expected_memory_version;
      if (ev != null && !Number.isInteger(ev)) return { ok: false, error: "expected_memory_version must be an integer" };
      return { ok: true, req: {
        action, workspace_id, proposal_id: s(b.proposal_id), decision,
        corrected_value: decision === "correct" ? b.corrected_value : null,
        note: s(b.note) || null, expected_memory_version: (ev as number | null) ?? null, idempotency_key: idem,
        confirm_conflict: b.confirm_conflict === true,
      } };
    }

    case "redact": {
      const target = s(b.target) as "memory" | "revision";
      if (target !== "memory" && target !== "revision") return { ok: false, error: "target must be memory or revision" };
      if (!UUID.test(s(b.id))) return { ok: false, error: "id must be a uuid" };
      if (!s(b.reason)) return { ok: false, error: "a redaction needs a reason" };
      return { ok: true, req: { action, workspace_id, target, id: s(b.id), reason: s(b.reason) } };
    }

    case "content_approved":
      if (!UUID.test(s(b.content_item_id))) return { ok: false, error: "content_item_id must be a uuid" };
      return { ok: true, req: { action, workspace_id, content_item_id: s(b.content_item_id) } };

    case "record_decision": {
      const subject_kind = s(b.subject_kind) as DecisionSubjectKind;
      if (!(DECISION_SUBJECT_KINDS as readonly string[]).includes(subject_kind)) return { ok: false, error: "unknown subject_kind" };
      const subject_ref = s(b.subject_ref);
      if (!subject_ref || subject_ref.length > 200) return { ok: false, error: "subject_ref required (1-200 chars)" };
      if (subject_kind !== "recommendation" && !UUID.test(subject_ref)) return { ok: false, error: "subject_ref must be the record's uuid" };
      const outcome = s(b.outcome);
      if (outcome !== "accepted" && outcome !== "rejected") return { ok: false, error: "outcome must be accepted or rejected" };
      const reason = s(b.reason_code).toLowerCase() || null;
      if (reason && !/^[a-z][a-z0-9_]{1,40}$/.test(reason)) return { ok: false, error: "reason_code malformed" };
      const surface = s(b.source_surface);
      if (!(DECISION_SURFACE_NAMES as readonly string[]).includes(surface)) return { ok: false, error: "unknown source_surface" };
      if ("features" in b) return { ok: false, error: "features are read from the stored record, never from the request" };
      const k = needKey(); if (k) return { ok: false, error: k };
      const fb = parseFeedback(b, outcome);
      if (!fb.ok) return fb;
      return { ok: true, req: { action, workspace_id, subject_kind, subject_ref, outcome, reason_code: reason, source_surface: surface, idempotency_key: idem, reasons: fb.reasons, note: fb.note } };
    }

    case "decision_feedback": {
      const k = needKey(); if (k) return { ok: false, error: k };
      if (b.question_key !== undefined) {
        const question_key = s(b.question_key);
        if (!/^q:(prefer|deprioritize):[a-z0-9_.+:-]{3,300}$/.test(question_key)) return { ok: false, error: "question_key malformed" };
        if (!Array.isArray(b.choices) || !b.choices.length || b.choices.length > 5) return { ok: false, error: "choices required (1-5)" };
        const choices = [...new Set(b.choices.map((c) => s(c)))];
        if (choices.some((c) => !/^(other|[a-z_]+:[a-z0-9_ .+-]{1,80})$/.test(c))) return { ok: false, error: "choice malformed" };
        if (choices.includes("other") && choices.length > 1) return { ok: false, error: "'something else' cannot be combined with a feature" };
        return { ok: true, req: { action, workspace_id, idempotency_key: idem, target: { kind: "question", question_key, choices } } };
      }
      const decision_event_id = s(b.decision_event_id);
      if (!UUID.test(decision_event_id)) return { ok: false, error: "decision_event_id must be a uuid" };
      const fb = parseFeedback(b, null); // the outcome is checked by the database against the stored decision
      if (!fb.ok) return fb;
      if (!fb.reasons.length && !fb.note) return { ok: false, error: "give at least one reason or a note" };
      return { ok: true, req: { action, workspace_id, idempotency_key: idem, target: { kind: "decision", decision_event_id, reasons: fb.reasons, note: fb.note } } };
    }

    case "learning_run": {
      const mode = s(b.mode) || "preview";
      if (mode !== "preview" && mode !== "submit") return { ok: false, error: "mode must be preview or submit" };
      return { ok: true, req: { action, workspace_id, mode } };
    }

    default:
      return { ok: false, error: "unknown action" };
  }
}

/** RPC outcome → HTTP status. */
export function statusForOutcome(outcome: string): number {
  switch (outcome) {
    case "ok": case "unchanged": case "already_recorded":
    case "created": case "contradiction": case "duplicate_pending": case "already_known": case "previously_rejected":
      return 200;
    case "invalid": return 400;
    case "session_invalid": return 401;
    case "not_member": case "forbidden_role": return 403;
    case "not_found": return 404;
    case "stale": case "not_pending": case "idempotency_conflict": return 409;
    default: return 500;
  }
}

/** True when the error says the memory schema is not on this project (held migration). */
export function isMemorySchemaMissing(message: string | null | undefined): boolean {
  return /(company_brain_(memory|proposal|revisions)|brain_decision)[a-z_]*.*(does not exist|not find|schema cache)|function .*(company_brain_(memory|proposal)|brain_decision).* does not exist|PGRST20[02]/i
    .test(message ?? "");
}

/**
 * LYRA's insight from APPROVED content: the angle a person approved for
 * publishing, offered back as a content preference ("use this angle again").
 * Derived by the server from the stored, approved row — never from the request.
 */
export function lyraInsightFromApprovedContent(item: {
  id: string; status: string | null; title: string | null; metadata: Record<string, unknown> | null;
}): Record<string, unknown> | null {
  if (item.status !== "approved") return null;
  const strat = (item.metadata?.content_strategy ?? null) as { angle?: unknown } | null;
  const angle = typeof strat?.angle === "string" ? strat.angle.trim() : "";
  if (!angle || angle.length > 300) return null;
  const slug = angle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "angle";
  return {
    kind: "preference", category: "content", fact_key: `content.proven_angle:${slug}`,
    value_type: "text", value: angle,
    rationale: `Your team approved "${(item.title ?? "a post").slice(0, 120)}", written from this angle. Keep using it?`,
    evidence: [{ source_ref: `content_item:${item.id}` }],
    source_type: "agent_suggestion", confidence: "low",
    dedupe_key: `lyra:proven_angle:${slug}`,
  };
}
