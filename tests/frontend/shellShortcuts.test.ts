import { assert } from "jsr:@std/assert@1";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("Cmd+K is the command palette's alone; the chat toggles on Cmd+J", () => {
  const ctx = read("src/contexts/ChatWorkspaceContext.tsx");
  assert(/e\.key\.toLowerCase\(\) === 'j'/.test(ctx), "chat toggles on Cmd/Ctrl+J");
  assert(!/e\.key\.toLowerCase\(\) === 'k'|e\.key === 'k'/.test(ctx), "the chat never claims Cmd+K");
  const palette = read("src/components/shared/CommandPalette.tsx");
  assert(/\(e\.metaKey \|\| e\.ctrlKey\) && e\.key === 'k'/.test(palette), "the palette owns Cmd+K");
  assert(palette.includes("Open Workforce Chat") && palette.includes("chat.open()"), "the chat is one entry away in the palette");
  assert(read("src/components/dock/CommandBar.tsx").includes("⌘K"), "the top bar's hint stays true");
});

Deno.test("one page-header pattern: shared PageHeader keeps the department header's proportions", () => {
  const dept = read("src/components/layout/department/DepartmentHeader.tsx");
  const shared = read("src/components/shared/PageHeader.tsx");
  for (const cls of ["text-[10.5px] font-semibold uppercase tracking-[0.2em] text-emerald-300/60", "mt-1 text-[24px] font-semibold leading-tight tracking-[-0.015em]", "mt-1 max-w-[62ch] text-[13.5px] leading-relaxed text-muted-foreground/80"]) {
    assert(dept.includes(cls) && shared.includes(cls), cls);
  }
  assert(shared.includes('aria-label="Breadcrumb"') && shared.includes('aria-current="page"'), "breadcrumbs stay navigable");
});
