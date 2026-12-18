import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { greetingFor, greetingName, msUntilNextHour } from '@/lib/greeting';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * A. Compact workspace header: one greeting (no rotation), the workspace, today's
 * date, and the two statuses that change what the workforce can do — Company
 * Brain readiness and live work.
 */
export default function DashboardHeader({ data }: { data: PremiumDashboardData }) {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), msUntilNextHour(now) + 1000);
    return () => window.clearTimeout(t);
  }, [now]);

  const name = greetingName(profile?.full_name);
  const company = data.brain?.company.name || null;
  const workspace = data.workspaceName || company || 'Your workspace';
  const date = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  const { workflows } = data;

  const brainChip = data.brainLoading
    ? { tone: 'neutral', label: 'Reading Company Brain…' }
    : !data.brainReady
      ? { tone: 'attention', label: 'Company Brain incomplete' }
      : (data.brain?.missing_fields.length ?? 0) > 0
        ? { tone: 'attention', label: `Company Brain · ${data.brain!.missing_fields.length} gaps` }
        : { tone: 'success', label: 'Company Brain active' };
  const workChip = data.plansLoading
    ? null
    : workflows.running > 0
      ? { tone: 'info', label: `${workflows.running} workflow${workflows.running === 1 ? '' : 's'} running` }
      : workflows.awaiting > 0
        ? { tone: 'attention', label: `${workflows.awaiting} awaiting approval` }
        : { tone: 'neutral', label: 'No live work' };

  return (
    <header className="pd-header">
      <div className="min-w-0">
        <h1 className="pd-title">{greetingFor(now)}{name && <>, <span className="pd-title__name">{name}</span></>}</h1>
        <div className="pd-header__sub pd-meta">
          <span className="text-[13px] text-[var(--ag-ws-text-2)]">{workspace}</span>
          {company && company !== workspace && <><span className="pd-header__sep pd-header__sep--slash" aria-hidden>/</span><span>{company}</span></>}
          <span className="pd-header__sep" aria-hidden>·</span>
          <time dateTime={now.toISOString().slice(0, 10)}>{date}</time>
        </div>
      </div>
      <div className="pd-header__status">
        <button type="button" className="pd-chip" data-tone={brainChip.tone} onClick={() => navigate('/company-brain')}>
          <i aria-hidden />{brainChip.label}
        </button>
        {workChip && (
          <button type="button" className="pd-chip" data-tone={workChip.tone} onClick={() => navigate('/workflows')}>
            <i aria-hidden />{workChip.label}
          </button>
        )}
      </div>
    </header>
  );
}
