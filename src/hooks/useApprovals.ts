import { useCallback, useEffect, useState } from 'react';
import { fetchPendingApprovals, subscribeApprovals, type DBApproval } from '@/lib/orchestration';

export function useApprovals(workspaceId: string | null) {
  const [approvals, setApprovals] = useState<DBApproval[]>([]);
  const [loading, setLoading] = useState(true);
  /** The last read failed. What is shown may be old or missing; it is not an empty result. */
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reload = useCallback(() => { setLoading(true); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    if (!workspaceId) { setApprovals([]); setError(false); setLoading(false); return; }
    let cancelled = false;
    const load = () => fetchPendingApprovals(workspaceId).then((rows) => {
      if (!cancelled) { setApprovals(rows); setError(false); setLoading(false); }
    }, () => { if (!cancelled) { setError(true); setLoading(false); } });
    load();
    const unsub = subscribeApprovals(workspaceId, load);
    return () => { cancelled = true; unsub(); };
  }, [workspaceId, attempt]);

  return { approvals, loading, count: approvals.length, error, reload };
}
