import { useCallback, useEffect, useState } from 'react';
import { fetchPlans, subscribePlans, type DBPlan } from '@/lib/orchestration';

export function useAllPlans(workspaceId: string | null, limit = 50) {
  const [plans, setPlans] = useState<DBPlan[]>([]);
  const [loading, setLoading] = useState(true);
  /** The last read failed. What is shown may be old or missing; it is not an empty result. */
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => { setLoading(true); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    if (!workspaceId) { setPlans([]); setError(false); setLoading(false); return; }
    let cancelled = false;
    const load = () => fetchPlans(workspaceId, limit).then((rows) => {
      if (!cancelled) { setPlans(rows); setError(false); setLoading(false); }
    }, () => { if (!cancelled) { setError(true); setLoading(false); } });
    load();
    const unsub = subscribePlans(workspaceId, load);
    return () => { cancelled = true; unsub(); };
  }, [workspaceId, limit, attempt]);

  return { plans, loading, error, reload };
}
