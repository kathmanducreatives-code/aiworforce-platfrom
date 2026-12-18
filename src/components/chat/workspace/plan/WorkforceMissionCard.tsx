// A multi-agent mission in chat (pilot-chat `metadata.workforce_mission`, workforce/mission.ts).
// Shows what was understood, each agent's task, its dependencies, status, approval, blocker, spend
// and the evidence it carries. Every figure is the server's derivation from each agent's own records.
// Nothing here approves or runs anything: approvals stay in each agent's own card or page.
// "Resume" sends the resume control, which re-derives the state (completed steps are not repeated).
import AgentBadge from './AgentBadge';
import PlanStatusPill from './PlanStatusPill';
import { estimateLine, money } from './missionEstimate';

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

const SLUG: Record<string, string> = { orion: 'pilot', lisa: 'lisa', atlas: 'atlas', lyra: 'lyra' };
const PILL: Record<string, string> = { completed: 'complete', ready: 'planning', waiting: 'planning', planned: 'planning', cancelled: 'stale' };

export function isWorkforceMission(v: unknown): v is WorkforceMissionView {
  const m = v as WorkforceMissionView | null;
  return !!m && typeof m.mission_id === 'string' && Array.isArray(m.tasks) && Array.isArray(m.understood);
}

export default function WorkforceMissionCard({ mission, onResume }: { mission: WorkforceMissionView; onResume?: () => void }) {
  const est = mission.tasks.reduce((s, t) => s + (t.spend.estimated_usd ?? 0), 0);
  const act = mission.tasks.reduce((s, t) => s + (t.spend.actual_usd ?? 0), 0);
  const step = (id: string) => mission.tasks.findIndex((t) => t.id === id) + 1;
  return (
    <div className="mt-2 rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 text-xs" data-testid="workforce-mission">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-foreground">Mission</span>
        <PlanStatusPill status={mission.status === 'completed' ? 'complete' : mission.status} />
      </div>
      <p className="mt-1 text-muted-foreground">
        Understood: {mission.understood.map((p) => `${p.objective} ${p.entity}${p.events.length ? ` (${p.events.join(', ')})` : ''}`).join(' → ')}
      </p>
      <ol className="mt-2 space-y-1.5">
        {mission.tasks.map((t, i) => (
          <li key={t.id} className="rounded-md bg-white/[0.02] px-2 py-1.5" data-testid={`mission-task-${t.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-muted-foreground">{i + 1}.</span>
              <AgentBadge slug={SLUG[t.agent] ?? t.agent} />
              <span className="font-medium">{t.title}{t.optional ? ' (optional)' : ''}</span>
              <PlanStatusPill status={PILL[t.status] ?? t.status} />
              {t.handoff.approval === 'required' && <span className="text-amber-200/80">approval required</span>}
              {t.handoff.approval === 'granted' && <span className="text-emerald-300/80">approved</span>}
            </div>
            <p className="mt-0.5 text-muted-foreground">
              {t.next}
              {t.depends_on.length > 0 && ` · after step ${t.depends_on.map(step).join(', ')}`}
              {t.soft_depends_on.length > 0 && ` · uses step ${t.soft_depends_on.map(step).join(', ')} when available`}
            </p>
            {t.blocker && <p className="text-amber-200/90" role="alert">Blocked: {t.blocker}</p>}
            {(t.handoff.signal_ids.length > 0 || t.handoff.account_ids.length > 0) && (
              <p className="text-muted-foreground">
                Carries {t.handoff.signal_ids.length} signal{t.handoff.signal_ids.length === 1 ? '' : 's'}
                {t.handoff.account_ids.length ? `, ${t.handoff.account_ids.length} account${t.handoff.account_ids.length === 1 ? '' : 's'}` : ''}
                {t.handoff.authority.length ? ` · evidence: ${[...new Set(t.handoff.authority.map((a) => a.level.replace(/_/g, ' ')))].join(', ')}` : ''}
              </p>
            )}
            {(t.spend.estimated_usd !== null || t.spend.actual_usd !== null) && (
              <p className="text-muted-foreground">Spend: estimated {money(t.spend.estimated_usd)} · actual {money(t.spend.actual_usd)}{t.spend.note ? ` · ${t.spend.note}` : ''}</p>
            )}
          </li>
        ))}
      </ol>
      {mission.unknowns.length > 0 && <p className="mt-2 text-muted-foreground">Unknown so far: {mission.unknowns.join(' ')}</p>}
      <p className="mt-2 text-muted-foreground" data-testid="mission-estimate">{estimateLine(mission, est)} · actual {money(act)}. Each paid step waits for its own approval; nothing is published.</p>
      {mission.result && <p className="mt-1">{mission.result}</p>}
      {onResume && mission.status !== 'completed' && mission.status !== 'cancelled' && (
        <button className="mt-2 underline" onClick={onResume} data-testid="mission-resume">Resume the mission</button>
      )}
    </div>
  );
}
