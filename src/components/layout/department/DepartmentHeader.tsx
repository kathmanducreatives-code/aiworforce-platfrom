// THE WORKSPACE HEADER: one header for Signals, the Lead Library and Content.
//
//   title      24px, always at the same gutter and top edge (.ws-page)
//   line two   what the page is for, then the agent who runs it: name, live status, and why it is blocked
//   actions    right on desktop, their own row on a phone; built from the shared .ag-btn weights
//
// No breadcrumb: these are top-level pages and the sidebar already names their group. Nested pages carry
// one through shared/PageHeader, which has the same proportions.

import type { ReactNode } from 'react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import '@/styles/workspace-page.css';

/** A top action's box outside this header. Add PRIMARY_ACTION / SECONDARY_ACTION / GHOST_ACTION for its weight. */
export const DEPT_ACTION = 'inline-flex h-[34px] items-center gap-1.5 rounded-lg px-3 text-[13px]';

export interface HeaderAgent { name: string; image?: string | null; role?: string; /** Live status word; null while unknown. */ status?: string | null; /** Why it is blocked, in plain words. */ note?: string | null }

export function AgentLine({ agent }: { agent: HeaderAgent }) {
  return (
    <span className="ws-agent" title={agent.role ? `${agent.name} · ${agent.role}` : agent.name}>
      <AgentPortrait name={agent.name} src={agent.image} size={20} decorative interactive={false} />
      <span><span className="ws-agent__name">{agent.name}</span>{agent.status ? ` · ${agent.status}` : ''}
        {agent.note && <> · <span className="ws-agent__note" data-testid="atlas-block-reason">{agent.note}</span></>}</span>
    </span>
  );
}

interface Props { title: string; description: string; agent?: HeaderAgent; actions?: ReactNode }

export default function DepartmentHeader({ title, description, agent, actions }: Props) {
  return (
    <header className="ws-head">
      <div className="ws-head__text">
        <h1 className="ws-title">{title}</h1>
        <p className="ws-sub"><span>{description}</span>{agent && <AgentLine agent={agent} />}</p>
      </div>
      {actions && <div className="ws-actions">{actions}</div>}
    </header>
  );
}

/** One quiet row of counts. `null` is "not known" and is shown as a dash, never as zero. */
export function HeaderMetrics({ label, items }: { label: string; items: Array<{ label: string; value: number | string | null }> }) {
  return (
    <ul className="ws-metrics" aria-label={label}>
      {items.map((m) => <li key={m.label} className="ws-metric"><span className="ws-metric__v">{m.value ?? '—'}</span><span className="ws-metric__l">{m.label}</span></li>)}
    </ul>
  );
}
