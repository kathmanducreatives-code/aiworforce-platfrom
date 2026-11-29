import { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { brainStorageKeysToPurge, principalOfSession, type BrainPrincipal } from '@/lib/brainScope';
import { supabase } from '@/integrations/supabase/client';
import { resolveWorkspace } from '@/lib/workspaceResolve';
import { readStoredWorkspace, writeStoredWorkspace, type SelectionReason, type WorkspaceCandidate } from '@/lib/workspaceSelection';

interface WorkspaceContextValue {
  workspaceId: string | null;
  loading: boolean;
  error: Error | null;
  retry: () => void;
  /** Who the workspace was resolved for: the signed-in user and session. Brain caches are keyed by it. */
  principal: BrainPrincipal | null;
  /** Every workspace this user belongs to (for the workspace switcher). */
  workspaces: WorkspaceCandidate[];
  /** Why the active workspace was chosen (stored choice, the only one, the onboarded one…). */
  selectionReason: SelectionReason | null;
  /** Switch to another workspace this user belongs to; remembered for this user. */
  selectWorkspace: (workspaceId: string) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  workspaceId: null,
  loading: true,
  error: null,
  retry: () => {},
  principal: null,
  workspaces: [],
  selectionReason: null,
  selectWorkspace: () => {},
});

const browserStore = () => { try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; } };

/** Remove the Brain state a sign-out must not leave behind (brainStorageKeysToPurge). */
function purgeBrainSessionStorage() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) { const k = sessionStorage.key(i); if (k) keys.push(k); }
    for (const k of brainStorageKeysToPurge(keys)) sessionStorage.removeItem(k);
  } catch { /* storage unavailable: nothing was stored */ }
}

const isAuthLockError = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  return /lock.*(stole|released|timeout)/i.test(msg) || (e as any)?.isAcquireTimeout === true;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Retries only the auth-lock race; a real read failure is surfaced (and never provisions). */
async function withAuthLockRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isAuthLockError(e)) throw e;
    await wait(300);
    try {
      return await fn();
    } catch (e2) {
      if (!isAuthLockError(e2)) throw e2;
      await wait(800);
      return await fn();
    }
  }
}

export const WorkspaceProvider = ({ children }: { children: ReactNode }) => {
  const { user, session, loading: authLoading } = useAuth();
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  // The principal is stable across token refreshes (same user, same session id).
  const resolvedPrincipal = principalOfSession(session);
  const principalId = resolvedPrincipal ? `${resolvedPrincipal.userId}:${resolvedPrincipal.sessionId}` : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const principal = useMemo(() => resolvedPrincipal, [principalId]);

  // CACHE-SESSION boundary (Codex #185). When the signed-in session ends or
  // changes — sign-out, another user, a new session — nothing cached or in
  // flight for it may serve what comes next: cancel every query (a late
  // response is discarded), clear the cache, forget this workspace, and remove
  // the session-stored client state. Brain keys also carry the principal, so
  // even a response that slipped through lands under a key no one else reads.
  const queryClient = useQueryClient();
  const lastPrincipal = useRef<string | null>(null);
  useEffect(() => {
    const previous = lastPrincipal.current;
    lastPrincipal.current = principalId;
    if (previous === null || previous === principalId) return;
    void queryClient.cancelQueries();
    queryClient.clear();
    setWorkspaceId(null);
    purgeBrainSessionStorage();
  }, [principalId, queryClient]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [tick, setTick] = useState(0);
  const [workspaces, setWorkspaces] = useState<WorkspaceCandidate[]>([]);
  const [selectionReason, setSelectionReason] = useState<SelectionReason | null>(null);
  const inFlight = useRef(false);
  // The user this provider last resolved for. A token refresh hands useAuth a NEW user object for
  // the SAME user; that must not re-resolve (and possibly switch) the workspace.
  const resolvedFor = useRef<string | null>(null);
  const userId = user?.id ?? null;

  const retry = useCallback(() => { resolvedFor.current = null; setTick((t) => t + 1); }, []);

  useEffect(() => {
    if (authLoading) {
      if (!workspaceId) setLoading(true);
      return;
    }
    if (!userId) {
      resolvedFor.current = null;
      setWorkspaceId(null);
      setWorkspaces([]);
      setSelectionReason(null);
      setError(null);
      setLoading(false);
      return;
    }
    if (resolvedFor.current === userId && workspaceId) return;
    let cancelled = false;
    inFlight.current = true;
    setLoading(true);
    setError(null);
    const stored = readStoredWorkspace(browserStore(), userId);
    withAuthLockRetry(() => resolveWorkspace(supabase as never, userId, stored))
      .then((r) => {
        if (cancelled) return;
        resolvedFor.current = userId;
        setWorkspaces(r.candidates);
        setSelectionReason(r.reason);
        setWorkspaceId(r.workspace_id);
        if (r.workspace_id) writeStoredWorkspace(browserStore(), userId, r.workspace_id);
        else setError(new Error('No workspace available for this account.'));
      })
      .catch((e) => {
        if (cancelled) return;
        console.error('workspace resolve failed', e);
        // A failed read keeps whatever was already active (a refresh never drops the user out),
        // and it NEVER creates a workspace.
        setError(e instanceof Error ? e : new Error(String(e)));
      })
      .finally(() => {
        inFlight.current = false;
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Keyed on the user ID, not the user object (which changes on every token refresh).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, authLoading, tick]);

  const selectWorkspace = useCallback((id: string) => {
    if (!userId || id === workspaceId || !workspaces.some((w) => w.workspace_id === id)) return;
    writeStoredWorkspace(browserStore(), userId, id);
    void queryClient.cancelQueries();
    setSelectionReason('stored');
    setWorkspaceId(id);
  }, [userId, workspaceId, workspaces, queryClient]);

  // Development / non-production only: the active workspace is readable from the console.
  useEffect(() => {
    if (!import.meta.env.DEV && !(import.meta.env.VITE_SUPABASE_URL ?? '').includes('jekgwafobrzamoupehnn')) return;
    (window as unknown as { __agentoryWorkspace?: unknown }).__agentoryWorkspace = { workspaceId, selectionReason, workspaces };
  }, [workspaceId, selectionReason, workspaces]);

  // A sign-in after this provider mounted (no workspace yet): resolve. Token refreshes do nothing.
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN') {
        if (!inFlight.current && !workspaceId) setTick((t) => t + 1);
      }
      if (event === 'SIGNED_OUT') {
        resolvedFor.current = null;
        setWorkspaceId(null);
        setWorkspaces([]);
        setError(null);
      }
    });
    return () => subscription.unsubscribe();
  }, [workspaceId]);

  return (
    <WorkspaceContext.Provider value={{ workspaceId, loading, error, retry, principal, workspaces, selectionReason, selectWorkspace }}>
      {children}
    </WorkspaceContext.Provider>
  );
};

export const useWorkspace = () => useContext(WorkspaceContext);
