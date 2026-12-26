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

Deno.test("one page-header pattern: every header draws from the same workspace-page styles", () => {
  const dept = read("src/components/layout/department/DepartmentHeader.tsx");
  const shared = read("src/components/shared/PageHeader.tsx");
  for (const cls of ["ws-title", "ws-sub"]) assert(dept.includes(cls) && shared.includes(cls), cls);
  for (const p of ["Signals", "Content", "AwaitingYou"]) assert(read(`src/pages/${p}.tsx`).includes("<DepartmentHeader"), p);
  assert(read("src/components/leads/library/LibraryHeader.tsx").includes("<DepartmentHeader"), "Lead Library");
  assert(shared.includes('aria-label="Breadcrumb"') && shared.includes('aria-current="page"'), "breadcrumbs stay navigable");
});

Deno.test("Stage E: search and chat live in the sidebar; no bar sits above the page and nothing floats", () => {
  const layout = read("src/components/MainLayout.tsx");
  assert(!layout.includes("CommandDock"), "the floating dock is gone from the shell");
  assert(!/<(CommandBar|ChatLauncher)\b/.test(layout), "no global strip above the page");
  const sidebar = read("src/components/Sidebar.tsx");
  assert(sidebar.includes("<CommandBar onOpen={onOpenCommandPalette} />"), "desktop: search is in the sidebar");
  assert(sidebar.includes('data-tour="command-dock"') && sidebar.includes("Workforce Chat"), "desktop: so is Workforce Chat, with the tour's anchor");
  assert(read("src/components/MobileHeader.tsx").includes("<ChatLauncher"), "mobile: an icon in the header");
  const launcher = read("src/components/dock/ChatLauncher.tsx");
  assert(launcher.includes("chat.open()") && launcher.includes("⌘J"), "it only opens the chat, and says how to from the keyboard");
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

Deno.test("Stage F: Lead Library tabs never overlap the toolbar on phones", () => {
  assert(!read("src/components/leads/library/Toolbar.tsx").includes("DepartmentTabs"), "tabs have a row of their own");
  const css = read("src/styles/workspace-page.css");
  assert(/\.ws-tab \{[^}]*flex-shrink: 0[^}]*white-space: nowrap/.test(css), "a tab label never wraps under its neighbour");
  assert(/\.ws-tabs \{[^}]*overflow-x: auto/.test(css), "a long row scrolls");
});
