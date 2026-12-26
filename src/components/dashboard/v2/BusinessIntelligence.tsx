import { useCallback, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import { usePriorities } from '@/hooks/usePriorities';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import ActivityTab from './ActivityTab';
import ExecutiveTab from './ExecutiveTab';
import PerformanceTab from './PerformanceTab';
import PrioritiesTab, { type PriorityFilter } from './PrioritiesTab';
import type { PremiumDashboardData } from './usePremiumDashboardData';
import '@/components/signals/radar/radar.css';
import '@/components/signals/dossier/dossier.css';
import './intelligence.css';

type View = 'brief' | 'priorities' | 'performance' | 'activity';
const VIEWS: { id: View; label: string }[] = [
  { id: 'brief', label: 'Executive brief' }, { id: 'priorities', label: 'Priorities' }, { id: 'performance', label: 'Performance' }, { id: 'activity', label: 'Activity' },
];

/**
 * BUSINESS INTELLIGENCE: one surface under the composer, four tabs, one shown at a time. Compact by default;
 * Expand opens the same tab in full, in place. The tab and whether it is open live in the address, so coming
 * back from a record returns to the same view. A visited tab stays mounted: its filter and a running brief survive.
 */
export default function BusinessIntelligence({ data, activity, activityState, live, onRetryActivity, onPlan, onAskOrion }: {
  data: PremiumDashboardData; activity: ActivityItem[]; activityState: 'loading' | 'ready' | 'error'; live: string;
  onRetryActivity: () => void; onPlan: (prompt: string) => void; onAskOrion: () => void;
}) {
  const [params, setParams] = useSearchParams();
  const view = VIEWS.find((v) => v.id === params.get('view'))?.id ?? 'brief';
  const wantsOpen = params.get('open') === '1';
  const priorities = usePriorities(data);
  const [filter, setFilter] = useState<PriorityFilter>('all');
  const [visited, setVisited] = useState<Set<View>>(() => new Set([view]));
  if (!visited.has(view)) setVisited(new Set(visited).add(view));

  // With no brief there is nothing more to open; the choice is kept for the other tabs.
  const canOpen = view !== 'brief' || !!data.latestBrief;
  const open = wantsOpen && canOpen;

  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const from = useRef<number | null>(null);
  const go = useCallback((next: { view?: View; open?: boolean }) => {
    from.current = body.current?.offsetHeight ?? null;
    setParams((p) => {
      const q = new URLSearchParams(p);
      if (next.view) { if (next.view === 'brief') q.delete('view'); else q.set('view', next.view); }
      if (next.open !== undefined) { if (next.open) q.set('open', '1'); else q.delete('open'); }
      return q;
    }, { replace: true, preventScrollReset: true });
  }, [setParams]);

  // One quiet height change; the content under it is already in place, so nothing jumps.
  useLayoutEffect(() => {
    const el = body.current, start = from.current; from.current = null;
    if (!el || start === null) return;
    const end = el.offsetHeight;
    if (!open && root.current && root.current.getBoundingClientRect().top < parseFloat(getComputedStyle(root.current).scrollMarginTop)) root.current.scrollIntoView({ block: 'start' });
    if (Math.abs(end - start) < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    el.animate([{ height: `${start}px`, overflow: 'hidden' }, { height: `${end}px`, overflow: 'hidden' }], { duration: 240, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  }, [view, open]);

  const onKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = VIEWS.findIndex((v) => v.id === view);
    const n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: VIEWS.length - 1 }[e.key];
    if (n === undefined) return;
    e.preventDefault();
    const next = VIEWS[(n + VIEWS.length) % VIEWS.length].id;
    go({ view: next });
    document.getElementById(`bi-tab-${next}`)?.focus();
  };

  const content: Record<View, (active: boolean) => ReactNode> = {
    brief: () => <ExecutiveTab data={data} open={open} waiting={priorities.waiting} onPriorities={() => { setFilter('decision'); go({ view: 'priorities' }); }} />,
    priorities: () => <PrioritiesTab data={data} state={priorities} open={open} filter={filter} onFilter={setFilter} onOpen={(f) => { setFilter(f); go({ open: true }); }} onPlan={onPlan} />,
    performance: () => <PerformanceTab data={data} waiting={priorities.waiting} open={open} onAskOrion={onAskOrion} />,
    activity: () => <ActivityTab items={activity} state={activityState} live={live} now={data.now} open={open} onRetry={onRetryActivity} />,
  };

  return (
    <section id="pd-intel" className="bi" ref={root} aria-labelledby="bi-title" data-open={open || undefined} data-testid="business-intelligence">
      <header className="bi-head">
        <h2 id="bi-title">Business intelligence</h2>
        <div className="bi-tabs" role="tablist" aria-label="Business intelligence" onKeyDown={onKeys}>
          {VIEWS.map((v) => {
            const n = v.id === 'priorities' ? priorities.waiting : null;
            return (
              <button key={v.id} id={`bi-tab-${v.id}`} type="button" role="tab" aria-selected={view === v.id} aria-controls={`bi-panel-${v.id}`} tabIndex={view === v.id ? 0 : -1} onClick={() => go({ view: v.id })}>
                {v.label}{!!n && <em aria-label={`${n} ${n === 1 ? 'decision' : 'decisions'} waiting`}>{n}</em>}
              </button>
            );
          })}
        </div>
        <button type="button" className="bi-expand" aria-expanded={open} aria-controls={`bi-panel-${view}`} disabled={!canOpen} title={canOpen ? undefined : 'Nothing more to show until there is a brief'} onClick={() => go({ open: !open })}>
          {open ? 'Collapse' : 'Expand'}<ChevronDown aria-hidden />
        </button>
      </header>
      <div className="bi-body" ref={body}>
        {VIEWS.filter((v) => visited.has(v.id)).map((v) => (
          <div key={v.id} id={`bi-panel-${v.id}`} className="bi-panel" role="tabpanel" aria-labelledby={`bi-tab-${v.id}`} hidden={view !== v.id} data-view={v.id}>{content[v.id](view === v.id)}</div>
        ))}
      </div>
    </section>
  );
}
