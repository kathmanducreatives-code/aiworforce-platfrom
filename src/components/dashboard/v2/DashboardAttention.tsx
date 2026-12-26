import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import { fetchPendingProposals } from '@/lib/companyBrain/memoryApi';
import { recommendedActions } from '@/lib/dashboard/premiumDashboardModel';
import { ApprovalsCard, RecommendedActionsCard } from './ActionsAndApprovals';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * What needs the person — compact. One understated status row always states it
 * (decisions waiting, memory suggestions to review, or "up to date"); the
 * existing Recommended actions and Approvals cards appear only when they have
 * rows, so an empty state never takes a section of the page. Pending approvals
 * are always named here — nothing actionable is hidden.
 *
 * Memory suggestions share MemoryReviewStrip's query (same key), and are named
 * as suggestions waiting for review — never as decisions the business made.
 */
export default function DashboardAttention({ data, onPlan, onGenerateBrief }: {
  data: PremiumDashboardData;
  onPlan: (prompt: string) => void;
  onGenerateBrief: () => void;
}) {
  const navigate = useNavigate();
  const memory = useQuery({
    queryKey: ['brain-memory-pending', data.workspaceId],
    enabled: !!data.workspaceId,
    queryFn: () => fetchPendingProposals(data.workspaceId as string, 3),
    staleTime: 30_000,
  });
  const recsLoading = data.brainLoading || data.leads.isLoading || data.plansLoading;
  const recs = useMemo(() => recommendedActions({
    brain: data.brain, brainReady: data.brainReady, funnel: data.funnel,
    signals: data.signals, workflows: data.workflows, brief: data.brief,
  }), [data.brain, data.brainReady, data.funnel, data.signals, data.workflows, data.brief]);
  const unavailable = [data.leads.isError ? 'the Lead Library' : null, data.signals === null ? 'Signals' : null].filter(Boolean) as string[];

  const approvals = data.approvals.length;
  const memoryPending = memory.data?.total ?? 0;
  const showRecs = !recsLoading && recs.length > 0;
  const showApprovals = !data.approvalsLoading && approvals > 0;
  const loading = recsLoading || data.approvalsLoading;
  const both = showRecs && showApprovals;

  return (
    <>
      <div className="pd-status" role="status" aria-live="polite" aria-label="What needs you">
        {loading ? (
          <span className="pd-skel" style={{ width: 260, height: 10 }} aria-hidden />
        ) : (
          <>
            {approvals > 0 ? (
              <button type="button" className="pd-status__item" data-tone="attention" onClick={() => navigate('/awaiting-you')}>
                <i aria-hidden />{approvals} decision{approvals === 1 ? '' : 's'} waiting on you <ArrowUpRight size={12} aria-hidden />
              </button>
            ) : data.approvalsError ? (
              <button type="button" className="pd-status__item" data-tone="attention" onClick={() => navigate('/awaiting-you')}><i aria-hidden />Approvals did not load <ArrowUpRight size={12} aria-hidden /></button>
            ) : (
              <span className="pd-status__item" data-tone="success"><i aria-hidden />Nothing waiting on you</span>
            )}
            {!showRecs && (
              unavailable.length
                ? <span className="pd-status__item" data-tone="attention"><i aria-hidden />Recommendations incomplete — {unavailable.join(' and ')} could not be read</span>
                : <span className="pd-status__item" data-tone="neutral"><i aria-hidden />No recommended actions right now</span>
            )}
            {memoryPending > 0 && (
              <button type="button" className="pd-status__item" data-tone="info" onClick={() => navigate('/company-brain#brain-memory')}
                title="Nothing an agent suggests is used until someone on your team approves it.">
                <i aria-hidden />{memoryPending} memory suggestion{memoryPending === 1 ? '' : 's'} to review in Company Brain <ArrowUpRight size={12} aria-hidden />
              </button>
            )}
          </>
        )}
      </div>

      {(showRecs || showApprovals) && (
        <div className={`pd-attention ${both ? 'pd-attention--pair' : ''}`}>
          {showRecs && <RecommendedActionsCard data={data} onPlan={onPlan} onGenerateBrief={onGenerateBrief} />}
          {showApprovals && <ApprovalsCard data={data} />}
        </div>
      )}
    </>
  );
}
