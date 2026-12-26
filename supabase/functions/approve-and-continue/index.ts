import { withBuildStamp } from "../_shared/buildStamp.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { functionUrl } from "../_shared/functionEndpoints.ts";
import {
  decideApprovalAccess, parseApprovalRequest, settledAnswer, statusFor,
  type ApprovalRecord,
} from "../_shared/approvalAuthorization.ts";
import { isLostHandoff, isSuperseded, planResume, taskStep } from "../_shared/approvalResume.ts";
import { describeFailure, invokeInBackground, type EdgeRuntimeLike } from "../_shared/backgroundInvoke.ts";
import {
  authorizeModelSpend, MODEL_SPEND_REFUSED, resolveCeiling, resolveSpendEnforcement, type SpendDb, spendRefusalMessage,
} from "../_shared/modelSpendCeiling.ts";

// USER ENDPOINT. The caller is a signed-in user; the workspace is derived from
// the approval row, never from the request. See _shared/approvalAuthorization.ts
// for the order of checks. Nothing privileged is written until every check passes.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

export interface ApproveDeps {
  env: (k: string) => string | undefined;
  fetch: typeof fetch;
  /** Injected in tests to await the background hand-off. */
  runtime?: EdgeRuntimeLike;
  now?: () => number;
}

const defaultDeps: ApproveDeps = {
  env: (k) => Deno.env.get(k),
  fetch: (input, init) => fetch(input, init),
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

export async function handleApproveAndContinue(req: Request, deps: ApproveDeps = defaultDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const url = deps.env("SUPABASE_URL");
  const anonKey = deps.env("SUPABASE_ANON_KEY");
  const serviceKey = deps.env("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anonKey || !serviceKey) return json({ error: "server_misconfigured" }, 500);

  try {
    // 1. AUTHENTICATE — a real user, before the body is even read.
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token || token === anonKey) return json({ error: "unauthorized" }, 401);
    const userClient = createClient(url, anonKey, {
      global: { fetch: deps.fetch, headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(token);
    const userId = userData?.user?.id ?? null;
    if (userErr || !userId) return json({ error: "unauthorized" }, 401);

    const parsed = parseApprovalRequest(await req.json().catch(() => null));
    if (!parsed.ok) return json({ error: parsed.error }, parsed.status);
    const { approvalId, action } = parsed;

    const admin = createClient(url, serviceKey, {
      global: { fetch: deps.fetch },
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 2. LOAD THE APPROVAL server-side; 3. its workspace is the only one that counts.
    const { data: approvalRow } = await admin
      .from("approvals")
      .select("id,workspace_id,plan_id,task_plan_id,task_id,agent_id,status,payload")
      .eq("id", approvalId)
      .maybeSingle();
    const approval = (approvalRow ?? null) as ApprovalRecord | null;

    // 4–5. MEMBERSHIP AND ROLE in that workspace.
    let role: string | null = null;
    if (approval?.workspace_id) {
      const { data: member } = await admin
        .from("workspace_members")
        .select("role")
        .eq("workspace_id", approval.workspace_id)
        .eq("user_id", userId)
        .maybeSingle();
      role = member ? String((member as { role?: unknown }).role ?? "member") : null;
    }
    const access = decideApprovalAccess({ approval, role });
    if (!access.ok) return json({ error: access.error }, access.status);
    const workspaceId = access.workspaceId;

    // 6. WHAT THIS DECISION WOULD ACT ON. Read before anything is written, and a
    // failed read refuses: the approval stays pending and can be tried again.
    const planId = approval!.plan_id ?? approval!.task_plan_id;
    const taskId = approval!.task_id;
    type PlanRow = { status: string | null; steps: unknown; updated_at: string | null };
    let plan: PlanRow | null = null;
    let tasks: Array<{ id: string }> = [];
    if (planId) {
      const [p, t] = await Promise.all([
        admin.from("task_plans").select("status,steps,updated_at").eq("id", planId).eq("workspace_id", workspaceId).maybeSingle(),
        admin.from("tasks").select("id,payload").eq("plan_id", planId).eq("workspace_id", workspaceId),
      ]);
      if (p.error || t.error) return json({ error: "temporarily_unavailable" }, 503);
      plan = p.data as PlanRow | null;
      tasks = (t.data ?? []) as typeof tasks;
    }
    const payloadStep = (approval!.payload ?? {}).step_index;
    const paused = typeof payloadStep === "number" ? payloadStep : taskStep(tasks.find((t) => t.id === taskId));
    const superseded = isSuperseded(paused, tasks);
    const waiting = plan?.status === "awaiting_approval" && !superseded;
    const lost = action === "approve" && planId !== null && isLostHandoff({
      approval: approval!.status, plan: plan?.status ?? null, superseded, paused, updatedAt: plan?.updated_at ?? null,
      now: (deps.now ?? Date.now)(),
    });

    const status = approval!.status;
    // Approved, but the plan was never claimed (a crash between the two writes):
    // approving again finishes the job. So does a claimed plan whose next step was
    // never started (`lost`). Every other settled row is answered as is.
    const unfinished = action === "approve" && status === "approved" && planId !== null && (waiting || lost);
    if (status !== "pending" && !unfinished) {
      const a = settledAnswer(status, action);
      return json(a.body, a.status);
    }

    const settle = async (): Promise<Response | null> => {
      if (unfinished) return null;
      // Only a row that is STILL pending passes, so racing requests settle once.
      const { data: won } = await admin
        .from("approvals")
        .update({ status: statusFor(action), resolved_at: new Date().toISOString() })
        .eq("id", approvalId).eq("workspace_id", workspaceId).eq("status", "pending")
        .select("id");
      if (Array.isArray(won) && won.length > 0) return null;
      const { data: now } = await admin.from("approvals").select("status").eq("id", approvalId).maybeSingle();
      const a = settledAnswer((now as { status?: string } | null)?.status ?? null, action);
      return json(a.body, a.status);
    };
    // A plan moves only from the state this decision was made against, so a
    // cancelled or finished plan is never revived and only one caller claims it.
    const movePlan = async (from: string, patch: Record<string, unknown>): Promise<boolean> => {
      const { data } = await admin.from("task_plans").update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", planId).eq("workspace_id", workspaceId).eq("status", from).select("id");
      return Array.isArray(data) && data.length > 0;
    };
    const moveTask = async (from: string, to: string) => {
      if (!taskId) return;
      await admin.from("tasks").update({ status: to })
        .eq("id", taskId).eq("workspace_id", workspaceId).eq("status", from);
    };
    const note = (event_type: string, title: string, body: string, metadata: Record<string, unknown> = {}) =>
      admin.from("activity_feed").insert({
        workspace_id: workspaceId, plan_id: planId, task_plan_id: approval!.task_plan_id, agent_id: approval!.agent_id,
        event_type, title, body, metadata: { approval_id: approvalId, decided_by: userId, ...metadata },
      });

    if (action === "reject") {
      const settled = await settle();
      if (settled) return settled;
      if (waiting) {
        await movePlan("awaiting_approval", { status: "failed" });
        await moveTask("awaiting_approval", "failed");
      }
      await note("rejected", waiting ? "Rejected — plan stopped" : "Rejected", "User rejected the output.");
      return json({ ok: true, success: true, status: "rejected" });
    }

    if (planId && superseded) {
      return json({ error: "approval_superseded", message: "This work already continued past this step." }, 409);
    }
    if (planId && !waiting && !lost) {
      return json({
        error: "plan_not_waiting", plan_status: plan?.status ?? null,
        message: "This work is no longer waiting for approval, so nothing was started.",
      }, 409);
    }

    const resume = planResume({
      payload: approval!.payload, planId, workspaceId, deciderId: userId, steps: plan?.steps, pausedStep: paused,
    });
    if (resume.kind === "refuse") return json({ error: resume.error, message: resume.message }, 409);

    // 7. BUDGET, before the approval is spent. run-agent checks again; asking
    // here keeps the approval pending instead of settling it for refused work.
    if (resume.kind === "resume") {
      const spend = await authorizeModelSpend({
        db: admin as unknown as SpendDb, workspace_id: workspaceId,
        mode: resolveSpendEnforcement(deps.env), ...resolveCeiling(deps.env),
      });
      if (!spend.allowed) {
        return json({ error: MODEL_SPEND_REFUSED, reason: spend.reason, message: spendRefusalMessage(spend) }, 429);
      }
    }

    const settled = await settle();
    if (settled) return settled;

    if (resume.kind === "finish") {
      if (planId) {
        await movePlan("awaiting_approval", { status: "complete", completed_at: new Date().toISOString() });
        await moveTask("awaiting_approval", "complete");
      }
      await note("approved", "Approved", "User approved. This was the last step.");
      return json({ ok: true, success: true, status: "done" });
    }

    // 8. CLAIM THE PLAN: whoever moves it to `executing` is the only one to dispatch.
    // A lost hand-off is re-claimed on the exact time that was read, so of two
    // people pressing at once only one matches.
    const claimed = lost
      ? await (async () => {
        const { data } = await admin.from("task_plans").update({ updated_at: new Date((deps.now ?? Date.now)()).toISOString() })
          .eq("id", planId).eq("workspace_id", workspaceId).eq("status", "executing").eq("updated_at", plan!.updated_at!).select("id");
        return Array.isArray(data) && data.length > 0;
      })()
      : await movePlan("awaiting_approval", { status: "executing" });
    if (!claimed) {
      return json({ ok: true, success: true, status: "approved", already_settled: true });
    }
    await moveTask("awaiting_approval", "complete");
    await note("approved", lost ? "Continuing after an interruption" : "Approved — continuing", lost ? "The next step had not started. Starting it now." : "User approved. Continuing to next step.");

    // In the background, like every other hand-off: run-agent answers only when
    // the whole step has run. Its refusals are observed, never dropped.
    invokeInBackground({
      url: functionUrl("run-agent", deps.env),
      token: serviceKey,
      body: resume.body,
      fetchImpl: deps.fetch,
      runtime: deps.runtime,
      log: (m, meta) => console.error("[approve-and-continue]", m, meta),
      onFailure: async (failure) => {
        // A 429 is refused before any task exists, so it is safe to offer again.
        // Anything else may have started work: it is failed, never re-sent.
        if (failure.code === "http_error" && failure.status === 429) {
          if (await movePlan("executing", { status: "awaiting_approval" })) {
            await moveTask("complete", "awaiting_approval");
            await admin.from("approvals").update({ status: "pending", resolved_at: null })
              .eq("id", approvalId).eq("workspace_id", workspaceId).eq("status", "approved");
            await note("approval_reopened", "Not started — spending limit reached", "Approve again when there is room.");
          }
          return;
        }
        if (await movePlan("executing", { status: "failed" })) {
          await note("plan_failed", "Next step could not be started", describeFailure(failure), {
            stage: "approve_and_continue", next_step_index: resume.stepIndex, failure,
          });
        }
      },
    });
    return json({ ok: true, success: true, status: "continuing", next_agent: resume.nextAgent });
  } catch (err) {
    // Detail goes to the log, never to the caller.
    console.error("[approve-and-continue] unexpected error", String(err));
    return json({ error: "unexpected_error" }, 500);
  }
}

if (!Deno.env.get("APPROVE_AND_CONTINUE_IMPORT_ONLY")) Deno.serve(withBuildStamp((req) => handleApproveAndContinue(req)));
