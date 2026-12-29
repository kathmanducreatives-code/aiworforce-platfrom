import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { greetingFor, greetingName, msUntilNextHour } from '@/lib/greeting';
import type { PremiumDashboardData } from './usePremiumDashboardData';

/**
 * A. The editorial header: a quiet date line, the greeting, then the workspace on one line; on the
 * right, the two statuses that change what the workforce can do — Company Brain readiness and live
 * work. The greeting refreshes on the hour.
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
  const date = now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const { workflows } = data;

  const brainChip = data.brainLoading
    ? { tone: 'neutral', label: 'Reading Company Brain…' }
    : data.brainFailed
      ? { tone: 'neutral', label: 'Company Brain unavailable' }
    : !data.brainReady
      ? { tone: 'attention', label: 'Company Brain incomplete' }
      : (data.brain?.missing_fields.length ?? 0) > 0
        ? { tone: 'attention', label: `Company Brain · ${data.brain!.missing_fields.length} gaps` }
        : { tone: 'success', label: 'Company Brain active' };
  const workChip = data.plansLoading
    ? null
    // Plans that could not be read are not "no work".
    : data.plansError && !data.plans.length
      ? { tone: 'neutral', label: 'Workflows unavailable' }
    : workflows.running > 0
      ? { tone: 'info', label: `${workflows.running} workflow${workflows.running === 1 ? '' : 's'} running` }
      : workflows.awaiting > 0
        ? { tone: 'attention', label: `${workflows.awaiting} awaiting approval` }
        : { tone: 'neutral', label: 'No live work' };

  return (
    <header className="pd-hero">
      <div className="pd-hero__text">
        <time className="pd-hero__date" dateTime={now.toISOString().slice(0, 10)}>{date}</time>
        <h1 className="pd-hero__title">
          {greetingFor(now)}{name && <>, <span className="pd-hero__name">{name}</span></>}<span className="pd-hero__stop" aria-hidden>.</span>
        </h1>
        <p className="pd-hero__sub">
          <span className="pd-hero__ws">{workspace}</span>
          {company && company !== workspace && <><span className="pd-hero__sep" aria-hidden>/</span><span>{company}</span></>}
        </p>
      </div>
      <div className="pd-hero__status">
        <button type="button" className="pd-hstatus" data-tone={brainChip.tone} onClick={() => navigate('/company-brain')}>
          <i aria-hidden />{brainChip.label}
        </button>
        {workChip && (
          <button type="button" className="pd-hstatus" data-tone={workChip.tone} onClick={() => navigate('/workflows')}>
            <i aria-hidden />{workChip.label}
          </button>
        )}
      </div>
    </header>
  );
}
