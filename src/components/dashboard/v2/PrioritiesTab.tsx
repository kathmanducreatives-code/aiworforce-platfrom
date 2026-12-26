import { useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { useApprovalDecision } from '@/hooks/useApprovalDecision';
import type { PrioritiesState } from '@/hooks/usePriorities';
import { CATEGORY_LABEL, type PriorityCategory, type PriorityItem } from '@/lib/dashboard/priorities';
import { formatAgo } from '@/lib/liveIntelligence';
import AgentMark from './AgentMark';
import PriorityInspector from './PriorityInspector';
import type { PremiumDashboardData } from './usePremiumDashboardData';

export type PriorityFilter = 'all' | PriorityCategory;
const CATEGORIES: PriorityCategory[] = ['decision', 'attention', 'recommended'];
const COMPACT = 3;
const PER_GROUP = 4;
const NOUN: Record<PriorityCategory, [string, string]> = { decision: ['decision waiting', 'decisions waiting'], attention: ['issue', 'issues'], recommended: ['recommendation', 'recommendations'] };
/** What each group means for the person, so an approval is never mistaken for a suggestion. */
const MEANING: Record<PriorityCategory, string> = { decision: 'Work is paused until you decide', attention: 'Something stopped or is blocked', recommended: 'Optional next steps' };
const EMPTY: Record<PriorityFilter, string> = {
  all: 'Nothing needs you right now.', decision: 'No decisions are waiting.', attention: 'No problems recorded.', recommended: 'No recommendations right now.',
};

/**
 * PRIORITIES: the way in from the Overview to everything that needs the person (lib/dashboard/priorities.ts).
 * Compact: the first three. Open: the grouped list with filters. A row only opens its detail; the Awaiting You
 * page stays the full place for decisions. A source that could not be read is named, never shown as "nothing".
 */
export default function PrioritiesTab({ data, state, open, filter, onFilter, onOpen, onPlan }: {
  data: PremiumDashboardData; state: PrioritiesState; open: boolean; filter: PriorityFilter;
  onFilter: (f: PriorityFilter) => void; onOpen: (f: PriorityFilter) => void; onPlan: (prompt: string) => void;
}) {
  const navigate = useNavigate();
  const { list: p, loading, unread, monitoring } = state;
  const [openKey, setOpenKey] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const lastKey = useRef<string | null>(null);
  const decision = useApprovalDecision((id) => { setOpenKey(null); state.markDecided(id); });

  const unreadText = unread.length > 1 ? `${unread.slice(0, -1).join(', ')} and ${unread[unread.length - 1]}` : unread[0];
  const groups = CATEGORIES.filter((c) => filter === 'all' || filter === c).map((c) => {
    const all = p.items.filter((i) => i.category === c);
    return { c, all, shown: filter === 'all' ? all.slice(0, PER_GROUP) : all };
  }).filter((g) => g.all.length > 0);
  const visible = open ? groups.flatMap((g) => g.shown) : p.items.slice(0, COMPACT);
  const index = visible.findIndex((i) => i.key === openKey);
  const item = index >= 0 ? visible[index] : null;

  const show = (i: PriorityItem) => { lastKey.current = i.key; decision.clear(); setOpenKey(i.key); };
  const rows = () => Array.from(list.current?.querySelectorAll<HTMLButtonElement>('.bi-row') ?? []);
  const onKeys = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!step) return;
    const r = rows(), at = r.indexOf(document.activeElement as HTMLButtonElement); if (at < 0) return;
    e.preventDefault(); r[Math.min(r.length - 1, Math.max(0, at + step))].focus();
  };
  const returnFocus = () => (rows().find((r) => r.dataset.key === lastKey.current) ?? rows()[0] ?? list.current)?.focus();
  const row = (i: PriorityItem) => <li key={i.key}><Row item={i} full={open} now={data.now} selected={i.key === openKey} onOpen={() => show(i)} /></li>;

  return (
    <div className="bi-prio" ref={list} tabIndex={-1} onKeyDown={onKeys} data-testid="your-priorities">
      {!loading && (open ? (
        <div className="bi-filters" role="group" aria-label="Filter priorities">
          {(['all', ...CATEGORIES] as PriorityFilter[]).map((f) => {
            const n = f === 'all' ? p.items.length : p.counts[f];
            return <button key={f} type="button" aria-pressed={filter === f} onClick={() => onFilter(f)}>{f === 'all' ? 'All' : CATEGORY_LABEL[f]}{(n > 0 || !unread.length) && <em>{n}</em>}</button>;
          })}
        </div>
      ) : p.items.length > 0 && (
        <p className="bi-sum">
          {CATEGORIES.filter((c) => p.counts[c] > 0).map((c) => <button key={c} type="button" onClick={() => onOpen(c)} data-category={c}><b>{p.counts[c]}</b> {NOUN[c][p.counts[c] === 1 ? 0 : 1]}</button>)}
        </p>
      ))}
      {!loading && unread.length > 0 && <p className="bi-alert" role="status" data-tone="attention"><b>This list may be incomplete.</b> {unreadText.charAt(0).toUpperCase() + unreadText.slice(1)} could not be read.</p>}

      {loading ? <div className="bi-skel" role="status" aria-label="Loading your priorities"><i style={{ width: '44%' }} /><i style={{ width: '62%' }} /><i style={{ width: '51%' }} /></div>
        : visible.length === 0 ? (!unread.length && <p className="bi-takeaway" data-quiet>{EMPTY[open ? filter : 'all']}</p>)
          : !open ? <ul>{visible.map(row)}</ul>
            : groups.map((g) => (
              <section key={g.c} className="bi-group" aria-label={CATEGORY_LABEL[g.c]}>
                <h3 data-category={g.c}>{CATEGORY_LABEL[g.c]}<span>{MEANING[g.c]}</span>{g.all.length > g.shown.length && <button type="button" className="bi-link" onClick={() => onFilter(g.c)}>Show all {g.all.length}</button>}</h3>
                <ul>{g.shown.map(row)}</ul>
              </section>
            ))}

      {open && !loading && (
        <footer className="bi-foot">
          <span>Decisions are listed by longest wait. Issues list stopped monitoring first, then failed and stalled workflows.{p.olderAttention > 0 ? ` ${p.olderAttention} older ${p.olderAttention === 1 ? 'issue is' : 'issues are'} in Workflows.` : ''}</span>
          <button type="button" className="bi-link" onClick={() => navigate('/awaiting-you')}>Awaiting You<ArrowRight aria-hidden /></button>
          <button type="button" className="bi-link" onClick={() => navigate('/workflows')}>Workflows<ArrowRight aria-hidden /></button>
        </footer>
      )}

      <PriorityInspector
        item={item} position={index} total={visible.length} onClose={() => setOpenKey(null)} onReturnFocus={returnFocus}
        onMove={(by) => { const n = visible[index + by]; if (n) show(n); }}
        approval={item?.kind === 'approval' ? data.approvals.find((a) => a.id === item.refId) ?? null : null}
        decision={decision} monitoring={monitoring} workspaceId={data.workspaceId} onNavigate={(r) => navigate(r)} onPrompt={onPlan}
      />
    </div>
  );
}

function Row({ item: i, full, now, selected, onOpen }: { item: PriorityItem; full: boolean; now: number; selected: boolean; onOpen: () => void }) {
  const name = i.agent ? lookupPublicAgent(i.agent)?.name : null;
  return (
    <button type="button" className="bi-row" data-key={i.key} data-full={full || undefined} data-selected={selected || undefined} onClick={onOpen}>
      <AgentMark agent={i.agent} />
      <span className="bi-row__main"><b>{i.title}</b>{full && <span>{[name, i.context].filter(Boolean).join(' · ')}</span>}</span>
      {full ? <span className="bi-row__spend">{i.spend}</span> : <span className="bi-row__who">{name}</span>}
      <span className="bi-row__status" data-tone={i.status.tone}>{i.status.label}</span>
      <span className="bi-row__time">{i.at && <time dateTime={i.at} title={i.atLabel ?? undefined}>{formatAgo(i.at, now)}</time>}</span>
      <span className="bi-row__go">Review<ChevronRight aria-hidden /></span>
    </button>
  );
}
