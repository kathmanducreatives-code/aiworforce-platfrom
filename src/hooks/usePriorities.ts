// What "Your priorities" lists, read once for the tab's count, its three compact rows and the full list.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { PremiumDashboardData } from '@/components/dashboard/v2/usePremiumDashboardData';
import { planIsFixture, planUsage, usd } from '@/components/signals/radar/radarView';
import { lookupPublicAgent } from '@/config/agentRegistry';
import { useAgents } from '@/hooks/useAgents';
import { useMonitoringPlans, type MonitoringPlanRow } from '@/hooks/useMonitoringPlans';
import { fetchPendingProposals } from '@/lib/companyBrain/memoryApi';
import { buildPriorities, type PriorityAgent } from '@/lib/dashboard/priorities';

const PUBLIC = new Set<string>(['orion', 'atlas', 'lisa', 'lyra']);

/** As stored on the plan; nothing is computed. */
function storedLimit(p: MonitoringPlanRow | undefined): string | null {
  if (!p) return null;
  if (planIsFixture(p)) return 'No charge (test data)';
  const u = planUsage(p);
  if (u.max_credits_per_scan != null) return `Up to ${u.max_credits_per_scan} credits per scan`;
  return u.max_provider_usd_per_scan != null ? `Up to ${usd(u.max_provider_usd_per_scan)} provider cost per scan` : null;
}

export function usePriorities(data: PremiumDashboardData) {
  const { agents } = useAgents(data.workspaceId);
  const monitoring = useMonitoringPlans(data.workspaceId);
  const memory = useQuery({
    queryKey: ['brain-memory-pending', data.workspaceId], enabled: !!data.workspaceId,
    queryFn: () => fetchPendingProposals(data.workspaceId as string, 3), staleTime: 30_000,
  });
  // Decided here a moment ago: hidden at once, before the list is read again.
  const [decided, setDecided] = useState<Set<string>>(new Set());
  const approvals = useMemo(() => data.approvals.filter((a) => !decided.has(a.id)), [data.approvals, decided]);
  const list = useMemo(() => buildPriorities({
    now: data.now, brain: data.brain, brainReady: data.brainReady || data.brainLoading || data.brainFailed, funnel: data.funnel, signals: data.signals, workflows: data.workflows, brief: data.brief,
    approvals, plans: data.plans, monitoring: monitoring.plans, monitoringSpend: (id) => storedLimit(monitoring.plans.find((x) => x.id === id)),
    // The recorded agent first; older rows only name it at the start of the title (as on Awaiting You).
    agentOf: (id) => { const a = approvals.find((x) => x.id === id); const r = agents.find((x) => x.id === a?.agent_id); const f = lookupPublicAgent(r?.slug) ?? lookupPublicAgent(r?.name) ?? lookupPublicAgent(a?.title?.split(/[\s:,]/)[0]); return f && PUBLIC.has(f.id) ? f.id as PriorityAgent : null; },
    accounts: data.accounts, signalRecords: data.signalRecords, latestBrief: data.latestBrief?.brief ?? null, memoryPending: memory.data?.total ?? 0,
    essentials: data.essentials, connectionsUnchecked: data.connectionsUnchecked,
  }), [data, approvals, monitoring.plans, agents, memory.data]);

  const loading = data.brainLoading || data.leads.isLoading || data.plansLoading || data.approvalsLoading || data.signalFeed.loading;
  const unread = [
    data.approvalsError && 'approvals', data.plansError && 'workflows', data.leads.isError && 'the Lead Library', data.signals === null && 'signals', monitoring.available === false && 'monitoring plans',
  ].filter(Boolean) as string[];
  return {
    list, loading, unread, monitoring,
    /** Pending approvals: the number the sidebar shows beside Awaiting You. Null until it is known. */
    waiting: data.approvalsLoading && !data.approvals.length ? null : data.approvalsError ? null : approvals.length,
    markDecided: (id: string) => { setDecided((s) => new Set(s).add(id)); data.reloadApprovals(); },
  };
}
export type PrioritiesState = ReturnType<typeof usePriorities>;
