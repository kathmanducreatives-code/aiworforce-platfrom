import { useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, ArrowRight } from 'lucide-react';
import type { PublicAgentId } from '@/config/agentRegistry';
import { profileCopyOf } from '@/config/agentProfiles';
import type { AgentExperience, Starter } from '@/lib/agentExperience/experience';
import { toSavedBrainView } from '@/lib/companyBrainView';
import { resolveAgent } from '@/lib/agentResolver';
import { prepareChatDraft } from '@/lib/chatDraft';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useAgentRecords } from '@/hooks/useAgentRecords';
import { useIsMobile } from '@/hooks/use-mobile';
import { useLiveFace } from '@/hooks/useLiveFace';
import { useAllPlans } from '@/hooks/usePlans';
import { useRelativeTime } from '@/hooks/useRelativeTime';
import { useUserConversations } from '@/hooks/useUserConversations';
import { AgentStatusChip } from '@/components/agents/AgentStatusChip';
import { dashboardPortrait } from '@/components/dashboard/v2/dashboardPortraits';
import { useAgentWork } from '@/hooks/useAgentWork';
import { WORK_WORD, type WorkItem } from '@/lib/agentExperience/work';
import { useChatAgentStatus, useChatAgentWaiting } from './chatAgentStatus';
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
  const waiting = useChatAgentWaiting()(agent.id);
  const work = useAgentWork(workspaceId, agent.id, status?.tone ?? null);
  const running = work?.find((w) => w.state === 'working');
  const past = work?.filter((w) => w !== running) ?? [];
  const { data: brainRow, loading: brainLoading, error: brainError } = useCompanyBrain();
  const records = useAgentRecords(agent.id);
  const { conversations } = useUserConversations();
  const { plans } = useAllPlans(workspaceId, 50);

  const face = useRef<HTMLImageElement>(null);
  const art = dashboardPortrait(agent.id as PublicAgentId);
  const live = useLiveFace(face, agent.id, { enabled: !!art, tone: status?.tone ?? null, host: '.ag-welcome__figure', gestures: true });

  const brain = useMemo(() => (brainRow?.profile ? toSavedBrainView(brainRow.profile as Record<string, unknown>).brain : null), [brainRow?.profile]);
  const facts = experience.context(brain);
  const brainUnknown = brainLoading || (!!brainError && !brainRow);

  const recent = useMemo(() => {
    const named = new RegExp(`@${agent.name}\\b`, 'i');
    return [
      // general chats are Orion's, as the conversation list says
      ...conversations.filter((c) => resolveAgent(c.agent_slug).id === agent.id)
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

        {(waiting.length > 0 || status?.tone === 'attention') && (
          <p className="ag-welcome__note" data-tone="attention"><span>{waiting.length ? <><span>Waiting for your decision</span> <b>{waiting[0].title}</b>{waiting.length > 1 && ` and ${waiting.length - 1} more`}</> : status?.reason}</span>
            <button type="button" onClick={() => leave('/awaiting-you')}>Review <ArrowRight size={13} aria-hidden /></button></p>
        )}
        {status?.tone === 'blocked' && (
          <p className="ag-welcome__note" data-tone="attention"><span>{status.reason}</span>
            <button type="button" onClick={() => leave('/company-brain')}>Complete it <ArrowRight size={13} aria-hidden /></button></p>
        )}
        {running && (
          <p className="ag-welcome__note"><span><span>Working on</span> <b>{running.title}</b></span>
            {running.planId && <button type="button" onClick={() => setView({ kind: 'conversation', planId: running.planId! })}>Follow <ArrowRight size={13} aria-hidden /></button>}</p>
        )}
        {!brainUnknown && (
          <p className="ag-welcome__note">
            {facts.length ? <span><span>Working from your Company Brain</span> <b>{facts.join(' · ')}</b></span> : <span>{experience.missingContext}</span>}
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

        {past.length > 0 && (
          <section className="ag-welcome__recent ag-welcome__work" aria-label={`${agent.name}’s latest work`}>
            <h3>Latest work</h3>
            <ul>{past.map((w) => <WorkLine key={w.id} item={w} onOpen={w.planId ? () => setView({ kind: 'conversation', planId: w.planId! }) : undefined} />)}</ul>
          </section>
        )}
        {work === null && <p className="ag-welcome__never">{agent.name}’s latest work could not be loaded.</p>}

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

/** One recorded task: what it was, how it ended or stands, and when. It opens the plan it belongs to. */
function WorkLine({ item, onOpen }: { item: WorkItem; onOpen?: () => void }) {
  const rel = useRelativeTime(item.at ?? ''), word = WORK_WORD[item.state];
  return (
    <li><button type="button" onClick={onOpen} disabled={!onOpen}>
      <span>{item.title}</span><AgentStatusChip status={{ ...word, reason: word.label }} />{item.at && <time dateTime={item.at}>{rel}</time>}
    </button></li>
  );
}

function RecentRow({ title, at, onOpen }: { title: string; at: string; onOpen: () => void }) {
  const rel = useRelativeTime(at);
  return <li><button type="button" onClick={onOpen}><span>{title}</span><time dateTime={at}>{rel}</time></button></li>;
}
