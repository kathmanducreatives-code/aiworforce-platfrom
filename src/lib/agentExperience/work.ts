// WHAT A SPECIALIST IS DOING, AND WHAT IT PASSED ON: read from the stored tasks, approvals and hand-offs.
//
// A state is only ever what the row says. A run that stopped reporting is "no update", not "working"; a step
// nobody started is "queued", not "thinking"; two answers in a row are not a hand-off.
//
// Pure: no React, no network, no `@/` value imports (tests/frontend/agentWork.test.ts).
import { approvalWords } from '../dashboard/priorities.ts';
import type { AgentStatusTone } from '../agent3d/agentStatus.ts';
import { RUNNING_FRESH_MS, taskPhase, visualAgentKey, type VisualAgentKey } from '../agent3d/visualState.ts';

export type WorkState = 'working' | 'queued' | 'waiting' | 'paused' | 'quiet' | 'done' | 'failed' | 'stopped' | 'skipped';

export const WORK_WORD: Readonly<Record<WorkState, { label: string; tone: AgentStatusTone }>> = {
  working: { label: 'Working', tone: 'working' },
  queued: { label: 'Queued', tone: 'unknown' },
  waiting: { label: 'Needs you', tone: 'attention' },
  paused: { label: 'Paused', tone: 'unknown' },
  quiet: { label: 'No recent update', tone: 'unknown' },
  done: { label: 'Completed', tone: 'done' },
  failed: { label: 'Failed', tone: 'failed' },
  // a check refused it before any work: nothing ran and nothing was charged for
  stopped: { label: 'Not started', tone: 'blocked' },
  skipped: { label: 'Skipped', tone: 'unknown' },
};

export interface WorkRow {
  id: string; plan_id?: string | null; agent_slug?: string | null; description?: string | null; status?: string | null;
  started_at?: string | null; finished_at?: string | null; completed_at?: string | null; updated_at?: string | null; created_at?: string | null;
}
export interface WorkItem { id: string; planId: string | null; title: string; state: WorkState; at: string | null }

const ms = (iso?: string | null) => { const t = Date.parse(iso ?? ''); return Number.isFinite(t) ? t : 0; };
const oneLine = (s: string | null | undefined, max = 120) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).replace(/\s+\S*$/, '')}…` : t;
};

/** null for a status this app does not know: it is left out, never guessed. */
export function workState(row: WorkRow, now: number): WorkState | null {
  if (row.status === 'skipped') return 'skipped';
  switch (taskPhase(row.status)) {
    case 'active': return now - Math.max(ms(row.updated_at), ms(row.started_at), ms(row.created_at)) <= RUNNING_FRESH_MS ? 'working' : 'quiet';
    case 'queued': return 'queued';
    case 'awaiting': return 'waiting';
    case 'checkpoint': return 'paused';
    case 'succeeded': return 'done';
    case 'failed': return 'failed';
    case 'declined': return 'stopped';
    default: return null;
  }
}

/** One specialist's recorded work, newest first. Work that is waiting for its turn is not "latest work". */
export function latestWork(rows: readonly WorkRow[], agent: VisualAgentKey, now: number, limit = 4): WorkItem[] {
  return rows.filter((r) => visualAgentKey(r.agent_slug) === agent).flatMap((r): WorkItem[] => {
    const state = workState(r, now), title = oneLine(r.description);
    if (!state || state === 'queued' || state === 'skipped' || !title) return [];
    const ended = state === 'done' || state === 'failed' || state === 'stopped';
    return [{ id: r.id, planId: r.plan_id ?? null, title, state, at: (ended ? r.finished_at ?? r.completed_at : null) ?? r.updated_at ?? r.started_at ?? r.created_at ?? null }];
  }).sort((a, b) => ms(b.at) - ms(a.at)).slice(0, limit);
}

export interface WaitingLike { id: string; title: string | null; description?: string | null; created_at?: string | null }
/** What is waiting for a decision, the longest wait first, in the request's own words. */
export function waitingItems(approvals: readonly WaitingLike[]): { id: string; title: string }[] {
  return [...approvals].sort((a, b) => ms(a.created_at) - ms(b.created_at)).map((a) => ({ id: a.id, title: oneLine(approvalWords(a.title, a.description ?? null).title) }));
}

// ---------- hand-offs inside one plan ----------

interface HandoffEvent { id: string; event_type: string; created_at: string; metadata: Record<string, unknown> | null }
interface StepLike { id: string; agent_slug?: string | null }

/**
 * The recorded hand-over from one step to the next. The server writes the finished step and who comes next
 * (`task_id`, `next_agent_slug`); a "skipped" event uses the same type and is the opposite of a hand-off.
 */
export function handoffBetween<E extends HandoffEvent>(prev: StepLike, next: StepLike, activity: readonly E[]): E | null {
  const from = visualAgentKey(prev.agent_slug), to = visualAgentKey(next.agent_slug);
  if (from && from === to) return null; // two back-stage names of the same specialist
  return activity.find((a) => {
    const m = a.metadata ?? {};
    if (a.event_type !== 'handoff' || m.skipped_agent) return false;
    if (m.from_task_id === prev.id || m.to_task_id === next.id) return true;
    if (m.task_id !== prev.id) return false;
    return typeof m.next_agent_slug !== 'string' || !to || visualAgentKey(m.next_agent_slug) === to;
  }) ?? null;
}

/** The one line under a plan's conversation. null when there is nothing true to add. */
export function planNow(o: { status: string | null; tasks: readonly WorkRow[]; waiting: readonly { agent: string | null }[]; now: number }): { text: string; tone: AgentStatusTone } | null {
  if (o.waiting.length) {
    const who = o.waiting[0].agent;
    return { tone: 'attention', text: `${who ?? 'This plan'} is waiting for your decision. The work continues only if you approve it.` };
  }
  if ((o.status ?? '') === 'failed' || !o.tasks.length) return null;
  const states = o.tasks.map((t) => workState(t, o.now));
  if (states.includes('working')) return { tone: 'working', text: 'Work is running. Results appear in the Workbench as they arrive.' };
  if (states.includes('quiet')) return { tone: 'unknown', text: 'This plan has not reported for a while. It may have stopped.' };
  if (states.includes('failed') || states.includes('stopped')) return null; // the step says so itself
  if (states.includes('paused')) return { tone: 'unknown', text: 'Paused at a saved point. What was found so far is in the Workbench.' };
  if (states.includes('queued')) return { tone: 'unknown', text: 'The next step has not started yet.' };
  return states.every((s) => s === 'done' || s === 'skipped') ? { tone: 'done', text: 'Every step is complete. Anything it saved is in the Workbench.' } : null;
}
