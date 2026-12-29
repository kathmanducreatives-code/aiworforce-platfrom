import { useEffect, useState, type ReactNode } from 'react';
import { useAuth } from '@/hooks/useAuth';
import type { PrioritiesState } from '@/hooks/usePriorities';
import { greetingFor, greetingName, msUntilNextHour } from '@/lib/greeting';

const n = (x: number, one: string, many: string) => `${x} ${x === 1 ? one : many}`;

/** What waits, in one line. A list that is still loading, or could not be read in full, claims nothing. */
function summary(p: PrioritiesState): string | null {
  if (p.loading || p.unread.length) return null;
  const { decision, attention, recommended } = p.list.counts;
  const parts = [decision && `${n(decision, 'decision', 'decisions')} waiting for you`, attention && `${attention} ${attention === 1 ? 'needs' : 'need'} attention`, recommended && n(recommended, 'suggestion', 'suggestions')].filter(Boolean);
  return parts.length ? parts.join(', ') : 'Nothing needs you right now';
}

/** The greeting (refreshed on the hour), the date and what waits. `children` is the setup button, while any is left. */
export default function DashboardHeader({ priorities, children }: { priorities: PrioritiesState; children?: ReactNode }) {
  const { profile } = useAuth();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setTimeout(() => setNow(new Date()), msUntilNextHour(now) + 1000);
    return () => window.clearTimeout(t);
  }, [now]);
  const name = greetingName(profile?.full_name);
  const waits = summary(priorities);
  return (
    <header className="desk-head">
      <div>
        <h1>{greetingFor(now)}{name && `, ${name}`}</h1>
        <p><time dateTime={now.toISOString().slice(0, 10)}>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</time>{waits && <span>{waits}</span>}</p>
      </div>
      {children}
    </header>
  );
}
