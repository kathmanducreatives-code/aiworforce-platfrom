// A multi-agent mission in chat (pilot-chat `metadata.workforce_mission`, workforce/mission.ts).
// Shows what was understood, each agent's task, its dependencies, status, approval, blocker, spend
// and the evidence it carries. Every figure is the server's derivation from each agent's own records.
// Nothing here approves or runs anything: approvals stay in each agent's own card or page.
// "Resume" sends the resume control, which re-derives the state (completed steps are not repeated).
//
// Intelligence Chat UI-2: drawn with the approved MissionView — steps are grouped into stages by their
// HARD dependencies, so steps that can run in parallel sit side by side; soft dependencies read
// "uses step N when available"; optional steps are dashed. Same contract, same fields, nothing derived
// that the server did not send.
import '@/components/intelligence/intelligence.css';
import { MissionView } from '@/components/intelligence/plans';
import { Status, type Tone } from '@/components/intelligence/primitives';
import type { MissionTask } from '@/components/intelligence/contract';
import { actualText, estimateLine } from './missionEstimate';

interface Task {
  id: string; agent: string; capability: string; title: string; depends_on: string[]; soft_depends_on: string[];
  optional: boolean; status: string; next: string; blocker: string | null;
  spend: { estimated_usd: number | null; actual_usd: number | null; note: string | null };
  handoff: { signal_ids: string[]; account_ids: string[]; lead_ids: string[]; approval: string;
    authority: Array<{ ref: string; level: string }>; provider_requirements: Array<{ provider: string; status: string }> };
}
export interface WorkforceMissionView {
  mission_id: string; status: string; utterance: string; tasks: Task[]; unknowns: string[]; result: string | null;
  /** Server-derived (workforce/mission.ts): priced steps summed, steps that may cost money but have no price. */
  estimate?: { known_usd: number; unpriced_task_ids: string[] };
  understood: Array<{ id: string; objective: string; entity: string; events: string[] }>;
}

const MISSION_STATE: Record<string, { label: string; tone: Tone }> = {
  completed: { label: 'Completed', tone: 'positive' },
  executing: { label: 'Running', tone: 'info' },
  running: { label: 'Running', tone: 'info' },
  awaiting_approval: { label: 'Needs approval', tone: 'attention' },
  blocked: { label: 'Blocked', tone: 'attention' },
  failed: { label: 'Failed', tone: 'negative' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function isWorkforceMission(v: unknown): v is WorkforceMissionView {
  const m = v as WorkforceMissionView | null;
  return !!m && typeof m.mission_id === 'string' && Array.isArray(m.tasks) && Array.isArray(m.understood);
}

/** The server's task, as the MissionView reads it. A pure re-labelling: no value is computed or guessed. */
export function toMissionTasks(mission: WorkforceMissionView): MissionTask[] {
  return mission.tasks.map((t) => {
    const notes: string[] = [];
    if (t.handoff.signal_ids.length > 0 || t.handoff.account_ids.length > 0) {
      const parts = [
        t.handoff.signal_ids.length ? plural(t.handoff.signal_ids.length, 'signal') : null,
        t.handoff.account_ids.length ? plural(t.handoff.account_ids.length, 'account') : null,
      ].filter(Boolean);
      const levels = [...new Set(t.handoff.authority.map((a) => a.level.replace(/_/g, ' ')))];
      notes.push(`Carries ${parts.join(', ')}${levels.length ? ` · evidence: ${levels.join(', ')}` : ''}`);
    }
    if (t.spend.note) notes.push(t.spend.note);
    return {
      id: t.id,
      agent: t.agent as MissionTask['agent'],
      title: t.title,
      depends_on: t.depends_on,
      soft_depends_on: t.soft_depends_on,
      optional: t.optional,
      status: t.status as MissionTask['status'],
      next: t.next,
      blocker: t.blocker,
      approval: t.handoff.approval === 'required' ? 'required' : t.handoff.approval === 'granted' ? 'granted' : 'none',
      spend: { estimated_usd: t.spend.estimated_usd, actual_usd: t.spend.actual_usd },
      result: null,
      notes,
    };
  });
}

export default function WorkforceMissionCard({ mission, onResume }: { mission: WorkforceMissionView; onResume?: () => void }) {
  const est = mission.tasks.reduce((s, t) => s + (t.spend.estimated_usd ?? 0), 0);
  const state = MISSION_STATE[mission.status] ?? { label: mission.status.replace(/_/g, ' '), tone: 'neutral' as Tone };
  const understood = mission.understood
    .map((p) => `${p.objective} ${p.entity}${p.events.length ? ` (${p.events.join(', ')})` : ''}`)
    .join(' → ');
  return (
    <div className="ix-scope mt-4" data-testid="workforce-mission">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <p className="text-[13px] text-[var(--ag-fg-3)]">
          Mission{understood && <> · <span className="text-[var(--ag-fg-2)]">Understood: {understood}</span></>}
        </p>
        <Status tone={state.tone}>{state.label}</Status>
      </div>
      <MissionView estimateLabel={mission.estimate ? estimateLine(mission, est) : undefined} title="Steps" tasks={toMissionTasks(mission)} unknowns={mission.unknowns} />
      <p className="mt-3 text-[length:var(--ag-type-decision)] text-[var(--ag-fg-3)]" data-testid="mission-estimate">{estimateLine(mission, est)} · {actualText(mission.tasks)}. Each paid step waits for its own approval; nothing is published.</p>
      {mission.result && <p className="mt-2 text-[14px] leading-[1.6] text-[var(--ag-fg)]">{mission.result}</p>}
      {onResume && mission.status !== 'completed' && mission.status !== 'cancelled' && (
        <button type="button" className="ix-btn ix-btn--quiet mt-3" onClick={onResume} data-testid="mission-resume">Resume the mission</button>
      )}
    </div>
  );
}
