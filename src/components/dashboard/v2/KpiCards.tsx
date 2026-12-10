import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, BadgeCheck, Inbox, Radar, Workflow, type LucideIcon } from 'lucide-react';
import { formatAgo } from '@/lib/liveIntelligence';
import type { PremiumDashboardData } from './usePremiumDashboardData';

interface Kpi {
  id: 'qualified' | 'signals' | 'approvals' | 'workflows';
  label: string;
  icon: LucideIcon;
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
      id: 'qualified', label: 'Qualified leads', icon: BadgeCheck, route: '/leads',
      loading: data.leads.isLoading, value: data.leads.isError ? null : funnel?.qualified ?? null,
      detail: data.leads.isError ? 'Lead Library unavailable'
        : !funnel || funnel.discovered === 0 ? 'No accounts discovered yet'
        : `of ${funnel.discovered} discovered account${funnel.discovered === 1 ? '' : 's'}`,
    },
    {
      id: 'signals', label: 'Buying signals', icon: Radar, route: '/signals',
      loading: data.signalFeed.loading, value: signals ? signals.total : null, suffix: signals?.capped ? '+' : undefined,
      detail: !signals ? 'Signals unavailable'
        : signals.total === 0 ? 'Lisa has not recorded any yet'
        : `${signals.last24h} in the last 24h · ${signals.verified} verified`,
    },
    {
      id: 'approvals', label: 'Pending approvals', icon: Inbox, route: '/awaiting-you',
      loading: data.approvalsLoading, value: approvals.length,
      detail: oldest ? `Oldest waiting ${formatAgo(oldest.created_at, data.now)}` : 'Nothing is waiting on you',
    },
    {
      id: 'workflows', label: 'Active workflows', icon: Workflow, route: '/workflows',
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
        <button key={k.id} type="button" data-kpi={k.id} className="pd-kpi ag-emerald-glass ag-emerald-glass--interactive pd-span-kpi" onClick={() => navigate(k.route)} aria-label={`${k.label}: ${k.loading ? 'loading' : k.value ?? 'unavailable'}. Open`}>
          <span className="pd-kpi__top">
            <span className="pd-kpi__label"><span className="ag-emerald-glass-icon" aria-hidden><k.icon size={15} strokeWidth={1.8} /></span>{k.label}</span>
            <ArrowUpRight size={14} aria-hidden className="text-[var(--ag-glass-text-3)]" />
          </span>
          {k.loading
            ? <span className="pd-skel" style={{ width: 56, height: 30 }} aria-hidden />
            : k.value === null
              // A source that could not be read is never shown as a number.
              ? <span className="pd-kpi__value" data-unavailable="true">Unavailable</span>
              : <span className="pd-kpi__value pd-num" data-empty={k.value === 0 || undefined}>{`${k.value}${k.suffix ?? ''}`}</span>}
          <span className="pd-meta">{k.loading ? '\u00a0' : k.detail}</span>
        </button>
      ))}
    </>
  );
}
