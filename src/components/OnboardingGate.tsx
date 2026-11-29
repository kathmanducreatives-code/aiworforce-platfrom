import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCompanyBrain } from '@/hooks/useCompanyBrain';
import { useWorkspace } from '@/contexts/WorkspaceContext';
import { onboardingGateDecision } from '@/lib/onboardingGateDecision';
import { allowDashboardWithoutBrain } from '@/lib/env/testOnboardingBypass';

// TEST only (see testOnboardingBypass.ts): the isolated TEST project forbids a
// Company Brain, so its users would otherwise never get past this gate.
const TEST_WITHOUT_BRAIN = allowDashboardWithoutBrain(import.meta.env);

const ALLOWED_PRE_ONBOARDING = new Set<string>([
  '/onboarding/company-brain',
  '/settings/integrations',
  '/auth',
  '/reset-password',
]);

/**
 * Forces every gated route to send users with an incomplete Company Brain
 * back to /onboarding/company-brain. Mounted inside MainLayout, so the
 * onboarding route itself (which does not use MainLayout) is naturally exempt.
 */
export default function OnboardingGate({ children }: { children: ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const { workspaceId, loading: workspaceLoading, error: workspaceError, retry: retryWorkspace } = useWorkspace();
  const { data, loading, error, refresh } = useCompanyBrain();
  const location = useLocation();

  // Only a SUCCESSFUL read of this workspace's Brain saying "not onboarded" redirects. Loading,
  // a failed read and an unresolved workspace never send an onboarded user back to Step 1.
  const decision = onboardingGateDecision({
    authLoading, user: !!user, workspaceLoading, workspaceId, workspaceError: !!workspaceError,
    brainLoading: loading, brainError: !!error, brain: data, path: location.pathname,
    allowedPreOnboarding: ALLOWED_PRE_ONBOARDING, bypass: TEST_WITHOUT_BRAIN,
  });

  if (decision === 'loading') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin mr-2" />
        Loading workspace…
      </div>
    );
  }
  if (decision === 'signed_out') return <Navigate to="/auth" replace />;
  if (decision === 'error') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6" data-testid="onboarding-gate-error">
        <div className="max-w-md w-full rounded-2xl border border-border bg-card/90 p-6 text-center">
          <AlertTriangle className="h-6 w-6 text-warning mx-auto mb-3" />
          <div className="text-base font-medium mb-1 text-foreground">Your Company Brain couldn't be loaded</div>
          <div className="text-xs text-muted-foreground mb-5">Nothing was reset — your onboarding and saved profile are unchanged. Check your connection and retry.</div>
          <button onClick={() => { if (!workspaceId) retryWorkspace(); else void refresh(); }}
            className="ag-btn ag-btn-primary rounded-lg font-medium inline-flex items-center gap-1.5 text-xs px-3 py-1.5">
            <RefreshCw className="h-3 w-3" /> Retry
          </button>
        </div>
      </div>
    );
  }
  if (decision === 'redirect_onboarding') {
    return <Navigate to="/onboarding/company-brain" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
