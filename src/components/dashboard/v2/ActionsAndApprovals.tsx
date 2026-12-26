import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpRight } from 'lucide-react';
import AgentPortrait from '@/components/agents/AgentPortrait';
import { formatAgo } from '@/lib/liveIntelligence';
import { recommendedActions, type Recommendation } from '@/lib/dashboard/premiumDashboardModel';
import type { PremiumDashboardData } from './usePremiumDashboardData';

const KIND_LABEL: Record<Recommendation['kind'], { label: string; tone: string }> = {
  plan: { label: 'Plan only', tone: 'info' },
  review: { label: 'Review', tone: 'neutral' },
  setup: { label: 'Setup', tone: 'attention' },
};

/**
 * E (left). Recommended actions, from the Company Brain and the workspace's own
 * counts. A `plan` recommendation only PRE-FILLS the composer — the person sends
 * it, and the workforce answers with a plan that waits for approval. Review and
 * setup open the existing page. Nothing here executes work.
 */
export function RecommendedActionsCard({ data, onPlan, onGenerateBrief }: {
  data: PremiumDashboardData;
  onPlan: (prompt: string) => void;
  onGenerateBrief: () => void;
}) {
  const navigate = useNavigate();
  const loading = data.brainLoading || data.leads.isLoading || data.plansLoading;
  const recs = useMemo(() => recommendedActions({
    brain: data.brain, brainReady: data.brainReady, funnel: data.funnel,
    signals: data.signals, workflows: data.workflows, brief: data.brief,
  }), [data.brain, data.brainReady, data.funnel, data.signals, data.workflows, data.brief]);

  const unavailable = [data.leads.isError ? 'The Lead Library' : null, data.signals === null ? 'Signals' : null].filter(Boolean) as string[];
  const run = (r: Recommendation) => {
    if (r.action === 'generate_brief') { onGenerateBrief(); document.getElementById('orion-brief')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    if (r.prompt) { onPlan(r.prompt); return; }
    if (r.route) navigate(r.route);
  };

  return (
    <section className="pd-sub pd-span-half" aria-label="Recommended actions">
      <div className="pd-sub__head">
        <h3 className="pd-sub__title">Recommended</h3><p className="pd-meta">From your Company Brain and current workspace</p>
      </div>
      {loading ? (
        <div className="space-y-3"><span className="pd-skel" style={{ width: '80%' }} /><span className="pd-skel" style={{ width: '60%' }} /><span className="pd-skel" style={{ width: '70%' }} /></div>
      ) : recs.length === 0 ? (
        unavailable.length
          ? <div className="pd-empty pd-body"><b>Recommendations are incomplete</b>{unavailable.join(' and ')} could not be read right now, so nothing is recommended from {unavailable.length === 1 ? 'it' : 'them'}.</div>
          : <div className="pd-empty pd-body"><b>You're up to date</b>Nothing in the workspace calls for action right now. Ask the workforce for something new above.</div>
      ) : (
        <ul>
          {recs.map((r, i) => (
            <li key={r.id}>
              {/* The first recommendation is the most consequential: lit from its edge. */}
              <button type="button" className="pd-row pd-hit" data-priority={i === 0 || undefined} onClick={() => run(r)}>
                <AgentPortrait agentId={r.agent} size={28} decorative interactive={false} />
                <span className="min-w-0 flex-1">
                  <span className="pd-row__title">{r.title}</span>
                  <span className="pd-row__meta">{r.why}</span>
                </span>
                <span className="pd-row__kind" data-tone={KIND_LABEL[r.kind].tone}>{KIND_LABEL[r.kind].label}</span>
                <ArrowRight size={14} className="pd-row__arrow" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {recs.length > 0 && unavailable.length > 0 && <p className="pd-meta mt-3">{unavailable.join(' and ')} could not be read; recommendations from {unavailable.length === 1 ? 'it' : 'them'} are missing.</p>}
    </section>
  );
}

/**
 * E (right). Pending approvals — the same rows Awaiting You lists. Approving
 * and rejecting stay on that page, behind its existing gate.
 */
export function ApprovalsCard({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const items = [...data.approvals].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return (
    <section className="pd-sub pd-span-half" aria-label="Pending approvals">
      <div className="pd-sub__head">
        <h3 className="pd-sub__title">Awaiting your decision</h3><p className="pd-meta">Work paused until you approve or decline</p>
        <button type="button" className="pd-link pd-sub__link" onClick={() => navigate('/awaiting-you')}>Open Awaiting You <ArrowUpRight size={13} aria-hidden /></button>
      </div>
      {data.approvalsLoading ? (
        <div className="space-y-3"><span className="pd-skel" style={{ width: '75%' }} /><span className="pd-skel" style={{ width: '55%' }} /></div>
      ) : data.approvalsError && items.length === 0 ? (
        <div className="pd-empty pd-body" role="alert"><b>Approvals did not load</b>There may be decisions waiting. Open Awaiting You to try again.</div>
      ) : items.length === 0 ? (
        <div className="pd-empty pd-body"><b>Nothing waiting on you</b>When a specialist needs approval to continue — a discovery plan, a provider call, a draft — it appears here.</div>
      ) : (
        <ul>
          {items.slice(0, 5).map((a) => (
            <li key={a.id}>
              <button type="button" className="pd-row pd-hit" onClick={() => navigate(a.plan_id ? `/plans/${a.plan_id}` : '/awaiting-you')}>
                <span className="pd-chip shrink-0 mt-0.5" data-tone="attention"><i aria-hidden />Decision</span>
                <span className="min-w-0 flex-1">
                  <span className="pd-row__title truncate">{a.title}</span>
                  <span className="pd-row__meta line-clamp-1">{a.description ?? 'Needs your approval to proceed.'}</span>
                </span>
                <span className="pd-meta shrink-0 mt-0.5">{formatAgo(a.created_at, data.now)}</span>
              </button>
            </li>
          ))}
          {items.length > 5 && <li className="pd-meta pt-2">+{items.length - 5} more in Awaiting You</li>}
        </ul>
      )}
    </section>
  );
}
