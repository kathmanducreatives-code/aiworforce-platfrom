import { assert, assertEquals } from "jsr:@std/assert@1";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("MainLayout mounts the backdrop once; no page mounts its own", () => {
  const layout = read("src/components/MainLayout.tsx");
  assertEquals(layout.match(/<AmbientBackdrop /g)?.length, 1);
  for (const page of ["Dashboard", "Signals", "Content", "LeadLibrary"]) {
    const src = read(`src/pages/${page}.tsx`);
    assert(!/AmbientBackdrop|CommandBackdrop|DashboardAurora/.test(src), `${page} mounts no backdrop`);
  }
  // The dashboard canvas is transparent, so the shared light shows through it.
  const glass = read("src/styles/agentory-glass.css");
  const canvas = glass.slice(glass.indexOf(".ag-emerald-canvas {"), glass.indexOf("}", glass.indexOf(".ag-emerald-canvas {")));
  assert(!/background/.test(canvas), "the canvas paints no background");
});

Deno.test("the light moves slowly, by position and slight strength only, and holds still for reduced motion and hidden tabs", () => {
  const tsx = read("src/components/layout/AmbientBackdrop.tsx");
  assert(!/requestAnimationFrame|setInterval|framer-motion|motion\.div/.test(tsx), "no JS animation");
  assert(tsx.includes("visibilitychange") && tsx.includes("data-paused"));
  const css = read("src/styles/agentory-ambient.css");
  const durations = [...css.matchAll(/animation:\s*[\w-]+\s+(\d+)s/g)].map((m) => Number(m[1]));
  assertEquals(durations.length, 2, "only the two light layers move");
  for (const d of durations) assert(d >= 40 && d <= 60, `loop ${d}s is 40–60s`);
  for (const kf of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)) {
    // Both are compositor-only. The dimming is small enough that any moment looks like the still page.
    for (const m of kf[1].matchAll(/([a-z-]+):/g)) assert(["transform", "opacity"].includes(m[1]), m[1]);
    for (const m of kf[1].matchAll(/opacity:\s*([\d.]+)/g)) assert(Number(m[1]) >= 0.85, `opacity ${m[1]} would read as a pulse`);
    assert(/0%, 100% \{/.test(kf[1]), "a loop ends where it began");
  }
  assert(css.lastIndexOf("@media (prefers-reduced-motion: no-preference)", css.indexOf("animation:")) !== -1);
  assert(!/filter:\s*blur/.test(css), "no live blur on the backdrop");
});

Deno.test("glass is passive: no material or card paints a light, sheen or gradient of its own", () => {
  const strip = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/[^\n;{]*mask[^;]*;/g, "").replace(/\n\[data-theme='light'\] \{[\s\S]*?\n\}/g, "");
  const css = strip(read("src/styles/refined-titanium.css"));
  // the one gradient left is a flat two-pixel rail: linear-gradient(teal, the same teal)
  assertEquals([...css.matchAll(/(linear|radial|conic)-gradient\(([^)]*)\)/g)].map((m) => m[2]), ["#4ac2a5, #4ac2a5"]);
  const foundation = strip(read("src/styles/agentory-foundation.css"));
  for (const m of foundation.matchAll(/--(?:glass|ag-ti)-[\w-]+:([^;]*);/g)) assert(!/gradient|saturate/.test(m[1]), m[0]);
  assert(!/gradient\(/.test(strip(read("src/styles/agentory-glass.css"))));
  const dash = strip(read("src/components/dashboard/v2/premium-dashboard.css"));
  for (const m of dash.matchAll(/\.pd-(?:agent|command)[^{}]*\{[^}]*\}/g)) assert(!/gradient\(/.test(m[0]), m[0].slice(0, 120));
  for (const f of ["agents/agent-portrait.css", "agents/agent-depth-card.css", "signals/dossier/dossier.css"]) assert(!/radial-gradient/.test(strip(read(`src/components/${f}`))), f);
});

Deno.test("navigation glass shows real smoke, only behind itself, and is solid where glass is not available", () => {
  const ambient = read("src/styles/agentory-ambient.css"), foundation = read("src/styles/agentory-foundation.css");
  const sidebar = read("src/components/nav/sidebar.css"), chat = read("src/components/chat/workspace/ChatWorkspace.tsx");
  // the smoke is exactly as wide as the glass in front of it, so the page beside it does not change
  const px = (css: string, re: RegExp) => css.match(re)?.[1];
  assertEquals(px(ambient, /smoke\[data-rail='open'\] \{ width: (\d+)px/), px(sidebar, /--sb-w: (\d+)px/));
  assertEquals(px(ambient, /smoke\[data-rail='collapsed'\] \{ width: (\d+)px/), px(sidebar, /--sb-w-collapsed: (\d+)px/));
  assertEquals(px(foundation, /data-history='docked'\]::before \{ width: (\d+)px/), px(chat, /animate=\{\{ width: (\d+), opacity: 1 \}\}/));
  assert(/isMobile \? undefined : isSidebarCollapsed \? 'collapsed' : 'open'/.test(read("src/components/MainLayout.tsx")), "no smoke without a sidebar");
  // one material for both, and neither paints over it
  assert(read("src/components/Sidebar.tsx").includes('className="sb ag-smoked"') && chat.includes('className="ag-chat-sidebar ag-smoked"'));
  const dark = sidebar.slice(sidebar.indexOf(".sb {"), sidebar.indexOf("}", sidebar.indexOf(".sb {")));
  assert(!/background|backdrop-filter/.test(dark.replace(/\/\*[\s\S]*?\*\//g, "").replace(/--[\w-]+:[^;]*;/g, "")), "the sidebar has no fill of its own");
  assert(/@supports not \(\(backdrop-filter[^{]*\{ :root \{ --glass-nav: rgb\([\d ]+ \/ 0\.9\d\)/.test(foundation), "solid without backdrop-filter");
  assert(/prefers-reduced-transparency: reduce\) \{ :root \{ --glass-nav: #\w{6}; --glass-sheet: #\w{6}; --glass-blur: none/.test(foundation), "solid when asked for");
});

Deno.test("cards, composers, menus and sheets are the sidebar's glass at different strengths, from one set of tokens", () => {
  const foundation = read("src/styles/agentory-foundation.css"), base = read("src/index.css");
  const alpha = (t: string) => Number(foundation.match(new RegExp(`--glass-${t}: rgb\\([\\d ]+ / ([\\d.]+)\\)`))![1]);
  // the nearer a surface is, and the more there is to read on it, the denser its film
  assert(alpha("nav") < alpha("card") && alpha("card") < alpha("command") && alpha("command") < alpha("float"));
  // each has a solid form for browsers without blur and for people who ask for less transparency, and no haze then
  const solid = foundation.match(/@supports not[^\n]*/)![0], asked = foundation.match(/@media \(prefers-reduced-transparency[^\n]*/)![0];
  for (const t of ["nav", "sheet", "card", "card-lift", "command", "float"]) {
    assert(new RegExp(`--glass-${t}: rgb\\([\\d ]+ / 0\\.9\\d\\)`).test(solid), `${t} without blur`);
    assert(new RegExp(`--glass-${t}: #\\w{6}`).test(asked), `${t} when asked for`);
  }
  assert(asked.includes("--glass-haze: none") && asked.includes("--glass-float-blur: none"));
  // the shared primitives use the material, so a new menu, dialog or sheet has it without styling
  const layer = (sel: string) => base.slice(base.indexOf(`  ${sel} {`), base.indexOf("}", base.indexOf(`  ${sel} {`)));
  assert(layer(".ag-float").includes("var(--glass-float-blur)") && layer(".ag-sheet").includes("var(--glass-sheet)"));
  assert(read("src/components/ui/sheet.tsx").includes("ag-sheet") && read("src/components/ui/dialog.tsx").includes("ag-float ag-edge-light"));
  // reading surfaces are not glass
  for (const f of ["analytics/analytics.css", "leads/library/library.css"]) assert(!/--glass-haze|ag-smoked--card/.test(read(`src/components/${f}`)), f);
  assert(!/--glass-haze/.test(read("src/components/dashboard/v2/intelligence.css")), "the charts' card stays plain");
});
