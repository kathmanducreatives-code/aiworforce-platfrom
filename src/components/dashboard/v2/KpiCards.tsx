import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { formatAgo } from '@/lib/liveIntelligence';
import type { PremiumDashboardData } from './usePremiumDashboardData';

interface Kpi {
  id: string;
  label: string;
  route: string;
  loading: boolean;
  /** null = could not be read. */
  value: number | null;
  /** Shown after the value: "100+" style when the read hit its cap. */
  suffix?: string;
  detail: ReactNode;
}

/**
 * C. Four business KPIs, each a count of real workspace records and each a link
 * to the page that lists them. No trend arrows: there is no stored history to
 * compare against, so none is drawn.
 */
export default function KpiCards({ data }: { data: PremiumDashboardData }) {
  const navigate = useNavigate();
  const { funnel, signals, workflows, approvals } = data;
  const oldest = approvals.length ? approvals.reduce((a, b) => (Date.parse(a.created_at) < Date.parse(b.created_at) ? a : b)) : null;

  const kpis: Kpi[] = [
    {
      id: 'qualified', label: 'Qualified leads', route: '/leads',
      loading: data.leads.isLoading, value: data.leads.isError ? null : funnel?.qualified ?? null,
      detail: data.leads.isError ? 'Lead Library unavailable'
        : !funnel || funnel.discovered === 0 ? 'No accounts discovered yet'
        : `of ${funnel.discovered} discovered account${funnel.discovered === 1 ? '' : 's'}`,
    },
    {
      id: 'signals', label: 'Buying signals', route: '/signals',
      loading: data.signalFeed.loading, value: signals ? signals.total : null, suffix: signals?.capped ? '+' : undefined,
      detail: !signals ? 'Signals unavailable'
        : signals.total === 0 ? 'Lisa has not recorded any yet'
        : `${signals.last24h} in the last 24h · ${signals.verified} verified`,
    },
    {
      id: 'approvals', label: 'Pending approvals', route: '/awaiting-you',
      loading: data.approvalsLoading, value: approvals.length,
      detail: oldest ? `Oldest waiting ${formatAgo(oldest.created_at, data.now)}` : 'Nothing is waiting on you',
    },
    {
      id: 'workflows', label: 'Active workflows', route: '/workflows',
      loading: data.plansLoading, value: workflows.active,
      detail: workflows.sample === 0 ? 'No workflows yet'
        : [
            workflows.running ? `${workflows.running} running` : null,
            workflows.awaiting ? `${workflows.awaiting} awaiting approval` : null,
            workflows.planned ? `${workflows.planned} planned` : null,
            workflows.stalled ? `${workflows.stalled} stalled` : null,
          ].filter(Boolean).join(' · ') || 'None in progress',
    },
  ];

  return (
    <>
      {kpis.map((k) => (
        <button key={k.id} type="button" className="pd-kpi pd-span-kpi" onClick={() => navigate(k.route)} aria-label={`${k.label}: ${k.loading ? 'loading' : k.value ?? 'unavailable'}. Open`}>
          <span className="pd-kpi__top">{k.label}<ArrowUpRight size={14} aria-hidden /></span>
          {k.loading
            ? <span className="pd-skel" style={{ width: 56, height: 28 }} aria-hidden />
            : <span className="pd-kpi__value pd-num" data-empty={k.value === null || k.value === 0 || undefined}>{k.value === null ? '—' : `${k.value}${k.suffix ?? ''}`}</span>}
          <span className="pd-meta">{k.loading ? ' ' : k.detail}</span>
        </button>
      ))}
    </>
  );
}
