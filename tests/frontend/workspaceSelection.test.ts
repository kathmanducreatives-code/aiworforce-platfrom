// ACTIVE WORKSPACE + ONBOARDING GATE (Brain TEST acceptance, 2026-11-29: an onboarded LISA fixture
// owner was sent back to onboarding Step 1 — four workspaces from one signup, an unordered pick,
// provisioning on read errors, and a gate that read a failed Brain load as "not onboarded").
import { assert, assertEquals, assertFalse, assertRejects, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { activeWorkspaceStorageKey, chooseWorkspace, readStoredWorkspace, writeStoredWorkspace, type WorkspaceCandidate } from "../../src/lib/workspaceSelection.ts";
import { __resetWorkspaceResolution, resolveWorkspace, WorkspaceReadError } from "../../src/lib/workspaceResolve.ts";
import { onboardingGateDecision } from "../../src/lib/onboardingGateDecision.ts";

const USER = "aaaaaaaa-1111-4111-8111-111111111111";
const LISA = "88def1a7-a9b8-4445-9ea1-f42aece359bb";
const DUPS = ["3f97dbf7-4769-4736-bdfb-45dd190a6d1d", "596f4fd0-7c65-430f-8657-752b662b38d3", "b51a622e-5bb3-41eb-a8fd-a4d4313872c0"];
// The hosted state: four memberships created within milliseconds; only LISA is onboarded and it is
// NOT the oldest.
const HOSTED: WorkspaceCandidate[] = [
  { workspace_id: DUPS[0], name: "Owner's Workspace", role: "owner", joined_at: "2026-11-28T10:00:00.001Z", owned: true, onboarding_completed: false },
  { workspace_id: LISA, name: "LISA Fixture Lab", role: "owner", joined_at: "2026-11-28T10:00:00.003Z", owned: true, onboarding_completed: true },
  { workspace_id: DUPS[1], name: "Owner's Workspace", role: "owner", joined_at: "2026-11-28T10:00:00.002Z", owned: true, onboarding_completed: false },
  { workspace_id: DUPS[2], name: "Owner's Workspace", role: "owner", joined_at: "2026-11-28T10:00:00.004Z", owned: true, onboarding_completed: false },
];

class Mem { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } }

Deno.test("6. Accidental duplicates: with no stored choice the ONBOARDED workspace is selected, in any order", () => {
  for (const order of [HOSTED, [...HOSTED].reverse(), [HOSTED[2], HOSTED[3], HOSTED[0], HOSTED[1]]]) {
    assertEquals(chooseWorkspace(order, null), { workspace_id: LISA, reason: "onboarded", stored_unavailable: false });
  }
});

Deno.test("7. Legitimate multi-workspace: an intentional choice is kept, even an un-onboarded one; a stale one falls back deterministically", () => {
  assertEquals(chooseWorkspace(HOSTED, DUPS[1]).workspace_id, DUPS[1], "the user's own choice is never overridden");
  const gone = chooseWorkspace(HOSTED, "99999999-9999-4999-8999-999999999999");
  assertEquals([gone.workspace_id, gone.reason, gone.stored_unavailable], [LISA, "onboarded", true]);
  const twoDone = HOSTED.map((c) => ({ ...c, onboarding_completed: c.workspace_id === LISA || c.workspace_id === DUPS[2] }));
  assertEquals(chooseWorkspace(twoDone, null).workspace_id, LISA, "the OLDEST onboarded one, stably");
  assertEquals(chooseWorkspace([], null), { workspace_id: null, reason: "none", stored_unavailable: false });
});

Deno.test("3/4/5. The choice persists per user across refresh, browser/dev-server restart and sign-out → sign-in; other users never share it", () => {
  const store = new Mem();
  writeStoredWorkspace(store, USER, LISA);
  // A refresh / restart / new sign-in reads the same per-user key (localStorage survives all three).
  assertEquals(readStoredWorkspace(store, USER), LISA);
  assertEquals(chooseWorkspace(HOSTED, readStoredWorkspace(store, USER)).reason, "stored");
  assertEquals(readStoredWorkspace(store, "bbbbbbbb-2222-4222-8222-222222222222"), null);
  assert(activeWorkspaceStorageKey(USER).endsWith(USER));
  store.setItem(activeWorkspaceStorageKey(USER), "not-a-uuid");
  assertEquals(readStoredWorkspace(store, USER), null, "garbage is ignored");
  // A different localhost PORT is a different origin with empty storage: the fallback still picks LISA.
  assertEquals(chooseWorkspace(HOSTED, readStoredWorkspace(new Mem(), USER)).workspace_id, LISA);
});

// ── resolveWorkspace with an injected client ───────────────────────────────────────────────
function fakeDb(o: { members?: Array<Record<string, unknown>>; memberError?: boolean; brainError?: boolean; brains?: Record<string, boolean> }) {
  let members = [...(o.members ?? [])];
  const calls = { rpc: 0 };
  const db = {
    from(t: string) {
      const q: Record<string, unknown> = {};
      q.select = () => q; q.eq = () => q; q.order = () => q; q.in = () => q;
      q.then = (res: (v: unknown) => unknown) => {
        if (t === "workspace_members") return Promise.resolve(o.memberError ? { data: null, error: { message: "network down" } } : { data: members, error: null }).then(res);
        if (t === "company_brain") return Promise.resolve(o.brainError ? { data: null, error: { message: "timeout" } }
          : { data: members.map((m) => ({ workspace_id: m.workspace_id, onboarding_completed: o.brains?.[m.workspace_id as string] ?? false })), error: null }).then(res);
        return Promise.resolve({ data: [], error: null }).then(res);
      };
      return q;
    },
    async rpc(fn: string) {
      calls.rpc++;
      await new Promise((r) => setTimeout(r, 5));
      const id = `cccccccc-0000-4000-8000-${String(calls.rpc).padStart(12, "0")}`;
      members = [{ workspace_id: id, role: "owner", created_at: "2026-11-29T00:00:00Z", workspaces: { name: "New", created_by: USER } }];
      return { data: fn === "provision_workspace_for_user" ? id : null, error: null };
    },
  };
  return { db, calls };
}
const hostedMembers = HOSTED.map((c) => ({ workspace_id: c.workspace_id, role: "owner", created_at: c.joined_at, workspaces: { name: c.name, created_by: USER } }));

Deno.test("1/2. A new account: TEN concurrent resolutions make ONE provisioning call and all get the same workspace", async () => {
  __resetWorkspaceResolution();
  const { db, calls } = fakeDb({ members: [] });
  const out = await Promise.all(Array.from({ length: 10 }, () => resolveWorkspace(db, USER, null)));
  assertEquals(calls.rpc, 1);
  assertEquals(new Set(out.map((r) => r.workspace_id)).size, 1);
  assert(out[0].provisioned);
});

Deno.test("8. A failed membership read THROWS and never provisions a workspace (it used to create one)", async () => {
  __resetWorkspaceResolution();
  const { db, calls } = fakeDb({ memberError: true });
  await assertRejects(() => resolveWorkspace(db, USER, LISA), WorkspaceReadError);
  assertEquals(calls.rpc, 0, "no workspace is created on an error");
});

Deno.test("8. A failed Company Brain status read keeps the stored choice and never marks workspaces 'not onboarded'", async () => {
  __resetWorkspaceResolution();
  const { db, calls } = fakeDb({ members: hostedMembers, brainError: true });
  const r = await resolveWorkspace(db, USER, LISA);
  assertEquals([r.workspace_id, r.reason, calls.rpc], [LISA, "stored", 0]);
  assert(r.candidates.every((c) => c.onboarding_completed === null), "unknown, not false");
});

Deno.test("6. The hosted four-workspace account resolves to the LISA workspace; nothing is provisioned", async () => {
  __resetWorkspaceResolution();
  const { db, calls } = fakeDb({ members: hostedMembers, brains: { [LISA]: true } });
  const r = await resolveWorkspace(db, USER, null);
  assertEquals([r.workspace_id, r.reason, r.candidates.length, calls.rpc], [LISA, "onboarded", 4, 0]);
});

// ── the onboarding gate ────────────────────────────────────────────────────────────────────
const base = { authLoading: false, user: true, workspaceLoading: false, workspaceId: LISA, workspaceError: false,
  brainLoading: false, brainError: false, brain: { onboarding_completed: true }, path: "/dashboard",
  allowedPreOnboarding: new Set(["/onboarding/company-brain"]), bypass: false };
Deno.test("9. Loading states never redirect: auth, workspace and Brain loading all render a loader", () => {
  assertEquals(onboardingGateDecision({ ...base, authLoading: true }), "loading");
  assertEquals(onboardingGateDecision({ ...base, workspaceId: null, workspaceLoading: true }), "loading");
  assertEquals(onboardingGateDecision({ ...base, brain: null, brainLoading: true }), "loading");
  assertEquals(onboardingGateDecision({ ...base, brain: null }), "loading", "pending (e.g. the workspace just switched)");
});
Deno.test("8. A FAILED Brain read is an error with Retry — never a redirect to onboarding (the bug)", () => {
  assertEquals(onboardingGateDecision({ ...base, brain: null, brainError: true }), "error");
  assertEquals(onboardingGateDecision({ ...base, workspaceId: null, workspaceError: true }), "error");
});
Deno.test("Only a successful read saying 'not onboarded' redirects; completed always allows", () => {
  assertEquals(onboardingGateDecision(base), "allow");
  assertEquals(onboardingGateDecision({ ...base, brain: { onboarding_completed: false } }), "redirect_onboarding");
  assertEquals(onboardingGateDecision({ ...base, brain: { onboarding_completed: false }, path: "/onboarding/company-brain" }), "allow");
  assertEquals(onboardingGateDecision({ ...base, user: false }), "signed_out");
});

// ── the call sites that caused it ──────────────────────────────────────────────────────────
const read = (p: string) => Deno.readTextFile(new URL(`../../${p}`, import.meta.url));
Deno.test("Sign-in no longer picks an arbitrary Brain; the context resolves per user id; onboarded users skip the wizard", async () => {
  const auth = await read("src/pages/Auth.tsx");
  assertFalse(/from\('company_brain'\)\s*\.select\('onboarding_completed'\)\s*\.limit\(1\)/.test(auth), "no unfiltered single-Brain read");
  assertStringIncludes(auth, ".eq('onboarding_completed', true)");
  const ctx = await read("src/contexts/WorkspaceContext.tsx");
  assertStringIncludes(ctx, "}, [userId, authLoading, tick]);");
  assertFalse(ctx.includes("getCurrentWorkspaceId"), "the unordered resolver is gone from the context");
  const orch = await read("src/lib/orchestration.ts");
  assertFalse(/\.limit\(1\)\s*\.maybeSingle\(\);\s*\n\s*if \(error \|\| !data\) \{\s*\n\s*const \{ data: rpc \}/.test(orch), "no provisioning on a read error");
  const onboarding = await read("src/pages/OnboardingCompanyBrain.tsx");
  assertStringIncludes(onboarding, "brainRow?.onboarding_completed && !activated && searchParams.get('restart') !== '1'");
});
