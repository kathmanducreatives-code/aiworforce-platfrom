import { resolveAgent } from '@/lib/agentResolver';
import { PUBLIC_AGENT_ORDER } from '@/config/agentRegistry';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { AgentStatusChip } from '@/components/agents/AgentStatusChip';
import AgentAvatar from './AgentAvatar';
import { useChatAgentStatus } from '../chatAgentStatus';
import '../agent-welcome.css';

/**
 * The team, one face per PUBLIC agent. The one you are with is named, with its live status; choosing another
 * opens a new conversation with it (nothing is sent, and the current conversation stays in the history).
 * Status comes only from records (chatAgentStatus.tsx).
 */
export default function AgentPresenceBar({ activeSlug }: { /** public or legacy slug; null when no single agent is being addressed */ activeSlug: string | null }) {
  const { view, setView, closeWorkbench, workbenchOpen } = useChatWorkspace();
  const statusOf = useChatAgentStatus();
  const active = activeSlug ? resolveAgent(activeSlug).id : null;
  return (
    <nav className="ag-team" aria-label="Your team">
      {PUBLIC_AGENT_ORDER.filter((id) => id !== 'pilot').map((id) => {
        const agent = resolveAgent(id);
        const current = id === active;
        const status = statusOf(id);
        const flagged = !current && (status?.tone === 'working' || status?.tone === 'attention');
        return (
          <Tooltip key={id}>
            <TooltipTrigger asChild>
              <button type="button" className="ag-team__agent" aria-current={current || undefined}
                aria-label={`${agent.name}, ${agent.role}${status ? `, ${status.label}` : ''}`}
                onClick={() => { if (workbenchOpen) closeWorkbench(); setView({ kind: 'agent', slug: id }); }}>
                <AgentAvatar slug={id} size="sm" ring={false} />
                {current && <><b>{agent.name}</b>{/* its own page already says how it is */ status && view.kind !== 'agent' && <AgentStatusChip status={status} />}</>}
                {flagged && <i className="ag-team__dot" data-tone={status!.tone} aria-hidden />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" className="text-[12px]">
              <span className="font-medium text-[var(--ag-fg)]">{agent.name}</span>
              <span className="text-[var(--ag-fg-2)]"> · {agent.role}</span>
              {status && <span className="block mt-0.5 text-[var(--ag-fg-2)]">{status.reason}</span>}
            </TooltipContent>
          </Tooltip>
        );
      })}
    </nav>
  );
}
