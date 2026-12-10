import { useEffect, useState, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { getCreditState, type CreditState } from '@/lib/credits/ledger';

/**
 * The workspace's credit state for display. `state` is null until a read
 * succeeds, and a failed read never replaces a good one with a made-up 0:
 * consumers show "unavailable" for null (CreditPill, Billing).
 */
export function useCreditBalance() {
  const [state, setState] = useState<CreditState | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      setState(await getCreditState());
    } catch {
      // Keep the last known state; with none, it stays null (unknown).
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  // A page can mount before auth restores the session; read again once it does.
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') void refresh();
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  // Refresh on focus so the pill stays accurate after running workflows.
  useEffect(() => {
    const onFocus = () => refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  return { state, loading, refresh };
}
