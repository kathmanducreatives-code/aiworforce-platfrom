// A NEW ACCOUNT'S FIRST RESEARCH: ten credits, once per person (owner decision,
// 2026-12-30). Off unless FIRST_RESEARCH_CREDITS=true.
//
// Once per PERSON, recorded on the sign-in account (`app_metadata`, which only
// the service role can write). A workspace cannot carry the record: its members
// may delete it, and its ledger with it, or rewrite its creator and date.
//
// The credits go through the existing `credits_grant`, whose key makes a second
// grant to the same workspace a replay. The mark is written first: a crash
// between the two leaves the person able to finish in that workspace only.

export const FIRST_RESEARCH_CREDITS = 10;
export const FIRST_RESEARCH_KEY = "first-research";
export const FIRST_RESEARCH_ENV = "FIRST_RESEARCH_CREDITS";
/** Signup is open: the most new accounts funded in one UTC day. */
export const FIRST_RESEARCH_PER_DAY = 50;
const NEW_ACCOUNT_MS = 30 * 86_400_000;

export interface FirstResearchPerson { id: string; email_confirmed_at?: string | null; created_at?: string | null; app_metadata?: Record<string, unknown> | null }
export interface FirstResearchDeps {
  enabled: boolean;
  now: () => number;
  /** Any credit movement at all in this workspace. */
  hasLedger: (workspaceId: string) => Promise<boolean>;
  onboarded: (workspaceId: string) => Promise<boolean>;
  grantedSince: (iso: string) => Promise<number>;
  mark: (userId: string, mark: { workspace_id: string; at: string }) => Promise<void>;
  grant: (workspaceId: string, amount: number, key: string, reason: string) => Promise<boolean>;
}
export interface FirstResearchInput { person: FirstResearchPerson; role: string | null; workspaceId: string }

/** Whether this person's first research would be paid for here. Any failed read means no. */
export async function firstResearchOffer(i: FirstResearchInput, d: FirstResearchDeps): Promise<number> {
  if (!d.enabled || i.role !== "owner" || !i.person.email_confirmed_at) return 0;
  const created = Date.parse(i.person.created_at ?? "");
  if (!Number.isFinite(created) || d.now() - created > NEW_ACCOUNT_MS) return 0;
  const mark = i.person.app_metadata?.first_research as { workspace_id?: string } | undefined;
  if (mark && mark.workspace_id !== i.workspaceId) return 0;
  try {
    if (await d.hasLedger(i.workspaceId) || await d.onboarded(i.workspaceId)) return 0;
    const day = new Date(d.now()).toISOString().slice(0, 10);
    if (await d.grantedSince(`${day}T00:00:00.000Z`) >= FIRST_RESEARCH_PER_DAY) return 0;
  } catch { return 0; }
  return FIRST_RESEARCH_CREDITS;
}

/** Add the credits when they are due. Called once the person has authorized the reading, never before. */
export async function grantFirstResearch(i: FirstResearchInput, d: FirstResearchDeps): Promise<number> {
  const amount = await firstResearchOffer(i, d);
  if (!amount) return 0;
  try {
    await d.mark(i.person.id, { workspace_id: i.workspaceId, at: new Date(d.now()).toISOString() });
    return await d.grant(i.workspaceId, amount, FIRST_RESEARCH_KEY, "First company research, new account") ? amount : 0;
  } catch (e) {
    // The other of two simultaneous requests may have granted it: the ledger decides, at reservation.
    console.warn("first research credits not granted", String(e).slice(0, 120));
    return 0;
  }
}
