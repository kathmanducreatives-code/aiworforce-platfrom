import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronDown, Sparkles, X } from 'lucide-react';
import { useRecentActivity } from '@/hooks/useRecentActivity';
import { publishWorkforcePulse } from '@/lib/workforcePulse';
import type { ActivityItem } from '@/lib/activity/activityFeedModel';
import CompanyBrainStrip from '@/components/workforce/CompanyBrainStrip';
import FirstRunHelper from '@/components/dashboard/FirstRunHelper';
import DashboardChecklist from '@/components/dashboard/DashboardChecklist';
import MemoryReviewStrip from '@/components/dashboard/MemoryReviewStrip';
import AskPilotAboutPage from '@/components/help/AskPilotAboutPage';
import { usePremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';
import DashboardHeader from '@/components/dashboard/v2/DashboardHeader';
import DashboardComposer from '@/components/dashboard/v2/DashboardComposer';
import DashboardAurora from '@/components/dashboard/v2/DashboardAurora';
import KpiCards from '@/components/dashboard/v2/KpiCards';
import OrionExecutiveCard from '@/components/dashboard/v2/OrionExecutiveCard';
import { ApprovalsCard, RecommendedActionsCard } from '@/components/dashboard/v2/ActionsAndApprovals';
import WorkforceGrid, { WorkforceDetail } from '@/components/dashboard/v2/WorkforceGrid';
import { ActivityCard, GrowthCard } from '@/components/dashboard/v2/ActivityAndGrowth';
import '@/components/dashboard/v2/premium-dashboard.css';

/** Hidden compatibility ids display as their department (registry PUBLIC_ALIASES). */
const DISPLAY_AGENT: Partial<Record<ActivityItem['agent'], ActivityItem['agent']>> = { pilot: 'orion', mira: 'lyra' };

/**
 * THE DASHBOARD — a business-intelligence command center.
 *
 *   First viewport: A header · F the four agents (large portraits) · B the workforce composer
 *   Below the fold: C KPIs · D ORION · E actions | approvals · G activity | H growth
 *
 * Every section reads the workspace's own records through the hooks the rest of
 * the app uses; nothing is sample data, nothing here starts work on its own.
 */
const Dashboard = () => {
  const data = usePremiumDashboardData();
  const { workspaceId } = data;
  const activityFeed = useRecentActivity(workspaceId, 8);
  const activity = useMemo(
    () => activityFeed.items.map((i) => (DISPLAY_AGENT[i.agent] ? { ...i, agent: DISPLAY_AGENT[i.agent]! } : i)),
    [activityFeed.items],
  );

  // Share the live signal count the command bar reacts to on other pages (workforcePulse.ts).
  const signals24h = data.signals?.last24h ?? 0;
  useEffect(() => {
    if (workspaceId && !data.signalFeed.loading) publishWorkforcePulse({ workspaceId, signals24h });
  }, [workspaceId, data.signalFeed.loading, signals24h]);

  const [draft, setDraft] = useState<{ text: string; nonce: number } | null>(null);
  const plan = (text: string) => {
    setDraft((d) => ({ text, nonce: (d?.nonce ?? 0) + 1 }));
    document.getElementById('pd-composer')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const [briefSignal, setBriefSignal] = useState(0);

  const location = useLocation();
  const navigate = useNavigate();
  const [showFirstRun, setShowFirstRun] = useState<boolean>(Boolean((location.state as { firstRun?: boolean } | null)?.firstRun));
  useEffect(() => {
    if (showFirstRun && location.state) navigate(location.pathname, { replace: true, state: null });
  }, [showFirstRun, location, navigate]);

  return (
    <div className="pd ag-ws ag-emerald-canvas">
      {/* One shared light: a flowing emerald ribbon behind the hero; it fades out before the sections below. */}
      <DashboardAurora />
      <div className="pd__grid" data-tour="dashboard-main">
        {/* ── First viewport: who works for you, and the one place to ask them ── */}
        <DashboardHeader data={data} />

        <WorkforceGrid data={data} />

        <div id="pd-composer"><DashboardComposer data={data} draft={draft} /></div>

        {/* a quiet cue that the business intelligence continues below */}
        <button type="button" className="pd-scroll-cue" onClick={() => document.getElementById('pd-intel')?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })}>
          Business intelligence <ChevronDown size={14} aria-hidden />
        </button>

        {(showFirstRun || (!data.brainLoading && !data.brainReady)) && (
          <div>
            {showFirstRun && (
              <div className="pd-card ag-emerald-glass ag-emerald-glass--elevated flex items-start gap-3 mb-4" role="status">
                <Sparkles className="h-4 w-4 mt-0.5 shrink-0 text-[var(--ag-accent)]" aria-hidden />
                <div className="flex-1 min-w-0">
                  <div className="pd-card-title">Welcome to your AI workforce.</div>
                  <div className="pd-body mt-0.5">Your Company Brain is ready. Orion will walk you through how Agentory works — skip anytime.</div>
                </div>
                <button type="button" onClick={() => setShowFirstRun(false)} aria-label="Dismiss" className="pd-link"><X className="h-4 w-4" /></button>
              </div>
            )}
            <CompanyBrainStrip visible={!data.brainLoading && !data.brainReady} />
          </div>
        )}

        {/* ── Below the fold: business intelligence ── */}
        <div className="pd-section-label" id="pd-intel"><h2 className="pd-eyebrow">Business intelligence</h2></div>

        {/* priority order: what ORION says → what to do → what waits on you → the numbers → who did what */}
        <OrionExecutiveCard data={data} generateSignal={briefSignal} />

        <RecommendedActionsCard data={data} onPlan={plan} onGenerateBrief={() => setBriefSignal((n) => n + 1)} />
        <ApprovalsCard data={data} />

        <KpiCards data={data} />

        <WorkforceDetail data={data} activity={activity} />

        {/* Onboarding helpers keep their own visibility rules (each renders nothing once done or dismissed). */}
        <div className="pd-helpers empty:hidden"><FirstRunHelper /><DashboardChecklist /><MemoryReviewStrip workspaceId={workspaceId} /></div>

        <ActivityCard items={activity} state={activityFeed.state} live={activityFeed.live} onRetry={activityFeed.retry} now={data.now} />
        <GrowthCard data={data} />

        <div className="flex justify-end"><AskPilotAboutPage /></div>
      </div>
    </div>
  );
};

export default Dashboard;
