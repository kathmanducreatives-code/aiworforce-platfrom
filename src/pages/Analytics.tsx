// ANALYTICS: how the market, the pipeline and the AI workforce are doing, from the workspace's own records.
// Reading only. Opening or refreshing it starts no scan, no search and no model call (hooks/useAnalytics.ts).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw } from 'lucide-react';
import '@/components/signals/radar/radar.css';
import '@/components/dashboard/v2/intelligence.css';
import '@/components/analytics/analytics.css';
import DepartmentHeader from '@/components/layout/department/DepartmentHeader';
import DepartmentTabs from '@/components/layout/department/DepartmentTabs';
import { MarketView, OverviewView, SalesView, UsageView, WorkforceView } from '@/components/analytics/sections';
import RecordsSheet, { type Drill } from '@/components/analytics/RecordsSheet';
import SignalsDrill from '@/components/analytics/SignalsDrill';
import { PUBLIC_AGENT_LIST } from '@/config/agentRegistry';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { ANALYTICS_VIEWS, useAnalytics, type AnalyticsView } from '@/hooks/useAnalytics';
import { periodOf, RANGES, type RangeId } from '@/lib/analytics/analyticsModel';

const TABS: { id: AnalyticsView; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'market', label: 'Market intelligence' }, { id: 'sales', label: 'Sales intelligence' }, { id: 'workforce', label: 'Workforce' }, { id: 'usage', label: 'Usage and costs' },
];
const ABOUT: Record<AnalyticsView, string> = {
  overview: 'How your market, pipeline and AI workforce are doing', market: 'What Lisa found in your market, and how well it is supported',
  sales: 'What Atlas found, and how far each account has come', workforce: 'What your AI workforce did, and how it went', usage: 'What the work has cost, as far as it is recorded',
};
const VIEW = { overview: OverviewView, market: MarketView, sales: SalesView, workforce: WorkforceView, usage: UsageView };

export default function Analytics() {
  const { workspaceId } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const view = ANALYTICS_VIEWS.find((v) => v === params.get('view')) ?? 'overview';
  const range: RangeId = RANGES.find((r) => r.id === params.get('range'))?.id ?? '30d';
  const agent = PUBLIC_AGENT_LIST.find((a) => a.id === params.get('agent'))?.id ?? 'all';
  // The address holds what is shown, so a view can be bookmarked and coming back from a record returns to it.
  const set = (key: string, value: string, usual: string) => setParams((p) => { const n = new URLSearchParams(p); if (value === usual) n.delete(key); else n.set(key, value); return n; }, { replace: true, preventScrollReset: true });
  const setRange = (r: RangeId) => set('range', r, '30d');
  const data = useAnalytics(workspaceId, view);
  // A period changes at midnight, not every minute, so the charts are not rebuilt by the clock.
  const today = new Date(data.now).setHours(23, 59, 59, 999);
  const period = useMemo(() => ({ ...periodOf(range, today) }), [range, today]);
  const [drill, setDrill] = useState<Drill | null>(null);
  const closeDrill = useCallback(() => setDrill(null), []);
  const View = VIEW[view];
  // On a phone the tabs scroll sideways; a view opened from a link brings its own tab into sight.
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => { page.current?.querySelector('[role=tab][aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [view]);

  return (
    <div ref={page} className="ws-page an" data-testid="analytics">
      <DepartmentHeader title="Analytics" description={ABOUT[view]} actions={<div className="an-tools">
        <div role="group" aria-label="Period" className="an-seg">{RANGES.map((r) => <button key={r.id} type="button" aria-pressed={r.id === range} onClick={() => setRange(r.id)}>{r.label}</button>)}</div>
        <button type="button" className="an-icon" aria-label={data.refreshing ? 'Refreshing' : 'Refresh'} title="Read the records again" onClick={data.refresh} disabled={data.refreshing}><RefreshCw aria-hidden data-spin={data.refreshing || undefined} /></button>
      </div>} />
      <DepartmentTabs tabs={TABS} active={view} onChange={(v) => { setDrill(null); set('view', v, 'overview'); }} label="Analytics views" />
      <div className="an-page" role="tabpanel" aria-label={TABS.find((t) => t.id === view)!.label}>
        <View data={data} period={period} workspaceId={workspaceId} onDrill={setDrill} agent={agent} onAgent={(a) => set('agent', a, 'all')} onRange={setRange} />
      </div>
      <RecordsSheet drill={drill?.signals ? null : drill} onClose={closeDrill} />
      <SignalsDrill drill={drill?.signals ? drill : null} onClose={closeDrill} />
    </div>
  );
}
