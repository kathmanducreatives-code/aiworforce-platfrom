import type { CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, MessageCircle } from 'lucide-react';
import { PUBLIC_AGENT_LIST, type PublicAgentId } from '@/config/agentRegistry';
import { statusWordOf, type VisualAgentKey } from '@/lib/agent3d/visualState';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { formatAgo } from '@/lib/liveIntelligence';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import type { PremiumDashboardData } from './usePremiumDashboardData';

const BASE_TONE: Record<string, string> = { working: 'info', thinking: 'info', awaiting: 'attention', blocked: 'danger', idle: 'neutral' };

interface Metric { label: string; value: string }
interface Primary { label: string; route?: string; chat?: boolean }

/**
 * F. The AI workforce, compact. Identity — portrait, name, role — comes ONLY
 * from the canonical registry (PUBLIC_AGENT_LIST: Orion, Atlas, Lisa, Lyra), so a
 * card can no longer pair one agent's portrait with another's name. Availability
 * is the live visual state (tasks, approvals, plans), not a count of outputs.
 */
export default function WorkforceGrid({ data, activity }: { data: PremiumDashboardData; activity: ActivityItem[] }) {
  const navigate = useNavigate();
  const chat = useChatWorkspace();
  const outreachDrafts = data.signalFeed.drafts?.length ?? 0;
  const contentDrafts = (data.signalFeed.savedOutputs ?? []).filter((o: { type?: string | null }) => /content|post/i.test(o.type ?? '')).length;

  const metricsFor = (id: PublicAgentId): Metric[] => {
    switch (id) {
      case 'orion': return [
        { label: 'waiting', value: data.approvalsLoading ? '…' : String(data.approvals.length) },
        { label: 'brief', value: data.latestBrief ? (data.brief === 'current' ? 'Current' : 'Outdated') : 'No' },
      ];
      case 'atlas': return data.funnel ? [
        { label: 'qualified', value: String(data.funnel.qualified) },
        { label: 'found', value: String(data.funnel.discovered) },
      ] : [];
      case 'lisa': return data.signals ? [
        { label: 'in 24h', value: String(data.signals.last24h) },
        { label: 'verified', value: String(data.signals.verified) },
      ] : [];
      case 'lyra': return [
        { label: 'outreach', value: String(outreachDrafts) },
        { label: 'content', value: String(contentDrafts) },
      ];
      default: return [];
    }
  };
  const primaryFor = (id: PublicAgentId): Primary => {
    switch (id) {
      case 'orion': return { label: 'Ask Orion', chat: true };
      case 'atlas': return { label: 'Lead Library', route: '/leads' };
      case 'lisa': return { label: 'Signals', route: '/signals' };
      case 'lyra': return { label: 'Content', route: '/content' };
      default: return { label: 'Open', route: '/agents' };
    }
  };
  const talk = (id: PublicAgentId) => { chat.setView({ kind: 'agent', slug: id }); chat.open(); };

  return (
    <>
      <div className="pd-card__head pd-full" style={{ marginBottom: -4 }}>
        <div><h2 className="pd-card-title">AI workforce</h2><p className="pd-meta">Four specialists sharing one Company Brain</p></div>
        <button type="button" className="pd-link" onClick={() => navigate('/agents')}>All agents <ArrowRight size={13} aria-hidden /></button>
      </div>
      {PUBLIC_AGENT_LIST.map((agent) => {
        const state = data.visual[agent.id as VisualAgentKey];
        const base = state?.base ?? 'idle';
        const recent = activity.find((a) => a.agent === agent.id);
        const metrics = metricsFor(agent.id);
        const primary = primaryFor(agent.id);
        return (
          <article key={agent.id} className="pd-agent ag-emerald-glass ag-emerald-glass--portrait ag-emerald-glass--interactive pd-span-agent" style={{ '--agent-accent': agent.accentHex } as CSSProperties} aria-label={`${agent.name}, ${agent.title}`}>
            <div className="pd-agent__top">
              <div className="pd-agent__portrait">
                <img src={agent.portrait ?? agent.avatar} alt="" loading="lazy" decoding="async" style={agent.imageCrop?.objectPosition ? { objectPosition: agent.imageCrop.objectPosition } : undefined} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="pd-agent__name">
                  <h3 className="pd-card-title truncate">{agent.name}</h3>
                  {data.visualReady
                    ? <span className="pd-chip" data-tone={BASE_TONE[base] ?? 'neutral'} title={state?.reason}><i aria-hidden />{statusWordOf(state)}</span>
                    : <span className="pd-skel" style={{ width: 52, height: 18 }} aria-hidden />}
                </div>
                <p className="pd-meta mt-0.5 truncate">{agent.title}</p>
                <p className="pd-agent__recent" title={recent ? `${recent.action}${recent.detail ? ` — ${recent.detail}` : ''}` : undefined}>
                  {recent ? <>{recent.action}{recent.detail ? ` — ${recent.detail}` : ''} · {formatAgo(recent.at, data.now)}</> : 'No recent activity recorded.'}
                </p>
              </div>
            </div>
            <div className="pd-agent__foot">
              {metrics.length > 0
                ? <dl className="pd-agent__metrics">{metrics.map((m) => <div key={m.label}><dt className="sr-only">{m.label}</dt><dd><b className="pd-num">{m.value}</b> <span>{m.label}</span></dd></div>)}</dl>
                : <span className="pd-meta">No data yet</span>}
              <button type="button" className="pd-link shrink-0" onClick={() => (primary.chat ? talk(agent.id) : navigate(primary.route!))}>
                {primary.chat && <MessageCircle size={13} aria-hidden />}{primary.label}{!primary.chat && <ArrowRight size={13} aria-hidden />}
              </button>
            </div>
          </article>
        );
      })}
    </>
  );
}
