// The onboarding gate's decision, separated from React so every state is tested (Brain TEST
// acceptance, 2026-11-29). The bug: `completed = !!data?.onboarding_completed` — a FAILED Company
// Brain read (data null, not loading) looked exactly like "not onboarded", and a fully onboarded
// user was sent back to Step 1. Only a successful read of THIS workspace's Brain saying
// onboarding_completed = false redirects. Pure.
export type GateDecision = "loading" | "signed_out" | "error" | "redirect_onboarding" | "allow";

export function onboardingGateDecision(i: {
  authLoading: boolean;
  user: boolean;
  workspaceLoading: boolean;
  workspaceId: string | null;
  workspaceError: boolean;
  brainLoading: boolean;
  brainError: boolean;
  /** null until a read succeeded */
  brain: { onboarding_completed: boolean } | null;
  path: string;
  allowedPreOnboarding: ReadonlySet<string>;
  bypass: boolean;
}): GateDecision {
  if (i.authLoading) return "loading";
  if (!i.user) return "signed_out";
  if (!i.workspaceId) return i.workspaceLoading ? "loading" : "error";
  if (i.brain === null) {
    if (i.brainError) return "error";
    return "loading"; // pending, or the workspace is still settling: never a redirect
  }
  if (i.brain.onboarding_completed || i.bypass || i.allowedPreOnboarding.has(i.path)) return "allow";
  return "redirect_onboarding";
}
