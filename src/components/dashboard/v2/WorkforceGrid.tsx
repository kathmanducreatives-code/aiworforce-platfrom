import { useEffect, useRef, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { PUBLIC_AGENT_LIST, type PublicAgentId } from '@/config/agentRegistry';
import type { AgentVisualState, VisualAgentKey } from '@/lib/agent3d/visualState';
import { agentStatusOf } from '@/lib/agent3d/agentStatus';
import { AgentStatusChip } from '@/components/agents/AgentStatusChip';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import { formatAgo } from '@/lib/liveIntelligence';
import { useChatWorkspace } from '@/contexts/ChatWorkspaceContext';
import { attachCardTilt } from '@/lib/dashboard/cardTilt';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import { useLiveFace } from '@/hooks/useLiveFace';
import { dashboardPortrait } from './dashboardPortraits';
import type { Primary } from './agentPrimary';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { AgentMark } from '@/components/agents/AgentMark';
import { agentExperience, type AgentMark as Mark } from '@/lib/agentExperience/experience';
import type { ComposerAgentChoice } from '@/lib/chat/composerDraft';
import { useEntryAgent } from '@/hooks/useEntryAgent';

interface Metric { label: string; value: string }

/** Each specialist's two live numbers, from the same sources the dashboard already reads. */
function agentMetrics(data: PremiumDashboardData): (id: PublicAgentId) => Metric[] {
  const outreachDrafts = data.signalFeed.drafts?.length ?? 0;
  const contentDrafts = (data.signalFeed.savedOutputs ?? []).filter((o: { type?: string | null }) => /content|post/i.test(o.type ?? '')).length;

  const metricsFor = (id: PublicAgentId): Metric[] => {
    switch (id) {
      case 'orion': return [
        { label: 'waiting', value: data.approvalsLoading ? '…' : data.approvalsError ? '—' : String(data.approvals.length) },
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
  return metricsFor;
}

/**
 * The AI workforce — the first thing on the page: four large cinematic portraits. Identity — portrait, name, role — comes ONLY
 * from the canonical registry (PUBLIC_AGENT_LIST: Orion, Atlas, Lisa, Lyra), so a
 * card can no longer pair one agent's portrait with another's name. Availability
 * is the live visual state (tasks, approvals, plans), not a count of outputs. A card carries only portrait, name,
 * role, status and one action; the latest activity and live numbers are in WorkforceDetail, below the fold.
 */
export default function WorkforceGrid({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const chat = useChatWorkspace();
  // Cursor depth on the portrait cards: DOM-only pointer tracking, no re-renders (lib/dashboard/cardTilt.ts).
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => (gridRef.current ? attachCardTilt(gridRef.current, '.pd-agent') : undefined), []);
  // Choosing a card addresses the composer below to that specialist: the same choice as its own selector.
  const [chosen, address] = useEntryAgent();
  const choose = (id: PublicAgentId) => address(chosen === id ? 'auto' : id as ComposerAgentChoice);
  const talk = (id: PublicAgentId) => { chat.setView({ kind: 'agent', slug: id }); chat.open(); };

  return (
    <section className="pd-workforce" aria-label="AI workforce">
      <div className="pd-workforce__head">
        <p className="pd-meta">Four specialists sharing one Company Brain</p>
        <button type="button" className="pd-link" onClick={() => navigate('/agents')}>All agents <ArrowRight size={13} aria-hidden /></button>
      </div>
      <div className="pd-workforce__grid" ref={gridRef}>
      {PUBLIC_AGENT_LIST.map((agent) => {
        const state = data.visual[agent.id as VisualAgentKey];
        // One consistent action on every card: talk to this specialist (Workforce Chat, agent chosen, nothing sent).
        const primary: Primary = { label: `Ask ${agent.name}`, chat: true };
        // A supplied soft-3D cut-out (keyed by public id) wins; otherwise the registry's own portrait.
        const cutout = dashboardPortrait(agent.id);
        const experience = agentExperience(agent.id);
        return (
          <AgentCard
            key={agent.id}
            agent={agent}
            state={state}
            live={data.visualFailed ? 'failed' : data.visualReady ? 'ok' : 'loading'}
            cutout={cutout}
            primary={primary}
            onPrimary={() => talk(agent.id)}
            waiting={data.waiting?.[agent.id as VisualAgentKey]?.[0]?.title ?? null}
            covered={chat.mode !== 'closed'}
            mark={experience?.mark(data.agentRecords) ?? null}
            selected={chosen === agent.id}
            onSelect={experience ? () => choose(agent.id) : undefined}
          />
        );
      })}
      </div>
    </section>
  );
}

type PublicAgent = (typeof PUBLIC_AGENT_LIST)[number];

/**
 * One agent card: a pane of smoked glass (`.pd-agent__glass`), the character on it (never under the blur), and
 * the text. The card has no light, reflection or gradient of its own; what shows in it is the app's one
 * background light.
 * With an opaque registry portrait (no alpha) the card keeps the plain cinematic treatment: a solid image
 * cannot show light through it. The glass material applies only to a transparent portrait (`cutout`).
 */
export function AgentCard({ agent, state, live, cutout, primary, onPrimary, covered = false, waiting = null, mark = null, selected = false, onSelect }: {
  agent: PublicAgent;
  state: AgentVisualState | undefined;
  live: 'loading' | 'ok' | 'failed';
  cutout: string | null;
  primary: Primary;
  onPrimary: () => void;
  /** the chat is over the page: the face rests */
  covered?: boolean;
  /** the request it is waiting on, in the request's own words */
  waiting?: string | null;
  mark?: Mark | null;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const status = agentStatusOf(state, live);
  // While it waits for a person, what it waits for matters more than its numbers.
  const fact = (status?.tone === 'attention' ? waiting : null) ?? mark?.text ?? null;
  const src = cutout ?? agent.portrait ?? agent.avatar;
  const face = useRef<HTMLImageElement>(null);
  useLiveFace(face, agent.id, { enabled: !!cutout, tone: status?.tone ?? null, host: '.pd-agent', delay: PUBLIC_AGENT_LIST.indexOf(agent) * 260, gestures: true, paused: covered });
  return (
    <article
      className="pd-agent ag-emerald-glass ag-emerald-glass--interactive"
      data-material={cutout ? 'glass' : undefined}
      data-agent={agent.id}
      data-selected={selected || undefined}
      data-marked={mark || fact ? true : undefined}
      aria-label={`${agent.name}, ${agent.title}`}
      style={cutout ? ({ '--pd-portrait': `url("${cutout}")` } as CSSProperties) : undefined}
    >
      <div className="pd-agent__glass ag-smoked--card" aria-hidden />
      <div className="pd-agent__portrait" aria-hidden>
        {/* sync: with async decoding Safari's first paint can leave some portraits blank */}
        <img src={src} ref={face} alt="" decoding="sync" />
      </div>
      <div className="pd-agent__status">
        {status
          ? <AgentStatusChip status={status} />
          : <span className="pd-skel" style={{ width: 60, height: 22 }} aria-hidden />}
      </div>
      {mark && <AgentMark mark={mark} className="pd-agent__mark" />}
      {/* the whole card chooses; the one text action below sits above it and opens the chat */}
      {onSelect && <button type="button" className="pd-agent__select" aria-pressed={selected} aria-label={`Direct requests to ${agent.name}`} onClick={onSelect} />}
      <div className="pd-agent__body">
        <div className="min-w-0">
          <h3 className="pd-agent__name">{agent.name}</h3>
          <div className="pd-agent__line">
            <p className="pd-agent__role">{agent.title}</p>
            {fact && <p className="pd-agent__fact" title={fact === waiting ? fact : undefined} data-waiting={fact === waiting || undefined}>{fact}</p>}
          </div>
        </div>
        <button type="button" className="pd-agent__action" onClick={onPrimary}>
          {primary.label}<ArrowRight size={14} aria-hidden />
        </button>
      </div>
    </article>
  );
}

/**
 * Below the fold: what each specialist did last and its two live numbers — the detail the hero cards
 * no longer carry. Same data, same sources (activity feed, approvals, brief, funnel, signals, drafts).
 */
export function WorkforceDetail({ data, activity }: { data: PremiumDashboardData; activity: ActivityItem[] }) {
  const navigate = useNavigate();
  const metricsFor = agentMetrics(data);
  return (
    <section className="pd-card ag-emerald-glass pd-crew" aria-label="Workforce today">
      <div className="pd-card__head">
        <div><h2 className="pd-card-title">Workforce today</h2><p className="pd-meta">Latest work and live numbers for each specialist</p></div>
        <button type="button" className="pd-link" onClick={() => navigate('/agents')}>All agents <ArrowRight size={13} aria-hidden /></button>
      </div>
      <ul className="pd-crew__list">
        {PUBLIC_AGENT_LIST.map((agent) => {
          const recent = activity.find((a) => a.agent === agent.id);
          const metrics = metricsFor(agent.id);
          return (
            <li key={agent.id} className="pd-crew__row">
              <AgentPortrait agentId={agent.id} name={agent.name} size={32} className="pd-crew__avatar" decorative interactive={false} />
              <div className="pd-crew__who"><b>{agent.name}</b><span className="pd-meta">{agent.title}</span></div>
              <p className="pd-crew__recent" title={recent ? `${recent.action}${recent.detail ? ` — ${recent.detail}` : ''}` : undefined}>
                {recent ? <>{recent.action}{recent.detail ? ` — ${recent.detail}` : ''} <span className="pd-meta">· {formatAgo(recent.at, data.now)}</span></> : <span className="pd-meta">No recent activity recorded.</span>}
              </p>
              {metrics.length > 0
                ? <dl className="pd-crew__metrics">{metrics.map((m) => <div key={m.label}><dt>{m.label}</dt><dd className="pd-num">{m.value}</dd></div>)}</dl>
                : <span className="pd-meta pd-crew__metrics">No data yet</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
