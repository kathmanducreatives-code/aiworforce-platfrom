import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { planIsFixture, planUsage, usd } from '@/components/signals/radar/radarView';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { useAgents } from '@/hooks/useAgents';
import { useApprovalDecision } from '@/hooks/useApprovalDecision';
import { useMonitoringPlans, type MonitoringPlanRow } from '@/hooks/useMonitoringPlans';
import { fetchPendingProposals } from '@/lib/companyBrain/memoryApi';
import { buildPriorities, CATEGORY_LABEL, type PriorityAgent, type PriorityCategory, type PriorityItem } from '@/lib/dashboard/priorities';
import { formatAgo } from '@/lib/liveIntelligence';
import PriorityInspector from './PriorityInspector';
import type { PremiumDashboardData } from './usePremiumDashboardData';

type Filter = 'all' | PriorityCategory;
const CATEGORIES: PriorityCategory[] = ['decision', 'attention', 'recommended'];
/** The Overview shows the first few; the full pages hold the rest. */
const PER_GROUP = 3;
const PER_FILTER = 8;
const EMPTY: Record<Filter, [string, string]> = {
  all: ['Nothing needs you right now', 'Decisions, problems and recommendations appear here as your team works.'],
  decision: ['No decisions are waiting', 'Work that needs your approval appears here before it runs.'],
  attention: ['No problems recorded', 'Failed, stalled or blocked work appears here.'],
  recommended: ['No recommendations right now', 'They come from Orion’s current brief and what your workspace has recorded.'],
};
const ORDER: Record<Filter, string> = {
  all: 'Paused work first, then problems, then recommendations.', decision: 'Paused work first, by longest wait, then monitoring plans.',
  attention: 'Blocked work first, then the most recent.', recommended: 'Orion’s ranking first, then workspace records.',
};
const FULL: Record<PriorityCategory, [string, string] | null> = { decision: ['Open Awaiting You', '/awaiting-you'], attention: ['Open Workflows', '/workflows'], recommended: null };
const PUBLIC = new Set<string>(['orion', 'atlas', 'lisa', 'lyra']);

/** As stored on the plan; nothing is computed. */
function storedLimit(p: MonitoringPlanRow | undefined): string | null {
  if (!p) return null;
  if (planIsFixture(p)) return 'No charge (test data)';
  const u = planUsage(p);
  if (u.max_credits_per_scan != null) return `Up to ${u.max_credits_per_scan} credits per scan`;
  return u.max_provider_usd_per_scan != null ? `Up to ${usd(u.max_provider_usd_per_scan)} provider cost per scan` : null;
}

/**
 * YOUR PRIORITIES: the way in from the Overview to everything that needs the person. One list in three plain
 * groups (lib/dashboard/priorities.ts). A row only opens its detail; the Awaiting You page stays the full
 * place for decisions. A source that could not be read is named, never shown as "nothing".
 */
export default function YourPriorities({ data, onPlan }: { data: PremiumDashboardData; onPlan: (prompt: string) => void }) {
  const navigate = useNavigate();
  const { agents } = useAgents(data.workspaceId);
  const monitoring = useMonitoringPlans(data.workspaceId);
  const memory = useQuery({
    queryKey: ['brain-memory-pending', data.workspaceId], enabled: !!data.workspaceId,
    queryFn: () => fetchPendingProposals(data.workspaceId as string, 3), staleTime: 30_000,
  });
  const [filter, setFilter] = useState<Filter>('all');
  const [openKey, setOpenKey] = useState<string | null>(null);
  // Decided here a moment ago: hidden at once, before the list is read again.
  const [decided, setDecided] = useState<Set<string>>(new Set());
  const list = useRef<HTMLDivElement>(null);
  const lastKey = useRef<string | null>(null);

  const approvals = useMemo(() => data.approvals.filter((a) => !decided.has(a.id)), [data.approvals, decided]);
  const p = useMemo(() => buildPriorities({
    now: data.now, brain: data.brain, brainReady: data.brainReady || data.brainLoading, funnel: data.funnel, signals: data.signals, workflows: data.workflows, brief: data.brief,
    approvals, plans: data.plans, monitoring: monitoring.plans, monitoringSpend: (id) => storedLimit(monitoring.plans.find((x) => x.id === id)),
    // The recorded agent first; older rows only name it at the start of the title (as on Awaiting You).
    agentOf: (id) => { const a = approvals.find((x) => x.id === id); const r = agents.find((x) => x.id === a?.agent_id); const f = lookupPublicAgent(r?.slug) ?? lookupPublicAgent(r?.name) ?? lookupPublicAgent(a?.title?.split(/[\s:,]/)[0]); return f && PUBLIC.has(f.id) ? f.id as PriorityAgent : null; },
    accounts: data.accounts, signalRecords: data.signalRecords, latestBrief: data.latestBrief?.brief ?? null, memoryPending: memory.data?.total ?? 0,
  }), [data, approvals, monitoring.plans, agents, memory.data]);

  const loading = data.brainLoading || data.leads.isLoading || data.plansLoading || data.approvalsLoading || data.signalFeed.loading;
  const unread = [
    data.approvalsError && 'approvals', data.plansError && 'workflows', data.leads.isError && 'the Lead Library', data.signals === null && 'signals', monitoring.available === false && 'monitoring plans',
  ].filter(Boolean) as string[];
  const unreadText = unread.length > 1 ? `${unread.slice(0, -1).join(', ')} and ${unread[unread.length - 1]}` : unread[0];

  const groups = (filter === 'all' ? CATEGORIES : [filter]).map((c) => {
    const all = p.items.filter((i) => i.category === c);
    return { c, all, shown: all.slice(0, filter === 'all' ? PER_GROUP : PER_FILTER) };
  }).filter((g) => g.all.length > 0);
  const visible = groups.flatMap((g) => g.shown);
  const index = visible.findIndex((i) => i.key === openKey);
  const item = index >= 0 ? visible[index] : null;

  const open = (i: PriorityItem) => { lastKey.current = i.key; decision.clear(); setOpenKey(i.key); };
  const decision = useApprovalDecision((id) => { setDecided((s) => new Set(s).add(id)); setOpenKey(null); data.reloadApprovals(); });
  const rows = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.ex-row') ?? []);
  const onKeys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
    const r = rows(), at = r.indexOf(document.activeElement as HTMLButtonElement); if (at < 0) return;
    e.preventDefault(); r[Math.min(r.length - 1, Math.max(0, at + step))].focus();
  };
  const returnFocus = () => (rows().find((r) => r.dataset.key === lastKey.current) ?? rows()[0] ?? list.current)?.focus();

  const filters: { id: Filter; label: string; n: number }[] = [{ id: 'all', label: 'All priorities', n: p.items.length }, ...CATEGORIES.map((c) => ({ id: c, label: CATEGORY_LABEL[c], n: p.counts[c] }))];
  const full = filter === 'all' ? FULL.decision : FULL[filter];

  return (
    <section className="pd-sec ex" aria-labelledby="pd-prio-title" data-testid="your-priorities">
      <header className="ex-head">
        <div className="min-w-0"><h2 id="pd-prio-title" className="pd-sec__title">Your priorities</h2><p className="ex-sub">What needs your attention, and what to do next.</p></div>
        <div className="ex-filters" role="group" aria-label="Filter priorities">
          {filters.map((f) => <button key={f.id} type="button" aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}{!loading && (f.n > 0 || !unread.length) && <em>{f.n}</em>}</button>)}
        </div>
      </header>

      {!loading && unread.length > 0 && <div className="ex-alert" data-tone="attention" role="status"><b>This list may be incomplete</b><span>{unreadText.charAt(0).toUpperCase() + unreadText.slice(1)} could not be read, so anything waiting there is missing.</span></div>}

      <div className="ex-list" ref={list} tabIndex={-1} onKeyDown={onKeys}>
        {loading ? (
          <div role="status" aria-label="Loading your priorities">{[62, 48, 70, 54].map((w) => <div key={w} className="ex-row ex-row--skel" aria-hidden><i /><span className="ex-skel"><i style={{ width: `${w}%` }} /><i style={{ width: `${w - 20}%` }} /></span></div>)}</div>
        ) : groups.length === 0 ? (
          unread.length
            ? <div className="ex-note"><b>Nothing to show from what could be read</b><span>Reload the page to try again.</span></div>
            : <div className="ex-note"><b>{EMPTY[filter][0]}</b><span>{EMPTY[filter][1]}</span></div>
        ) : groups.map((g) => (
          <div key={g.c} className="ex-group" role="group" aria-label={CATEGORY_LABEL[g.c]}>
            {filter === 'all' && (
              <div className="ex-group__h" data-category={g.c}><i aria-hidden /><h3>{CATEGORY_LABEL[g.c]}</h3><em>{g.all.length}</em>
                {g.all.length > g.shown.length && <button type="button" className="ex-link" onClick={() => setFilter(g.c)}>Show more</button>}
              </div>
            )}
            <ul>{g.shown.map((i) => <li key={i.key}><Row item={i} now={data.now} selected={i.key === openKey} onOpen={() => open(i)} /></li>)}</ul>
            {filter !== 'all' && g.all.length > g.shown.length && <p className="ex-more">{g.all.length - g.shown.length} more. {g.c === 'decision' ? 'Approvals are in Awaiting You, monitoring plans in Signals.' : g.c === 'attention' ? 'Workflows are in Workflows, monitoring in Signals.' : 'They appear as you act on these.'}</p>}
          </div>
        ))}
        {!loading && groups.length > 0 && (
          <footer className="ex-list__foot">
            <span>{ORDER[filter]}</span>
            {p.olderAttention > 0 && filter !== 'decision' && filter !== 'recommended' && <button type="button" className="ex-link" onClick={() => navigate('/workflows')}>{p.olderAttention} older {p.olderAttention === 1 ? 'problem' : 'problems'} in Workflows</button>}
            {(filter === 'all' || filter === 'decision') && monitoring.plans.some((x) => x.status === 'draft') && <button type="button" className="ex-link" data-end onClick={() => navigate('/signals?view=monitoring')}>Monitoring plans<ArrowRight aria-hidden /></button>}
            {full && <button type="button" className="ex-link" data-end onClick={() => navigate(full[1])}>{full[0]}<ArrowRight aria-hidden /></button>}
          </footer>
        )}
      </div>

      <PriorityInspector
        item={item} position={index} total={visible.length} onClose={() => setOpenKey(null)} onReturnFocus={returnFocus}
        onMove={(by) => { const n = visible[index + by]; if (n) open(n); }}
        approval={item?.kind === 'approval' ? data.approvals.find((a) => a.id === item.refId) ?? null : null}
        decision={decision} monitoring={monitoring} workspaceId={data.workspaceId} onNavigate={(r) => navigate(r)} onPrompt={onPlan}
      />
    </section>
  );
}

function Row({ item: i, now, selected, onOpen }: { item: PriorityItem; now: number; selected: boolean; onOpen: () => void }) {
  const agent = i.agent ? lookupPublicAgent(i.agent) : null;
  const ago = i.at ? formatAgo(i.at, now) : null;
  return (
    <button type="button" className="ex-row" data-key={i.key} data-selected={selected || undefined} onClick={onOpen}>
      <span className="ex-row__who">{agent ? <AgentPortrait agentId={agent.id} name={agent.name} size={30} decorative interactive={false} /> : <i aria-hidden />}</span>
      <span className="ex-row__main"><b>{i.title}</b><span>{[agent?.name, i.context].filter(Boolean).join(' · ')}</span></span>
      <span className="ex-row__spend">{i.spend}</span>
      <span className="ex-row__status" data-tone={i.status.tone}>{i.status.label}</span>
      <span className="ex-row__time">{ago && <time dateTime={i.at!} title={i.atLabel ?? undefined}>{ago}</time>}</span>
      <ChevronRight className="ex-row__go" aria-hidden />
    </button>
  );
}
