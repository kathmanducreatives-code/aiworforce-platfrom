import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PUBLIC_AGENT_LIST } from '@/config/agentRegistry';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { useLiveFace } from '@/hooks/useLiveFace';
import { agentStatusOf, type AgentStatus } from '@/lib/agent3d/agentStatus';
import type { VisualAgentKey } from '@/lib/agent3d/visualState';
import { shortDate } from '@/lib/dashboard/priorities';
import { teamLine } from '@/lib/dashboard/teamLine';
import { dashboardPortrait } from './dashboardPortraits';
import type { PremiumDashboardData } from './usePremiumDashboardData';

type PublicAgent = (typeof PUBLIC_AGENT_LIST)[number];

/**
 * THE TEAM, in one slim row: a living face, the live status and one line of real work each. Identity comes only
 * from the registry; the status rests on live work, never on counts. A click opens the chat with that agent and
 * sends nothing.
 */
export default function TeamStrip({ data }: { data: PremiumDashboardData }) {
  const chat = useChatWorkspace();
  const navigate = useNavigate();
  const live = data.visualFailed ? 'failed' : data.visualReady ? 'ok' : 'loading';
  const content = (data.signalFeed.savedOutputs ?? []).filter((o: { type?: string | null }) => /content|post/i.test(o.type ?? '')).length;
  const facts = {
    briefDate: shortDate(data.latestBrief?.brief.generated_at), briefsRead: !data.briefs.isError,
    funnel: data.funnel, signals: data.signals, drafts: data.signalFeed.error ? null : (data.signalFeed.drafts?.length ?? 0) + content,
  };
  const waiting: Partial<Record<string, boolean>> = { orion: data.briefs.isLoading, atlas: data.leads.isLoading, lisa: data.signalFeed.loading, lyra: data.signalFeed.loading };
  return (
    <section className="desk-team" aria-label="AI workforce">
      {PUBLIC_AGENT_LIST.map((agent) => {
        const status = agentStatusOf(data.visual[agent.id as VisualAgentKey], live);
        return (
          <Mate key={agent.id} agent={agent} status={status} line={waiting[agent.id] || !status ? null : teamLine(agent.id, status, facts)}
            onOpen={() => { chat.setView({ kind: 'agent', slug: agent.id }); chat.open(); }} />
        );
      })}
      <button type="button" className="desk-team__all" onClick={() => navigate('/agents')} aria-label="All agents"><ArrowRight aria-hidden /></button>
    </section>
  );
}

function Mate({ agent, status, line, onOpen }: { agent: PublicAgent; status: AgentStatus | null; line: string | null; onOpen: () => void }) {
  const cutout = dashboardPortrait(agent.id);
  const face = useRef<HTMLImageElement>(null);
  useLiveFace(face, agent.id, { enabled: !!cutout, tone: status?.tone ?? null, host: '.desk-mate', delay: PUBLIC_AGENT_LIST.indexOf(agent) * 260 });
  return (
    <button type="button" className="desk-mate" data-agent={agent.id} onClick={onOpen} title={status?.reason} aria-label={`Ask ${agent.name}, ${agent.title}. ${status?.label ?? 'Reading status'}. ${line ?? ''}`}>
      <span className="desk-mate__face" data-agent-tone={cutout ? agent.id : undefined} aria-hidden><img src={cutout ?? agent.portrait ?? agent.avatar} ref={face} alt="" decoding="sync" /></span>
      <span className="desk-mate__text" aria-hidden>
        <span className="desk-mate__name"><b>{agent.name}</b>{status && <span className="desk-mate__status" data-tone={status.tone}>{status.label}</span>}</span>
        {line === null ? <i className="bi-skelbar" /> : <span className="desk-mate__line">{line}</span>}
      </span>
    </button>
  );
}
