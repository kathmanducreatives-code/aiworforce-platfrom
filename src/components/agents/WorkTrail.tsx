import type { ReactNode } from 'react';
import { ArrowUpRight, User } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import AgentPortrait from './AgentPortrait';
import { PUBLIC_AGENTS } from '@/config/agentRegistry';
import type { TrailStep } from '@/lib/agentExperience/trail';
import './work-trail.css';

const day = (iso: string | null) => { const d = new Date(iso ?? ''); return iso && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' }) : null; };

/** `by` names a step no specialist took: a source, or the person themself. */
export type TrailRow = TrailStep & { by?: string | null };

/** Who has worked on this record, from stored rows only (lib/agentExperience/trail.ts). */
export default function WorkTrail({ steps, label, children }: { steps: readonly TrailRow[]; label: string; children?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="ag-trail" data-testid="work-trail">
      <ol aria-label={label}>
        {steps.map((s) => {
          const agent = s.agent ? PUBLIC_AGENTS[s.agent] : null;
          return (
            <li key={s.key}>
              {agent ? <AgentPortrait agentId={agent.id} size={28} decorative interactive={false} /> : <i aria-hidden>{s.by === 'You' && <User />}</i>}
              <div>
                <p><b>{agent?.name ?? s.by ?? null}</b> <span>{agent || s.by ? s.what.charAt(0).toLowerCase() + s.what.slice(1) : s.what}</span></p>
                {s.detail && <p className="ag-trail__d">{s.detail}</p>}
              </div>
              {day(s.at) && <time dateTime={s.at!} title={new Date(s.at!).toLocaleString()}>{day(s.at)}</time>}
              {s.route && <button type="button" onClick={() => navigate(s.route!)} aria-label={`Open: ${s.detail ?? s.what}`}>Open <ArrowUpRight aria-hidden /></button>}
            </li>
          );
        })}
      </ol>
      {children}
    </div>
  );
}
