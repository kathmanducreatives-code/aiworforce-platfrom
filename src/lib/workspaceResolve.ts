// Resolve the signed-in user's workspaces and the active one (Brain TEST acceptance, 2026-11-29).
//
// Two defects fixed here, both in the old getCurrentWorkspaceId():
//   • ANY read error (a network blip, an aborted request) was treated as "this user has no
//     workspace" and called provision_workspace_for_user — which then created yet another
//     workspace. Now a failed read is an ERROR the caller shows with a Retry; provisioning happens
//     only when the read SUCCEEDED and returned no membership.
//   • Concurrent callers (React effects re-running at sign-in) each provisioned. Now one request
//     per user is in flight at a time (single-flight), and the database serialises provisioning too
//     (migration 20261129130000).
// The client is passed in, so this is testable without a browser.
import { chooseWorkspace, type WorkspaceCandidate, type WorkspaceChoice } from "./workspaceSelection";

export class WorkspaceReadError extends Error {
  constructor(message: string) { super(message); this.name = "WorkspaceReadError"; }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- a Supabase client or a test fake
type Db = { from(t: string): any; rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }> };

export interface WorkspaceResolution extends WorkspaceChoice {
  candidates: WorkspaceCandidate[];
  provisioned: boolean;
}

async function readCandidates(db: Db, userId: string): Promise<WorkspaceCandidate[]> {
  const { data, error } = await db.from("workspace_members")
    .select("workspace_id, role, created_at, workspaces(name, created_by)")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) throw new WorkspaceReadError((error as { message?: string }).message ?? "workspace memberships could not be read");
  const rows = (data ?? []) as Array<{ workspace_id: string; role: string | null; created_at: string | null;
    workspaces?: { name?: string | null; created_by?: string | null } | null }>;
  if (!rows.length) return [];
  const ids = rows.map((r) => r.workspace_id);
  // Onboarding status, for the fallback only. A failed read is NOT "incomplete": it is unknown.
  const brains = await db.from("company_brain").select("workspace_id, onboarding_completed").in("workspace_id", ids);
  const done = new Map<string, boolean>();
  if (!brains.error) for (const b of (brains.data ?? []) as Array<{ workspace_id: string; onboarding_completed: boolean | null }>) done.set(b.workspace_id, !!b.onboarding_completed);
  return rows.map((r) => ({
    workspace_id: r.workspace_id, name: r.workspaces?.name ?? null, role: r.role, joined_at: r.created_at,
    owned: r.workspaces?.created_by === userId,
    onboarding_completed: brains.error ? null : (done.get(r.workspace_id) ?? false),
  }));
}

const inFlight = new Map<string, Promise<WorkspaceResolution>>();

/** Single-flight per user: concurrent callers share one resolution (and at most one provisioning call). */
export function resolveWorkspace(db: Db, userId: string, stored: string | null): Promise<WorkspaceResolution> {
  const key = `${userId}:${stored ?? ""}`;
  const running = inFlight.get(key);
  if (running) return running;
  const p = (async (): Promise<WorkspaceResolution> => {
    let candidates = await readCandidates(db, userId);
    let provisioned = false;
    if (!candidates.length) {
      const { data, error } = await db.rpc("provision_workspace_for_user", { _user_id: userId });
      if (error || typeof data !== "string") throw new WorkspaceReadError("your workspace could not be created — retry");
      provisioned = true;
      candidates = await readCandidates(db, userId);
      if (!candidates.length) candidates = [{ workspace_id: data, name: null, role: "owner", joined_at: null, owned: true, onboarding_completed: false }];
    }
    return { ...chooseWorkspace(candidates, stored), candidates, provisioned };
  })();
  inFlight.set(key, p);
  p.then(() => inFlight.delete(key), () => inFlight.delete(key));
  return p;
}

/** Test seam: forget in-flight resolutions. */
export function __resetWorkspaceResolution() { inFlight.clear(); }
