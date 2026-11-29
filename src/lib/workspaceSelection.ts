// WHICH WORKSPACE IS ACTIVE (Brain TEST acceptance, 2026-11-29). Pure: no React, no client.
//
// The bug: one signup produced four workspaces, and the app picked "the" workspace with an
// UNORDERED `.limit(1)` on every auth event (token refresh included). After a reload, a restart or
// a token refresh it could land on an empty duplicate, whose Company Brain is not onboarded, and
// the onboarding gate sent a fully onboarded user back to Step 1.
//
// The rule now, in order:
//   1. the workspace this user last chose (stored per user), if they are still a member of it;
//   2. the only workspace;
//   3. a workspace whose Company Brain onboarding is complete (the oldest such, so it is stable);
//   4. a workspace the user created (oldest);
//   5. the oldest membership.
// Ties break on the workspace id, so the same memberships always give the same answer.

export interface WorkspaceCandidate {
  workspace_id: string;
  name: string | null;
  role: string | null;
  /** When the membership was created. */
  joined_at: string | null;
  /** The user created this workspace. */
  owned: boolean;
  /** company_brain.onboarding_completed — null when the Brain row could not be read. */
  onboarding_completed: boolean | null;
}

export type SelectionReason = "stored" | "only" | "onboarded" | "owned" | "oldest" | "none";

export interface WorkspaceChoice {
  workspace_id: string | null;
  reason: SelectionReason;
  /** The stored choice was ignored because the user is no longer a member of it. */
  stored_unavailable: boolean;
}

const t = (v: string | null) => (v ? Date.parse(v) || 0 : 0);
const byAgeThenId = (a: WorkspaceCandidate, b: WorkspaceCandidate) =>
  t(a.joined_at) - t(b.joined_at) || a.workspace_id.localeCompare(b.workspace_id);

export function chooseWorkspace(candidates: readonly WorkspaceCandidate[], stored: string | null): WorkspaceChoice {
  const list = [...candidates].sort(byAgeThenId);
  const storedHit = stored ? list.find((c) => c.workspace_id === stored) : undefined;
  const stored_unavailable = !!stored && !storedHit;
  if (storedHit) return { workspace_id: storedHit.workspace_id, reason: "stored", stored_unavailable };
  if (!list.length) return { workspace_id: null, reason: "none", stored_unavailable };
  if (list.length === 1) return { workspace_id: list[0].workspace_id, reason: "only", stored_unavailable };
  const onboarded = list.find((c) => c.onboarding_completed === true);
  if (onboarded) return { workspace_id: onboarded.workspace_id, reason: "onboarded", stored_unavailable };
  const owned = list.find((c) => c.owned);
  if (owned) return { workspace_id: owned.workspace_id, reason: "owned", stored_unavailable };
  return { workspace_id: list[0].workspace_id, reason: "oldest", stored_unavailable };
}

/** Per USER (never shared between accounts), and it survives reloads, restarts and sign-out. */
export const activeWorkspaceStorageKey = (userId: string) => `agentory.activeWorkspace.v1.${userId}`;

export interface KeyValueStore { getItem(k: string): string | null; setItem(k: string, v: string): void }
export function readStoredWorkspace(store: KeyValueStore | null, userId: string): string | null {
  try { const v = store?.getItem(activeWorkspaceStorageKey(userId)); return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null; } catch { return null; }
}
export function writeStoredWorkspace(store: KeyValueStore | null, userId: string, workspaceId: string): void {
  try { store?.setItem(activeWorkspaceStorageKey(userId), workspaceId); } catch { /* storage unavailable */ }
}
