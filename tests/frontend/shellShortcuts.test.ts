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

Deno.test("Stage E: one compact chat launcher replaces the floating composer", () => {
  const layout = read("src/components/MainLayout.tsx");
  assert(!layout.includes("CommandDock"), "the floating dock is gone from the shell");
  assert(/<CommandBar onOpen=\{\(\) => setCommandOpen\(true\)\} \/>\s*<ChatLauncher \/>/.test(layout), "desktop: the launcher sits beside the ⌘K bar in the top bar");
  assert(read("src/components/MobileHeader.tsx").includes("<ChatLauncher compact />"), "mobile: an icon in the header, nothing floating");
  const launcher = read("src/components/dock/ChatLauncher.tsx");
  assert(launcher.includes("chat.open()") && launcher.includes("⌘J"), "it only opens the chat, and says how to from the keyboard");
  assert(launcher.includes('data-tour="command-dock"'), "the product tour keeps its anchor");
  assert(!/className="[^"]*\bfixed\b/.test(launcher), "the launcher never floats over content");
  const ctx = read("src/contexts/ChatWorkspaceContext.tsx");
  assert(ctx.includes("e.key === '\\\\'"), "the old dock's Cmd+\\ still opens the chat");
});

Deno.test("Stage E: no placeholder roster or fake activity behind the palette", () => {
  const palette = read("src/components/shared/CommandPalette.tsx");
  assert(!palette.includes("dockAgents") && palette.includes("PUBLIC_AGENT_LIST"), "the palette names agents from the registry");
  assert(palette.includes("<AgentPortrait agentId={reply.agent.id}"), "replies show the shared portrait, not an initial on a gradient");
  for (const gone of ["src/data/dockAgents.ts", "src/components/dock/OperativeDock.tsx", "src/components/dock/CommandDock.tsx"]) {
    let exists = true;
    try { read(gone); } catch { exists = false; }
    assert(!exists, `${gone} stays deleted`);
  }
});

Deno.test("Stage E: small repeated controls carry no backdrop blur", () => {
  const css = read("src/index.css");
  const btn = css.slice(css.indexOf("  .ag-btn {"), css.indexOf("}", css.indexOf("  .ag-btn {")));
  assert(!/backdrop-filter/.test(btn), ".ag-btn");
  const pd = read("src/components/dashboard/v2/premium-dashboard.css");
  for (const sel of [".pd-chip {", ".pd-agent__action {"]) {
    const rule = pd.slice(pd.indexOf(sel), pd.indexOf("}", pd.indexOf(sel)));
    assert(!/backdrop-filter:/.test(rule), sel);
  }
});

Deno.test("Stage F: Lead Library tabs never overlap the sort row on phones", () => {
  const toolbar = read("src/components/leads/library/Toolbar.tsx");
  assert(toolbar.includes('className="basis-full min-w-0 sm:basis-0 sm:flex-1"'), "tabs take their own row below sm");
  assert(read("src/components/layout/department/DepartmentTabs.tsx").includes("shrink-0 whitespace-nowrap"), "a tab label never wraps under its neighbour");
});
