// Approve or reject one pending request through the existing protected function (approve-and-continue):
// the server checks who is asking, their workspace and role, and that the request is still pending.
import { useRef, useState } from 'react';
import { toast } from 'sonner';
import { decideApproval } from '@/lib/orchestration';
import { readErrorBody } from '@/lib/workbench/continuationErrors';

export function useApprovalDecision(onDecided: (id: string) => void) {
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = useRef(false); // locked at once, so a double click decides once
  const decide = async (id: string, action: 'approve' | 'reject') => {
    if (sending.current) return;
    sending.current = true; setBusy(action); setError(null);
    try {
      await decideApproval(id, action);
      toast(action === 'approve' ? 'Approved' : 'Rejected', { description: 'Your decision was recorded.' });
      onDecided(id);
    } catch (e) {
      const { status } = await readErrorBody(e);
      setError(status === 401 || status === 403 ? 'You do not have permission to decide this request. Nothing was changed.'
        : status === 409 ? 'This request was already decided. Refresh to see the latest.' : 'Your decision was not saved. Try again.');
    } finally { sending.current = false; setBusy(null); }
  };
  return { busy, error, decide, clear: () => setError(null) };
}
