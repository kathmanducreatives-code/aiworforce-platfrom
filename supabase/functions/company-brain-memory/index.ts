// company-brain-memory — the ONE browser door to Company Brain memory writes.
//
// Actions:
//   context            read: the shared context summary + what each agent receives
//   write              set | correct | decide | retract | dispute | mark_stale | reactivate
//                      (B2.3: a preference that disagrees with the profile needs confirm_conflict)
//   review_proposal    approve | correct | reject an agent proposal
//   redact             privacy redaction of a memory item or a profile revision (owner/admin)
//   content_approved   LYRA: offer the approved content's angle back as a PROPOSAL
//   record_decision    W7: a person accepted / rejected a lead, account, signal or recommendation.
//                      Features come from the STORED record in this workspace (never the request).
//   learning_run       W8: preview (read) or submit (edit) learned ranking proposals, capped per run
//                      and per day; every proposal still waits for a person on the Company Brain page.
//   decision_feedback  F1: optional reasons / a note on a decision, or an answer to a learning question.
//                      Reasons are evidence about one feature; a note is never counted.
//
// Authorization happens twice, on purpose (the AUTH-06 pattern):
//   1. here, before any write is sent: a valid JWT, membership, and the role the
//      action needs (_shared/brainRole.ts) — a viewer is refused without an RPC;
//   2. inside the SECURITY DEFINER function, in the write's own transaction,
//      under row locks on the session and membership — so a demotion, removal
//      or logout that lands in between still refuses the write.
// The browser never holds the service role and cannot call the functions itself.
// No model or provider is called by this function. Nothing here spends.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { canBrain, normalizeWorkspaceRole } from "../_shared/brainRole.ts";
import { sessionIdFromBearer } from "../_shared/brainWriter.ts";
import {
  isMemorySchemaMissing, lyraInsightFromApprovedContent, parseMemoryRequest, permissionForMemoryAction, statusForOutcome,
} from "../_shared/brainMemoryRequest.ts";
import { loadCompanyBrainContext, type LoaderDb } from "../_shared/companyBrainContextLoader.ts";
import { atlasView, renderBrainMemoryBlock, strategicInspection } from "../_shared/companyBrainAgentViews.ts";
import { withBuildStamp } from "../_shared/buildStamp.ts";
import { profileConflictForItem } from "../_shared/orionMemoryOffer.ts";
import { decisionFeedbackAction, learningRunAction, recordDecisionAction, type ServiceDb } from "../_shared/brainStrategy/decisionActions.ts";
import type { DecisionSurface } from "../_shared/brainStrategy/decisionEvents.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(withBuildStamp(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
  const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const token = authHeader.slice(7).trim();
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: uerr } = await userClient.auth.getUser(token);
  if (uerr || !userData?.user?.id) return json({ error: "Unauthorized" }, 401);
  const userId = userData.user.id;

  let body: unknown;
  try { body = await req.json(); } catch { return json({ error: "invalid_json_body" }, 400); }
  const parsed = parseMemoryRequest(body);
  if (!parsed.ok) return json({ error: "invalid_request", reason: parsed.error }, 400);
  const r = parsed.req;

  const admin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

  // 1. Membership and role, before anything else is read or sent.
  const { data: member } = await admin.from("workspace_members").select("workspace_id, role")
    .eq("workspace_id", r.workspace_id).eq("user_id", userId).maybeSingle();
  if (!member) return json({ error: "forbidden", reason: "not_member" }, 403);
  const role = normalizeWorkspaceRole((member as { role?: unknown }).role);
  const required = permissionForMemoryAction(r.action);
  if (!canBrain(role, required)) return json({ error: "brain_role_forbidden", role, required }, 403);
  const sessionId = sessionIdFromBearer(authHeader);

  const rpc = async (fn: string, args: Record<string, unknown>) => {
    const { data, error } = await admin.rpc(fn, args);
    if (error) {
      if (isMemorySchemaMissing(error.message)) return { status: 503, body: { error: "memory_unavailable" } };
      console.error(`[company-brain-memory][${fn}]`, error.message);
      return { status: 500, body: { error: "internal_error" } };
    }
    const res = (data ?? {}) as { outcome?: string };
    return { status: statusForOutcome(String(res.outcome ?? "")), body: res };
  };

  const loadProfile = async (ws: string): Promise<Record<string, unknown> | null> => {
    const { data } = await admin.from("company_brain").select("profile").eq("workspace_id", ws).maybeSingle();
    return ((data as { profile?: Record<string, unknown> } | null)?.profile) ?? null;
  };

  try {
    switch (r.action) {
      case "context": {
        const loaded = await loadCompanyBrainContext(admin as unknown as LoaderDb, r.workspace_id, { userId });
        if (!loaded.ok) return json({ error: loaded.error }, 403);
        const c = loaded.context;
        return json({
          ok: true, status: c.status, fingerprint: c.fingerprint, context_id: c.context_id, warnings: c.warnings,
          pending_proposals: c.pending_proposals, needs_review: c.needs_review.length,
          applied: c.applied, recent_changes: c.recent_changes,
          competitors: c.competitors, exclusions: { ...c.exclusions, items: undefined },
          agents: {
            orion: renderBrainMemoryBlock(c, "orion"),
            atlas: renderBrainMemoryBlock(c, "atlas"),
            lyra: renderBrainMemoryBlock(c, "lyra"),
            lisa: renderBrainMemoryBlock(c, "lisa"),
          },
          atlas_contract: atlasView(c),
          // W2 shadow mode: what the strategic layer WOULD give each agent. Display only; no agent reads it yet.
          strategic: strategicInspection(c),
        });
      }
      case "write": {
        if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
        // B2.3: a preference that disagrees with the business profile changes what agents
        // read. It is saved only once the person has seen the disagreement and confirmed.
        if ((r.op === "set" || r.op === "correct") && !r.confirm_conflict && typeof r.payload.fact_key === "string") {
          const conflict = profileConflictForItem(await loadProfile(r.workspace_id), r.payload as never);
          if (conflict) return json({ outcome: "needs_resolution", conflict }, 409);
        }
        const out = await rpc("company_brain_memory_write", {
          p_workspace_id: r.workspace_id, p_actor_id: userId, p_session_id: sessionId,
          p_op: r.op, p_payload: r.payload, p_idempotency_key: r.idempotency_key,
        });
        return json(out.body, out.status);
      }
      case "review_proposal": {
        if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
        // B2.3: approving a proposal that disagrees with the profile needs an explicit choice too.
        if (r.decision !== "reject" && !r.confirm_conflict) {
          const { data: p } = await admin.from("company_brain_memory_proposals").select("fact_key, value, status")
            .eq("id", r.proposal_id).eq("workspace_id", r.workspace_id).maybeSingle();
          const row = p as { fact_key?: string; value?: unknown; status?: string } | null;
          if (row?.status === "pending" && row.fact_key) {
            const conflict = profileConflictForItem(await loadProfile(r.workspace_id),
              { fact_key: row.fact_key, value: r.decision === "correct" ? r.corrected_value : row.value });
            if (conflict) return json({ outcome: "needs_resolution", conflict }, 409);
          }
        }
        const out = await rpc("company_brain_proposal_review", {
          p_workspace_id: r.workspace_id, p_actor_id: userId, p_session_id: sessionId,
          p_proposal_id: r.proposal_id, p_action: r.decision, p_corrected_value: r.corrected_value,
          p_note: r.note, p_expected_memory_version: r.expected_memory_version, p_idempotency_key: r.idempotency_key,
        });
        return json(out.body, out.status);
      }
      case "redact": {
        if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
        const out = await rpc("company_brain_memory_redact", {
          p_workspace_id: r.workspace_id, p_actor_id: userId, p_session_id: sessionId,
          p_target: r.target, p_id: r.id, p_reason: r.reason,
        });
        return json(out.body, out.status);
      }
      case "content_approved": {
        // The proposal is derived from the STORED row, scoped to this workspace —
        // the request names the item, it cannot supply the insight.
        const { data: item } = await admin.from("content_item").select("id, status, title, metadata")
          .eq("id", r.content_item_id).eq("workspace_id", r.workspace_id).maybeSingle();
        if (!item) return json({ error: "not_found" }, 404);
        const proposal = lyraInsightFromApprovedContent(item as never);
        if (!proposal) return json({ ok: true, outcome: "nothing_to_propose" });
        const out = await rpc("company_brain_proposal_submit", {
          p_workspace_id: r.workspace_id, p_agent: "lyra", p_payload: proposal,
        });
        return json(out.body, out.status);
      }
      case "record_decision": {
        if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
        const out = await recordDecisionAction(admin as unknown as ServiceDb, {
          workspace_id: r.workspace_id, actor_id: userId, session_id: sessionId, subject_kind: r.subject_kind,
          subject_ref: r.subject_ref, outcome: r.outcome, reason_code: r.reason_code,
          source_surface: r.source_surface as DecisionSurface, idempotency_key: r.idempotency_key,
          reasons: r.reasons, note: r.note,
        });
        if (out.status === 500 && isMemorySchemaMissing(String(out.body.reason ?? ""))) return json({ error: "decisions_unavailable" }, 503);
        return json(out.body, out.status);
      }
      case "learning_run": {
        if (r.mode === "submit" && !canBrain(role, "edit")) return json({ error: "brain_role_forbidden", role, required: "edit" }, 403);
        const loaded = await loadCompanyBrainContext(admin as unknown as LoaderDb, r.workspace_id, { userId });
        if (!loaded.ok) return json({ error: loaded.error }, 403);
        return json(await learningRunAction(admin as unknown as ServiceDb, loaded.context, r.mode));
      }
      case "decision_feedback": {
        if (!sessionId) return json({ error: "Unauthorized", reason: "session_invalid" }, 401);
        let ctx = null;
        if (r.target.kind === "question") {
          const loaded = await loadCompanyBrainContext(admin as unknown as LoaderDb, r.workspace_id, { userId });
          if (!loaded.ok) return json({ error: loaded.error }, 403);
          ctx = loaded.context;
        }
        const out = await decisionFeedbackAction(admin as unknown as ServiceDb, ctx, {
          workspace_id: r.workspace_id, actor_id: userId, session_id: sessionId, idempotency_key: r.idempotency_key, target: r.target,
        });
        if (out.status === 500 && isMemorySchemaMissing(String(out.body.reason ?? ""))) return json({ error: "decisions_unavailable" }, 503);
        return json(out.body, out.status);
      }
    }
  } catch (e) {
    if (isMemorySchemaMissing(e instanceof Error ? e.message : String(e))) return json({ error: "decisions_unavailable" }, 503);
    console.error("[company-brain-memory] error", e instanceof Error ? e.message : String(e));
    return json({ error: "internal_error" }, 500);
  }
}));
