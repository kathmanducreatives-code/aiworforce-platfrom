import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useSignalFeed } from '@/hooks/useSignalFeed';
import { useApprovals } from '@/hooks/useApprovals';
import { useAllPlans } from '@/hooks/usePlans';
import { useLeadLibrary } from '@/hooks/leadLibrary/useLeadLibrary';
import { useContentDrafts } from '@/hooks/useContentDrafts';
import { briefRecord, draftRecord, signalRecord, type AgentRecords } from '@/lib/agentExperience/records';
import { useAgentVisualStates } from '@/hooks/useAgentVisualStates';
import { countByKey, deriveLeadDecisionState, matchesCounter } from '@/lib/leadLibrary/leadDecisionState';
import { normalizeCompanyBrain } from '@/lib/normalizeCompanyBrain';
import { fetchBriefHistory } from '@/lib/orion/executiveBrief';
import type { AccountLike, SignalRecordLike } from '@/lib/dashboard/priorities';
import {
  briefState, summarizePlans, summarizeSignals, type LeadFunnel,
} from '@/lib/dashboard/premiumDashboardModel';

/** The signal read's cap (useSignalFeed default) — a full page means "at least this many". */
export const SIGNAL_READ_CAP = 100;
/** How many recent plans the workflow counts are computed from. */
export const PLAN_READ_CAP = 50;

/** Fit (`qualified`) and contact (`buyerVerified`) are separate facts and are shown separately. */
export type DashboardAccount = AccountLike & { qualified: boolean; buyerVerified: boolean };

/**
 * Everything the premium dashboard shows, from the SAME workspace-scoped reads
 * the rest of the app makes (React Query keys are shared with the Lead Library
 * and the ORION panel, so opening those pages reuses the cache). Nothing here
 * writes. A source that could not be read is reported as `null`, never as 0.
 */
export function usePremiumDashboardData() {
  const { workspaceId, workspaces } = useWorkspace();
  const { data: brainRow, loading: brainLoading, error: brainError } = useCompanyBrain();
  const signalFeed = useSignalFeed(workspaceId, SIGNAL_READ_CAP);
  const { approvals, loading: approvalsLoading, error: approvalsError, reload: reloadApprovals } = useApprovals(workspaceId);
  const { plans, loading: plansLoading, error: plansError } = useAllPlans(workspaceId, PLAN_READ_CAP);
  const leads = useLeadLibrary();
  const { states: visual, ready: visualReady, failed: visualFailed, waiting } = useAgentVisualStates(workspaceId);
  const briefs = useQuery({
    queryKey: ['orion-briefs', workspaceId],
    enabled: !!workspaceId,
    queryFn: () => fetchBriefHistory(supabase as never, workspaceId!),
    staleTime: 60_000,
  });

  // A clock for "x min ago" and staleness; re-read every minute.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);

  const brain = useMemo(
    () => (brainRow?.profile ? normalizeCompanyBrain(brainRow.profile as Record<string, unknown>) : null),
    [brainRow?.profile],
  );
  const brainReady = Boolean(brainRow?.onboarding_completed);

  const funnel: LeadFunnel | null = useMemo(() => {
    if (!leads.data) return null;
    const states = leads.data.map(deriveLeadDecisionState);
    return {
      discovered: countByKey(states, 'all'),
      qualified: countByKey(states, 'qualified'),
      buyerReady: countByKey(states, 'buyer_ready'),
      draftReady: countByKey(states, 'draft_ready'),
      contacted: countByKey(states, 'contacted'),
    };
  }, [leads.data]);

  // The accounts behind the funnel's counts, by the same rules, so a recommendation can show its records.
  const accounts: DashboardAccount[] | null = useMemo(() => leads.data?.map((row) => {
    const s = deriveLeadDecisionState(row);
    return {
      id: row.id, name: row.name, detail: [row.industry, row.location].filter(Boolean).join(' · ') || null, at: row.updatedAt ?? null,
      needsBuyer: matchesCounter(s, 'qualified') && !matchesCounter(s, 'buyer_ready'), draftReady: matchesCounter(s, 'draft_ready'),
      qualified: matchesCounter(s, 'qualified'), buyerVerified: matchesCounter(s, 'buyer_ready'),
    };
  }) ?? null, [leads.data]);

  const signalItems = signalFeed.signals;
  const signalRecords: SignalRecordLike[] | null = useMemo(
    () => (signalFeed.error ? null : signalItems.map((s) => ({ id: s.id, title: s.title, company: s.account_name, at: s.created_at, url: s.source_url }))),
    [signalItems, signalFeed.error],
  );
  const signals = useMemo(
    () => (signalFeed.error ? null : summarizeSignals(signalItems.map((s) => ({ created_at: s.created_at, verified: s.show_by_default })), now, SIGNAL_READ_CAP)),
    [signalItems, signalFeed.error, now],
  );
  const workflows = useMemo(() => summarizePlans(plans, now), [plans, now]);
  const latestBrief = briefs.data?.[0] ?? null;
  const brief = briefState(latestBrief?.brief.generated_at, now);
  // What each specialist's card and suggestions draw on (lib/agentExperience): the reads above, and Lyra's drafts.
  const drafts = useContentDrafts(workspaceId);
  const agentRecords: AgentRecords = useMemo(() => ({
    found: funnel?.discovered ?? null, qualified: funnel?.qualified ?? null, buyerReady: funnel?.buyerReady ?? null,
    approvals: approvalsLoading || approvalsError ? null : approvals.length,
    brief: briefRecord(latestBrief?.brief, now),
    signals: signalRecord(signalFeed.loading || signalFeed.error ? null : signalItems.map((s) => ({ created_at: s.created_at, verified: s.show_by_default, title: s.title })), now, SIGNAL_READ_CAP),
    drafts: draftRecord(drafts.data),
  }), [funnel, approvals.length, approvalsLoading, approvalsError, latestBrief, signalItems, signalFeed.loading, signalFeed.error, drafts.data, now]);
  const workspaceName = workspaces.find((w) => w.workspace_id === workspaceId)?.name ?? null;

  return {
    workspaceId, workspaceName, now,
    brainRow, brain, brainReady, brainLoading, /** The last read failed: not known is not incomplete. */ brainFailed: !!brainError && !brainRow,
    signalFeed, signals, signalItems,
    approvals, approvalsLoading, approvalsError, reloadApprovals, plansError, accounts, signalRecords,
    plans, plansLoading, workflows,
    leads, funnel,
    visual, visualReady, visualFailed, waiting,
    briefs, latestBrief, brief, agentRecords,
  };
}

export type PremiumDashboardData = ReturnType<typeof usePremiumDashboardData>;
