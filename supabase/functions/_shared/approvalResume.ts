// WHAT AN APPROVAL CARRIES, AND WHAT APPROVING IT MAY DO.
//
// run-agent wrote approvals under `plan_id` with no payload while
// approve-and-continue read `task_plan_id` and `payload.next_step`, so an
// approved plan never resumed. The writer and the reader now share this file.
//
// The payload is a SNAPSHOT taken after run-agent's own hand-off guards (the
// mode guard, the provenance guard, the inferred-query threading), so resuming
// sends exactly what the unpaused chain would have sent. A row without the
// snapshot is refused rather than rebuilt: rebuilding would skip those guards.
//
// Pure: the handler does the IO.

export const APPROVAL_CONTRACT = "approval-resume-v1" as const;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? v as Obj : null);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

export interface StepApprovalInput {
  workspaceId: string;
  planId: string | null;
  taskId: string;
  agentId: string | null;
  agentName: string;
  description: string | null;
  /** The step that just ran and is waiting for review. */
  stepIndex: number;
  /** The step the guards allow next, or null when this was the last one. */
  nextStep: Obj | null;
  input: unknown;
  toolInput: unknown;
  executionMode: string | null;
  /** The person the work is for. run-agent refuses a service call without one. */
  userId: string;
}

/** The `approvals` row run-agent saves when a step waits for review. */
export function stepApprovalRow(i: StepApprovalInput) {
  return {
    workspace_id: i.workspaceId,
    plan_id: i.planId,
    task_plan_id: i.planId,
    task_id: i.taskId,
    agent_id: i.agentId,
    title: `${i.agentName} needs approval`,
    description: i.description,
    status: "pending",
    payload: {
      contract: APPROVAL_CONTRACT,
      kind: "step",
      step_index: i.stepIndex,
      user_id: i.userId,
      next_step: i.nextStep
        ? {
          step_index: i.stepIndex + 1,
          agent_slug: i.nextStep.agent_slug ?? null,
          agent_name: i.nextStep.agent_name ?? null,
          instruction: i.nextStep.instruction ?? null,
          needs_approval: i.nextStep.needs_approval === true,
        }
        : null,
      output: i.input ?? null,
      tool_input: i.toolInput ?? null,
      execution_mode: i.executionMode ?? null,
    },
  };
}

/** A tool waiting for approval. Nothing executes one after approval yet, and the reader says so. */
export function toolApprovalPayload(i: { tool: string; provider: string; toolCallId: string | null }) {
  return { contract: APPROVAL_CONTRACT, kind: "tool_call", tool: i.tool, provider: i.provider, tool_call_id: i.toolCallId };
}

export type ResumePlan =
  | { kind: "resume"; stepIndex: number; nextAgent: string | null; body: Obj }
  | { kind: "finish" }
  | { kind: "refuse"; error: "approval_not_resumable" | "approval_not_executable"; message: string };

const NOT_RESUMABLE: ResumePlan = {
  kind: "refuse", error: "approval_not_resumable",
  message: "This approval was saved without the details needed to continue. Reject it and run the request again.",
};

/**
 * What approving this row does. `steps` and `pausedStep` are the stored plan and
 * task, used only to tell a finished plan from an old row that cannot resume.
 */
export function planResume(i: {
  payload: unknown; planId: string | null; workspaceId: string; deciderId: string; steps: unknown; pausedStep: number | null;
}): ResumePlan {
  const p = obj(i.payload) ?? {};
  if (p.kind === "tool_call") {
    return {
      kind: "refuse", error: "approval_not_executable",
      message: "Running this action after approval is not supported yet. Nothing was sent or run.",
    };
  }
  const next = obj(p.next_step);
  if (next) {
    const stepIndex = next.step_index;
    const agent = str(next.agent_slug) ? { agent_slug: next.agent_slug } : str(next.agent_id) ? { agent_id: next.agent_id } : null;
    if (!i.planId || !Number.isInteger(stepIndex) || !agent || !str(next.instruction)) return NOT_RESUMABLE;
    return {
      kind: "resume", stepIndex: stepIndex as number, nextAgent: str(next.agent_name) ?? str(next.agent_slug),
      body: {
        plan_id: i.planId, step_index: stepIndex, ...agent, workspace_id: i.workspaceId,
        user_id: str(p.user_id) ?? i.deciderId,
        instruction: next.instruction, input: p.output ?? null, needs_approval: next.needs_approval === true,
        tool_input: p.tool_input ?? null, execution_mode: p.execution_mode ?? undefined,
      },
    };
  }
  if (p.contract === APPROVAL_CONTRACT || !i.planId) return { kind: "finish" };
  const count = Array.isArray(i.steps) ? i.steps.length : 0;
  if (count === 0 || (i.pausedStep !== null && i.pausedStep >= count - 1)) return { kind: "finish" };
  return NOT_RESUMABLE;
}

/** The step a stored task ran, when it recorded one. */
export const taskStep = (task: unknown): number | null => {
  const n = obj(obj(task)?.payload)?.step_index;
  return typeof n === "number" ? n : null;
};

/**
 * How long a claimed plan with no next task is left alone. Longer than any
 * function can live (the hand-off waits inside one), so nothing is still about
 * to start it.
 */
export const LOST_HANDOFF_MS = 15 * 60_000;

/**
 * Was the hand-off lost? The approval was recorded and the plan claimed, but the
 * server stopped before run-agent saved the next task, which is the first thing
 * it writes. An unreadable time is never "lost": nothing is re-sent on a guess.
 */
export function isLostHandoff(i: { approval: string | null; plan: string | null; superseded: boolean; paused: number | null; updatedAt: string | null; now: number }): boolean {
  const at = i.updatedAt ? Date.parse(i.updatedAt) : NaN;
  return i.approval === "approved" && i.plan === "executing" && !i.superseded && i.paused !== null
    && Number.isFinite(at) && i.now - at >= LOST_HANDOFF_MS;
}

/**
 * Has the plan already run past the step this approval paused? A second
 * approval row for one step must neither start the next step again nor fail it.
 */
export function isSuperseded(paused: number | null, tasks: unknown[]): boolean {
  return paused !== null && tasks.some((t) => (taskStep(t) ?? -1) > paused);
}
