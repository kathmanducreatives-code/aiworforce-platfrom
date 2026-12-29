// PHASE A, THE PAGE: who may act, what approval needs, and what is said when something is not saved.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { SCRIBE_ACTIONS, studioActions, studioStrategyOf, VIEWER_REASON } from "../../src/lib/content/contentStudioModel.ts";
import { checkContent } from "../../supabase/functions/_shared/contentChecks.ts";
import { validateScribePlan } from "../../supabase/functions/_shared/contentFormats.ts";

const read = (p: string) => Deno.readTextFile(new URL(`../../${p}`, import.meta.url));
const base = { status: "draft", body: "Text", dirtyBody: false, dirtyBrief: false, assetCount: 1, busy: false };

Deno.test("a viewer is offered no action that changes or spends, in any state", () => {
  for (const status of ["draft", "approved", "archived"]) for (const body of ["", "Text"]) {
    const a = studioActions({ ...base, status, body, dirtyBody: true, canEdit: false });
    for (const [k, v] of Object.entries(a)) { assertEquals(v.enabled, false, `${status} ${k}`); assertEquals(v.reason, VIEWER_REASON); }
  }
  assert(studioActions(base).approve.enabled, "an editor is not affected");
});

Deno.test("Approve waits for every problem to be fixed and every warning to be accepted", () => {
  assertEquals(studioActions({ ...base, blockers: 1 }).approve.enabled, false);
  assertEquals(studioActions({ ...base, openWarnings: 2 }).approve.enabled, false);
  assertStringIncludes(studioActions({ ...base, blockers: 1, openWarnings: 1 }).approve.reason!, "Fix");
  assert(studioActions({ ...base, blockers: 0, openWarnings: 0 }).approve.enabled);
});

Deno.test("the browser never approves by itself, and sends the version it is showing", async () => {
  const svc = await read("src/lib/content/contentService.ts");
  assert(!/status:\s*['"]approved['"]/.test(svc.replace(/decision: 'approved'/g, "")));
  assertStringIncludes(svc, "versionId: item.current_version_id, acknowledged");
  const page = await read("src/pages/Content.tsx");
  assertStringIncludes(page, "approveContent(studioItem, acknowledged)");
  const ed = await read("src/components/content/ContentStudioEditor.tsx");
  assertStringIncludes(ed, "useEffect(() => { setAccepted([]); setRefused(null); }, [item.id, item.current_version_id]);");
});

Deno.test("text that could not be saved is shown to copy, and a failed load is not an empty list", async () => {
  const gen = await read("src/lib/content/generateContentDraft.ts");
  assertStringIncludes(gen, "unsavedText: res.unsaved_text ?? null");
  const page = await read("src/pages/Content.tsx");
  assert(page.includes("setLostText(res.unsavedText)") && page.includes("{draftsError && ("));
  const hook = await read("src/hooks/useContentItems.ts");
  assertStringIncludes(hook, "if (!err) setItems(rows);");
  assertStringIncludes(await read("src/components/content/ContentStudioEditor.tsx"), "navigator.clipboard.writeText");
});

Deno.test("every page write says which version it was made from, and revises the text on screen", async () => {
  const svc = await read("src/lib/content/contentService.ts");
  assertEquals(svc.split("baseVersionId: item.current_version_id").length - 1, 2);
  assertStringIncludes(svc, "revisionBase({ body: item.body, metadata: item.metadata })");
});

Deno.test("'3 alternatives' gives choices beside the post, not three hooks inside it", () => {
  const ask = SCRIBE_ACTIONS.find((a) => a.id === "alternatives")!.revision!;
  assert(/alternative_hooks/.test(ask) && /exactly as it is/.test(ask));
  const v = validateScribePlan({
    strategy: { content_format: "text", format_reason: "a", objective: "b", audience: "c", core_insight: "d", angle: "e", hook: "f", alternative_hooks: ["One", " ", "Two", 3] },
    artifact: { format: "text", hook: "f", body: "Body", cta: null },
  }, { surface: "linkedin_post" });
  assert(v.ok);
  const st = studioStrategyOf({ id: "1", status: "draft", format: "linkedin_post", title: "t", body: "b", source: null, source_type: "idea", source_signal_id: null, current_version_id: null, metadata: { content_strategy: v.strategy, content_format: "text" } });
  assertEquals(st.alternative_hooks, ["One", "Two"]);
  const f = checkContent({ body: "A) One\nB) Two\nC) Three\n\nThe post.", surface: "linkedin_post", relationship: "none", brain: null, brainRead: true });
  assert(f.some((x) => x.code === "alternatives_left_in" && x.severity === "block"));
});

Deno.test("nothing promises scheduling or performance learning that does not exist", async () => {
  const cap = await read("src/lib/workflows/capabilities.ts");
  const cal = cap.slice(cap.indexOf("id: 'content_calendar'"));
  assertStringIncludes(cal.slice(0, cal.indexOf("},")), "enabled: false");
  assert(!(await read("src/components/landing/employees.ts")).includes("CONTENT CALENDAR"));
});
