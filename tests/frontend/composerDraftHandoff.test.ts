// The dashboard → Workforce Chat hand-off: one shared unsent draft, never a send.
import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  __resetComposerDraft, getComposerDraft, setComposerDraft, subscribeComposerDraft, setHandoffOrigin, takeHandoffOrigin,
} from "../../src/lib/chat/composerDraft.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("the draft is shared: text and the chosen specialist survive a hand-off and a return", () => {
  __resetComposerDraft();
  setComposerDraft({ text: "Find HVAC firms in Texas" });
  setComposerDraft({ agent: "atlas" });
  assertEquals(getComposerDraft(), { text: "Find HVAC firms in Texas", agent: "atlas" });
  setComposerDraft({ text: "" }); // a send clears it for both composers
  assertEquals(getComposerDraft(), { text: "", agent: "atlas" });
});

Deno.test("subscribers hear real changes only (no re-render storm for identical writes)", () => {
  __resetComposerDraft();
  let n = 0;
  const off = subscribeComposerDraft(() => { n++; });
  setComposerDraft({ text: "a" });
  setComposerDraft({ text: "a" });
  setComposerDraft({ agent: "auto" });
  off();
  setComposerDraft({ text: "b" });
  assertEquals(n, 1);
});

Deno.test("the entrance origin is read once", () => {
  __resetComposerDraft();
  setHandoffOrigin({ x: 10, y: 20 });
  assertEquals(takeHandoffOrigin(), { x: 10, y: 20 });
  assertEquals(takeHandoffOrigin(), null);
});

Deno.test("the store never sends: no transport, no chat command, no submit", () => {
  const src = read("src/lib/chat/composerDraft.ts");
  for (const banned of ["pilotChat", "chat:send", "dispatchEvent", "fetch(", "supabase"]) assert(!src.includes(banned), banned);
});

Deno.test("composer wiring: entry points hand off on intent (focus/click/typing/suggestion), never on hover; one listener", () => {
  const c = read("src/components/chat/workspace/ChatComposerPro.tsx");
  assertStringIncludes(c, "const shareDraft = listen || !!openOnFocus;");
  assertStringIncludes(c, "if (openOnFocus && mode === 'closed' && !restoringFocusRef.current) handOff();");
  assertStringIncludes(c, "if (openOnFocus) { handOff(); return; }");
  assert(!/onMouseEnter=\{[^}]*handOff|onPointerEnter|onMouseOver/.test(c), "hover never opens the chat");
  // the dashboard composer is an entry point and is NOT a second command listener
  const d = read("src/components/dashboard/v2/DashboardComposer.tsx");
  assertStringIncludes(d, "listen={false}");
  assertStringIncludes(d, "openOnFocus");
  // the hand-off focuses at once and puts the caret at the end; reduced motion is a plain fade
  assertStringIncludes(c, "el.focus({ preventScroll: true });");
  const ws = read("src/components/chat/workspace/ChatWorkspace.tsx");
  assertStringIncludes(ws, "useReducedMotion");
  assertStringIncludes(ws, "duration: reduceMotion ? 0.12 : 0.24");
});

Deno.test("desktop history is a docked column; Escape then closes the chat, not the sidebar", () => {
  const ws = read("src/components/chat/workspace/ChatWorkspace.tsx");
  assertStringIncludes(ws, "<Sheet open={!docked && historyOpen}");
  assertStringIncludes(ws, 'className="ag-chat-sidebar"');
  const ctx = read("src/contexts/ChatWorkspaceContext.tsx");
  assertStringIncludes(ctx, "if (historyOpenRef.current && !historyDockedRef.current) { setHistoryOpen(false); return; }");
});
