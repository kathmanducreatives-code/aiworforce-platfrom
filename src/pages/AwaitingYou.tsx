// AWAITING YOU: what the workforce prepared and may not do without a yes. Nothing leaves this list on a failed read.
import { useState } from 'react';
import { toast } from 'sonner';
import AgentPortrait from '@/components/agents/AgentPortrait';
import DepartmentHeader from '@/components/layout/department/DepartmentHeader';
import AskPilotAboutPage from '@/components/help/AskPilotAboutPage';
import InfoHint from '@/components/help/InfoHint';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useAgents } from '@/hooks/useAgents';
import { useApprovals } from '@/hooks/useApprovals';
import { decideApproval, type DBApproval } from '@/lib/orchestration';

const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); };

export default function AwaitingYou() {
  const { workspaceId, loading: wsLoading } = useWorkspace();
  const { approvals, loading, error, reload } = useApprovals(workspaceId);
  const { agents } = useAgents(workspaceId);
  // The recorded agent first; older rows only name it at the start of the title. An unknown one is left out.
  const agentOf = (a: DBApproval) => { const r = agents.find((x) => x.id === a.agent_id); return lookupPublicAgent(r?.slug) ?? lookupPublicAgent(r?.name) ?? lookupPublicAgent(a.title.split(/[\s:,]/)[0]); };
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());

  const decide = async (id: string, action: 'approve' | 'reject') => {
    setPendingIds((p) => new Set(p).add(id));
    try {
      await decideApproval(id, action);
      toast(action === 'approve' ? 'Approved' : 'Rejected', {
        description: action === 'approve' ? 'Your AI workforce will act on it.' : 'The draft has been halted.',
      });
    } catch (e) {
      toast.error('Your decision was not saved', { description: e instanceof Error ? e.message : 'Try again.' });
      setPendingIds((p) => { const n = new Set(p); n.delete(id); return n; });
    }
  };

  const isReady = !wsLoading && !loading;
  const visible = approvals.filter((a) => !pendingIds.has(a.id));

  return (
    <div className="ws-page pb-24">
      <DepartmentHeader title="Awaiting You" description="Drafts and actions that need your decision. Nothing is sent without it." actions={<><InfoHint topic="awaiting_you" size="sm" /><AskPilotAboutPage /></>} />
      <div data-tour="awaiting-queue" className="mt-6 max-w-[880px]">
        {error && (
          <div role="alert" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-white/[0.1] px-4 py-3 text-sm text-foreground">
            <span>{visible.length ? 'This list could not be refreshed, so it may be out of date.' : 'Approvals did not load. There may be decisions waiting.'}</span>
            <button type="button" onClick={reload} className="ag-btn ag-btn-secondary h-9 rounded-lg px-3 text-[13px]">Try again</button>
          </div>
        )}
        {!isReady && !visible.length && <p className="py-6 text-sm text-[var(--ag-fg-3)]" role="status">Loading approvals…</p>}
        {isReady && !error && visible.length === 0 && (
          <div className="py-10"><p className="text-[15px] font-medium text-foreground">Nothing is waiting for you</p><p className="mt-1 text-sm text-[var(--ag-fg-3)]">Drafts and risky actions appear here before anything happens.</p></div>
        )}
        {visible.length > 0 && (
          <>
            <p className="pb-2 text-[13px] text-[var(--ag-fg-3)]">{visible.length} waiting</p>
            <ul className="border-t border-[var(--ag-hairline)]">
              {visible.map((item) => {
                const agent = agentOf(item);
                return (
                  <li key={item.id} className="flex flex-col gap-3 border-b border-[var(--ag-hairline)] py-4 sm:flex-row sm:items-center sm:gap-6">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {agent && <AgentPortrait agentId={agent.id} name={agent.name} size={32} decorative interactive={false} />}
                      <div className="min-w-0">
                        <p className="text-[14.5px] font-medium leading-snug text-foreground [overflow-wrap:anywhere]">{item.title}</p>
                        {item.description && item.description !== item.title && <p className="mt-1 text-sm leading-relaxed text-[var(--ag-fg-2)] [overflow-wrap:anywhere]">{item.description}</p>}
                        {when(item.created_at) && <p className="mt-1 text-[13px] text-[var(--ag-fg-3)]">{when(item.created_at)}</p>}
                      </div>
                    </div>
                    <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
                      <button type="button" onClick={() => decide(item.id, 'reject')} aria-label={`Reject: ${item.title}`} className="ag-btn ag-btn-secondary h-11 rounded-lg px-4 text-[13.5px] sm:h-9">Reject</button>
                      <button type="button" onClick={() => decide(item.id, 'approve')} aria-label={`Approve: ${item.title}`} className="ag-btn ag-btn-primary h-11 rounded-lg px-4 text-[13.5px] sm:h-9">Approve</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
