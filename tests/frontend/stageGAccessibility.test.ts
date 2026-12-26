// Stage G — accessibility and responsive fixes found by the in-browser audit (contrast, names,
// dialog titles, focus, phone layouts). Each test pins one fix so it cannot quietly regress.
import { assert } from "jsr:@std/assert@1";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

function* walk(dir: URL): Generator<URL> {
  for (const e of Deno.readDirSync(dir)) {
    const u = new URL(e.name + (e.isDirectory ? "/" : ""), dir);
    if (e.isDirectory) yield* walk(u); else if (e.name.endsWith(".tsx") && !e.name.includes(".test.")) yield u;
  }
}

Deno.test("contrast: in-app text never uses the sub-4.5:1 greys", () => {
  // #737373 (neutral-500) measured 3.8–4.2:1 and muted-foreground at ≤80% opacity 3.4–4.3:1 on the app's surfaces.
  const BAD = /\btext-(neutral-500|neutral-600)\b(?!\/)|\btext-muted-foreground\/(40|50|55|60|65|70|75|80)\b/;
  const offenders: string[] = [];
  for (const u of walk(new URL("../../src/", import.meta.url))) {
    if (/\/(landing|dev)\//.test(u.pathname)) continue;
    const m = Deno.readTextFileSync(u).match(BAD);
    if (m) offenders.push(`${u.pathname.split("/src/")[1]}: ${m[0]}`);
  }
  assert(offenders.length === 0, "use text-[var(--ag-fg-3)] (5.8:1) instead:\n" + offenders.join("\n"));
  assert(read("src/index.css").includes("color: var(--ag-fg-3); /* was #5a6068"), ".font-label meets AA");
  assert(read("tailwind.config.ts").includes("'text-tertiary': '#858B96'"), "text-tertiary = --ag-fg-3");
});

Deno.test("every dialog and drawer has a title screen readers announce", () => {
  for (const f of [
    "src/components/lead-scraper/CandidateDetailModal.tsx", "src/components/workflows/WorkflowConfigPanel.tsx",
    "src/components/icp/ProfileDetailModal.tsx", "src/components/icp/ICPCandidateModal.tsx",
    "src/components/ui/sidebar.tsx",
  ]) assert(read(f).includes("DialogPrimitive.Title"), `${f}: Radix needs a Title`);
  assert(read("src/components/signals/dossier/DossierPanel.tsx").includes("<SheetTitle"), "the signal and company panels are named too");
});

Deno.test("icon-only controls and fields have accessible names", () => {
  const mobile = read("src/components/MobileHeader.tsx");
  for (const n of ["Open navigation menu", "Search and commands", "Close navigation menu"]) assert(mobile.includes(`aria-label="${n}"`), n);
  assert(read("src/components/shared/NotificationCenter.tsx").includes("`Notifications, ${unreadCount} unread`"));
  const wf = read("src/pages/Workflows.tsx");
  for (const n of ["Search workflows", "Filter by department", "Sort workflows"]) assert(wf.includes(`aria-label="${n}"`), n);
  assert(read("src/components/leads/library/Toolbar.tsx").includes('aria-label="Search leads"'));
  assert(read("src/components/signals/radar/LisaPanel.tsx").includes("aria-label={`Message ${agentName}"));
});

Deno.test("ids stay unique when a workflow card renders twice", () => {
  const t = read("src/components/workflows/WorkflowThumbnail.tsx");
  assert(t.includes("useId()") && !t.includes("id={`wf-grid-${workflow.id}`}"));
});

Deno.test("the dashboard composer shows keyboard focus", () => {
  // Stage G: the glass card rules once out-ranked the composer's focus style, so focus was invisible.
  // The command surface (Spatial Emerald × Titanium Glass) draws its own focus line and halo.
  const css = read("src/components/dashboard/v2/premium-dashboard.css");
  assert(css.includes(".pd-command__surface:focus-within {") && css.includes("var(--tg-focus-line)"));
});

Deno.test("phones: department pages keep everything on screen and nothing floats", () => {
  const shell = read("src/components/layout/DepartmentWorkspaceShell.tsx");
  assert(shell.includes("cn(DEPT_ACTION, SECONDARY_ACTION, 'hidden lg:inline-flex')"), "desktop rail toggle stays hidden on phones");
  assert(shell.includes("cn(DEPT_ACTION, SECONDARY_ACTION, 'lg:hidden')") && shell.includes("setMobileRailOpen(true)"), "header opens the agent drawer");
  assert(!shell.includes("fixed bottom-24") && !shell.includes("SheetTrigger"), "no floating chat button over the page");
  assert(shell.includes("max-sm:grid max-sm:grid-cols-2") && shell.includes("'sm:truncate'"), "metrics: 2×2 with full labels");
  assert(/\.ws-actions \{[^}]*flex-wrap: wrap/.test(read("src/styles/workspace-page.css")), "header actions wrap instead of running off-screen");
  // Signals (Midnight Emerald): the brief stacks to one column on narrow screens instead of squeezing.
  assert(read("src/components/signals/radar/radar.css").includes("@media (max-width: 900px) { .rd-brief { grid-template-columns: 1fr; } }"));
  assert(read("src/components/leads/library/MetricStrip.tsx").includes("max-sm:overflow-x-auto") , "lead stages scroll instead of shrinking to initials");
});
