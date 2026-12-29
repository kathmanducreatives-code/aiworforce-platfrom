import { useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import type { PublicAgentId } from '@/config/agentRegistry';
import { profileCopyOf } from '@/config/agentProfiles';
import type { AgentExperience, Starter } from '@/lib/agentExperience/experience';
import { deriveLeadDecisionState, countByKey } from '@/lib/leadLibrary/leadDecisionState';
import { toSavedBrainView } from '@/lib/companyBrainView';
import { resolveAgent } from '@/lib/agentResolver';
import { prepareChatDraft } from '@/lib/chatDraft';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useLeadLibrary } from '@/hooks/leadLibrary/useLeadLibrary';
import { useIsMobile } from '@/hooks/use-mobile';
import { useLiveFace } from '@/hooks/useLiveFace';
import { useAllPlans } from '@/hooks/usePlans';
import { useRelativeTime } from '@/hooks/useRelativeTime';
import { useUserConversations } from '@/hooks/useUserConversations';
import { AgentStatusChip } from '@/components/agents/AgentStatusChip';
import { dashboardPortrait } from '@/components/dashboard/v2/dashboardPortraits';
import { useChatAgentStatus } from './chatAgentStatus';
import './agent-welcome.css';

/**
 * A new conversation with one specialist: who it is, what it works from, where to start, and what you already
 * discussed. Every word comes from the shared registry and the workspace's own records. Opening it reads;
 * choosing a starter fills the composer; only Send does anything.
 */
export default function AgentWelcome({ slug, experience }: { slug: string; experience: AgentExperience }) {
  const agent = resolveAgent(slug);
  const navigate = useNavigate();
  const { workspaceId } = useWorkspace();
  const { setView, close, historyOpen } = useChatWorkspace();
  const listed = !useIsMobile() && historyOpen; // the conversation list is already beside this page
  const status = useChatAgentStatus()(agent.id);
  const { data: brainRow, loading: brainLoading, error: brainError } = useCompanyBrain();
  const leads = useLeadLibrary();
  const { conversations } = useUserConversations();
  const { plans } = useAllPlans(workspaceId, 50);

  const face = useRef<HTMLImageElement>(null);
  const art = dashboardPortrait(agent.id as PublicAgentId);
  const live = useLiveFace(face, agent.id, { enabled: !!art, tone: status?.tone ?? null, host: '.ag-welcome__figure', gestures: true });

  const brain = useMemo(() => (brainRow?.profile ? toSavedBrainView(brainRow.profile as Record<string, unknown>).brain : null), [brainRow?.profile]);
  const records = useMemo(() => {
    if (!leads.data) return { found: null, qualified: null };
    const states = leads.data.map(deriveLeadDecisionState);
    return { found: countByKey(states, 'all'), qualified: countByKey(states, 'qualified') };
  }, [leads.data]);
  const facts = experience.context(brain);
  const brainUnknown = brainLoading || (!!brainError && !brainRow);

  const recent = useMemo(() => {
    const named = new RegExp(`@${agent.name}\\b`, 'i');
    return [
      ...conversations.filter((c) => resolveAgent(c.agent_slug).id === agent.id && c.agent_slug !== 'pilot')
        .map((c) => ({ key: c.id, title: c.title?.trim() || 'New chat', at: c.updated_at, open: () => setView({ kind: 'chat', conversationId: c.id, agentSlug: c.agent_slug }) })),
      ...plans.filter((p) => named.test(p.user_instruction ?? ''))
        .map((p) => ({ key: p.id, title: p.user_instruction ?? '', at: p.created_at ?? '', open: () => setView({ kind: 'conversation', planId: p.id }) })),
    ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
  }, [conversations, plans, agent.id, agent.name, setView]);

  const pick = (s: Starter) => { prepareChatDraft(s.prompt); live.current?.nod(); };
  const leave = (path: string) => { close(); navigate(path); };
  const never = profileCopyOf(agent.id)?.never ?? [];

  return (
    <div className="ag-chat-scroll flex-1 overflow-y-auto">
      <div className="ag-welcome" data-agent={agent.id}>
        <header className="ag-welcome__head">
          {art && <div className="ag-welcome__figure" aria-hidden><img ref={face} src={art} alt="" decoding="async" /></div>}
          <div className="ag-welcome__intro">
            <h2>{agent.name}</h2>
            <p className="ag-welcome__role">{agent.role}{status && <><span aria-hidden> · </span><AgentStatusChip status={status} /></>}</p>
            <p className="ag-welcome__line">{experience.invitation}</p>
          </div>
        </header>

        {status?.tone === 'attention' && (
          <p className="ag-welcome__note" data-tone="attention">{status.reason}
            <button type="button" onClick={() => leave('/awaiting-you')}>Review <ArrowRight size={13} aria-hidden /></button></p>
        )}
        {!brainUnknown && (
          <p className="ag-welcome__note">
            {facts.length ? <><span>Working from your Company Brain</span><b>{facts.join(' · ')}</b></> : <span>{experience.missingContext}</span>}
            <button type="button" onClick={() => leave('/company-brain')}>{facts.length ? 'Open' : 'Complete it'} <ArrowRight size={13} aria-hidden /></button>
          </p>
        )}

        <ul className="ag-ideas ag-welcome__starters" aria-label={`Start with ${agent.name}`}>
          {experience.starters(brain, records).map((s) => (
            <li key={s.id}>
              <button type="button" className="ag-idea" onClick={() => pick(s)}>
                <span className="ag-welcome__group">{s.group}</span>
                <span className="min-w-0 flex-1"><span className="ag-welcome__title">{s.title}</span><span className="ag-welcome__detail">{s.detail}</span></span>
                <ArrowUpRight size={16} className="ag-idea__arrow shrink-0" aria-hidden />
              </button>
            </li>
          ))}
        </ul>

        {!listed && recent.length > 0 && (
          <section className="ag-welcome__recent" aria-label={`Recent with ${agent.name}`}>
            <h3>Recent with {agent.name}</h3>
            <ul>{recent.map((r) => <RecentRow key={r.key} title={r.title} at={r.at} onOpen={r.open} />)}</ul>
          </section>
        )}

        {never.length > 0 && <p className="ag-welcome__never">{never.map((n) => `Never ${n.charAt(0).toLowerCase()}${n.slice(1)}.`).join(' ')}</p>}
      </div>
    </div>
  );
}

function RecentRow({ title, at, onOpen }: { title: string; at: string; onOpen: () => void }) {
  const rel = useRelativeTime(at);
  return <li><button type="button" onClick={onOpen}><span>{title}</span><time dateTime={at}>{rel}</time></button></li>;
}
