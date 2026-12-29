// Everything the Analytics page reads. Queries only: no mutation, no Edge Function, no scan. Each source stands
// alone, so one that cannot be read is said to be unavailable while the others are still shown.
import { useEffect, useMemo, useState } from 'react';
import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useLeadLibrary } from '@/hooks/leadLibrary/useLeadLibrary';
import { ACCOUNT_CAP, analyticsAccount } from '@/lib/analytics/accounts';
import { readApprovals, readCalls, readCredits, readPlans, readScans, readSignals, readTasks } from '@/lib/analytics/analyticsSources';
import type { AnalyticsAccount, Read, ReviewState } from '@/lib/analytics/analyticsModel';
import { fetchBriefHistory } from '@/lib/orion/executiveBrief';
import { fetchSignalReviews } from '@/lib/signalReviews';
import { indexReviewsBySignal, isReviewStatus } from '@/lib/signalReviewModel';

export const ANALYTICS_VIEWS = ['overview', 'market', 'sales', 'workforce', 'usage'] as const;
export type AnalyticsView = (typeof ANALYTICS_VIEWS)[number];

/** `data` is null until it is known: while loading, and when it could not be read. */
export interface Source<T> { data: T | null; loading: boolean; failed: boolean; retry: () => void }

export function useAnalytics(workspaceId: string | null, view: AnalyticsView) {
  const qc = useQueryClient();
  const on = (...views: AnalyticsView[]) => !!workspaceId && views.includes(view);
  const ws = workspaceId as string;
  const opts = { staleTime: 60_000, refetchOnWindowFocus: false } as const;

  const signals = useQuery({ ...opts, queryKey: ['analytics', ws, 'signals'], enabled: on('overview', 'market'), queryFn: () => readSignals(ws) });
  const reviews = useQuery({
    ...opts, queryKey: ['analytics', ws, 'reviews'], enabled: on('market'),
    queryFn: async () => { const by = indexReviewsBySignal(await fetchSignalReviews(ws, 1000)); return new Map<string, ReviewState>(Object.entries(by).map(([id, r]) => [id, isReviewStatus(r.status) ? r.status : 'new'])); },
  });
  const plans = useQuery({ ...opts, queryKey: ['analytics', ws, 'plans'], enabled: on('overview', 'workforce'), queryFn: () => readPlans(ws) });
  const tasks = useQuery({ ...opts, queryKey: ['analytics', ws, 'tasks'], enabled: on('workforce'), queryFn: () => readTasks(ws) });
  const approvals = useQuery({ ...opts, queryKey: ['analytics', ws, 'approvals'], enabled: on('overview', 'workforce'), queryFn: () => readApprovals(ws) });
  const credits = useQuery({ ...opts, queryKey: ['analytics', ws, 'credits'], enabled: on('usage'), queryFn: () => readCredits(ws) });
  const providerCalls = useQuery({ ...opts, queryKey: ['analytics', ws, 'provider-calls'], enabled: on('usage'), queryFn: () => readCalls(ws, 'provider_call') });
  const modelCalls = useQuery({ ...opts, queryKey: ['analytics', ws, 'model-calls'], enabled: on('usage'), queryFn: () => readCalls(ws, 'model_call') });
  const scans = useQuery({ ...opts, queryKey: ['analytics', ws, 'scans'], enabled: on('usage'), queryFn: () => readScans(ws) });
  // The same cache entries as the Overview and the Lead Library.
  const briefs = useQuery({ queryKey: ['orion-briefs', workspaceId], enabled: on('overview'), queryFn: () => fetchBriefHistory(supabase as never, ws), staleTime: 60_000 });
  const leads = useLeadLibrary();

  const accountRead = useMemo<Read<AnalyticsAccount> | undefined>(() => leads.data && { rows: leads.data.map(analyticsAccount), capped: leads.data.length >= ACCOUNT_CAP }, [leads.data]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 60_000); return () => window.clearInterval(t); }, []);
  const refreshing = useIsFetching({ queryKey: ['analytics', ws] }) > 0;

  const src = <T,>(q: { data: T | undefined; isError: boolean; refetch: () => unknown }, data: T | undefined = q.data): Source<T> => (
    { data: data ?? null, loading: data === undefined && !q.isError, failed: q.isError && data === undefined, retry: () => void q.refetch() }
  );
  return {
    now, refreshing,
    /** Reads the records again. Nothing is searched, scanned or generated. */
    refresh: () => { void qc.invalidateQueries({ queryKey: ['analytics', ws] }); void leads.refetch(); setNow(Date.now()); },
    signals: src(signals), reviews: src(reviews), plans: src(plans), tasks: src(tasks), approvals: src(approvals),
    credits: src(credits), providerCalls: src(providerCalls), modelCalls: src(modelCalls), scans: src(scans), briefs: src(briefs),
    accounts: src({ data: accountRead, isError: leads.isError, refetch: leads.refetch }),
  };
}
export type AnalyticsData = ReturnType<typeof useAnalytics>;
