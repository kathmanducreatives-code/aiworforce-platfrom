// PRE-APIFY HOSTED ACCEPTANCE, the app side (2026-12-25): "Open in Workbench" from Signals did
// nothing, and a stolen auth lock was reported as a failed read. Pure and structural, no network.
import { assert, assertEquals, assertFalse, assertRejects } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { conversationBucket, openSelectionTarget, UNSCOPED_CONVERSATION } from "../../src/lib/workbench/workbenchSession.ts";
import { discoveryWorkbenchTarget } from "../../src/lib/strategyDiscovery.ts";
import { isAuthLockError, withAuthLockRetry } from "../../src/lib/authLockRetry.ts";

const src = (p: string) => Deno.readTextFileSync(new URL(`../../src/${p}`, import.meta.url));

Deno.test("Workbench: a discovery run opens its saved leads as the lead table; nothing saved, no button", () => {
  const run = { workbenchPlanId: "p1", written: 2, strategy: "apify_only" };
  const t = discoveryWorkbenchTarget(run)!;
  assertEquals([t.planId, t.panel.kind, t.panel.plan_id, t.panel.lead_count], ["p1", "lead_results", "p1", 2]);
  assertEquals(discoveryWorkbenchTarget({ ...run, written: 0 }), null);
  assertEquals(discoveryWorkbenchTarget({ ...run, workbenchPlanId: null }), null);
  assert(src("components/discovery/StrategyDiscoveryPanel.tsx").includes("openWorkbench({ ...workbenchTarget, conversationId })"));
});

Deno.test("Workbench: opened from another page it belongs to no chat, and is what the home view shows", () => {
  const t = openSelectionTarget({ chatClosed: true, selectionConversationId: null, activeConversationId: "old-chat" });
  assertEquals(t, { bucket: UNSCOPED_CONVERSATION, leaveChat: true });
  assertEquals(conversationBucket(null, null), t.bucket, "the home view (no conversation) reads the same bucket");
  // Inside a chat nothing changes.
  assertEquals(openSelectionTarget({ chatClosed: false, selectionConversationId: null, activeConversationId: "c" }), { bucket: "c", leaveChat: false });
  assertEquals(openSelectionTarget({ chatClosed: true, selectionConversationId: "own", activeConversationId: "c" }), { bucket: "own", leaveChat: false });
});

Deno.test("Workbench: opening it also opens the workspace, and restoring the last chat does not hide it", () => {
  const ctx = src("contexts/ChatWorkspaceContext.tsx");
  const body = ctx.slice(ctx.indexOf("const openWorkbench = useCallback"), ctx.indexOf("const closeWorkbench = useCallback"));
  assert(/setMode\(\(m\) => \(m === 'closed' \? 'fullscreen' : m\)\)/.test(body));
  assert(/if \(workbenchOpen && selectedOutput\) \{ restoredOnceRef\.current = true; return; \}/.test(src("components/chat/workspace/ChatWorkspace.tsx")));
});

Deno.test("auth lock: a stolen lock is retried, in both shapes it arrives in; a real failure is not", async () => {
  const stolen = "Lock \"lock:sb-x-auth-token\" was released because another request stole it";
  assert(isAuthLockError(new Error(stolen)));
  assert(isAuthLockError({ message: `AbortError: ${stolen}`, code: "" }), "PostgREST returns a plain object");
  assert(isAuthLockError(Object.assign(new Error("x"), { isAcquireTimeout: true })));
  assertFalse(isAuthLockError({ message: "permission denied for table tasks" }));
  let n = 0;
  assertEquals(await withAuthLockRetry(() => ++n < 3 ? Promise.reject(new Error(stolen)) : Promise.resolve("ok"), [0, 0]), "ok");
  assertEquals(n, 3);
  n = 0;
  await assertRejects(() => withAuthLockRetry(() => { n++; return Promise.reject(new Error("permission denied")); }, [0, 0]), Error, "permission denied");
  assertEquals(n, 1);
});

Deno.test("auth lock: no auth listener awaits (auth-js may hold the lock while it calls them), and a stolen lock never signs out", () => {
  for (const f of ["pages/Auth.tsx", "hooks/useAuth.tsx", "contexts/WorkspaceContext.tsx", "hooks/useCreditBalance.ts", "hooks/useAuthReady.ts", "pages/ResetPassword.tsx"]) {
    assertFalse(/onAuthStateChange\(\s*async/.test(src(f)), f);
  }
  const auth = src("hooks/useAuth.tsx");
  assert(auth.indexOf("if (isAuthLockError(error))") > 0 && auth.indexOf("if (isAuthLockError(error))") < auth.indexOf("await supabase.auth.signOut();"));
  assert(src("hooks/useAgentVisualStates.ts").includes("withAuthLockRetry(() => Promise.all([fetchLiveTasks("));
});
