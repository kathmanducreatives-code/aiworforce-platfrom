import { assert, assertEquals } from "jsr:@std/assert@1";
import { backdropFor } from "../../src/components/layout/AmbientBackdrop.tsx";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("one backdrop: the route picks where the light falls", () => {
  assertEquals(backdropFor("/dashboard"), "dashboard");
  assertEquals(backdropFor("/leads"), "leads");
  assertEquals(backdropFor("/signals"), "signals");
  assertEquals(backdropFor("/content"), "content");
  for (const p of ["/workflows", "/awaiting-you", "/company-brain", "/settings/billing", "/agents", "/email-sequences"]) {
    assertEquals(backdropFor(p), "app", p);
  }
});

Deno.test("MainLayout mounts the backdrop once; no page mounts its own", () => {
  const layout = read("src/components/MainLayout.tsx");
  assertEquals(layout.match(/<AmbientBackdrop /g)?.length, 1);
  assert(layout.includes("variant={backdropFor(location.pathname)}"));
  for (const page of ["Dashboard", "Signals", "Content", "LeadLibrary"]) {
    const src = read(`src/pages/${page}.tsx`);
    assert(!/AmbientBackdrop|CommandBackdrop|DashboardAurora/.test(src), `${page} mounts no backdrop`);
  }
  // The dashboard canvas is transparent, so the shared light shows through it.
  const glass = read("src/styles/agentory-glass.css");
  const canvas = glass.slice(glass.indexOf(".ag-emerald-canvas {"), glass.indexOf("}", glass.indexOf(".ag-emerald-canvas {")));
  assert(!/background/.test(canvas), "the canvas paints no background");
});

Deno.test("the ambient light moves slowly, transform-only, and respects reduced motion", () => {
  const tsx = read("src/components/layout/AmbientBackdrop.tsx");
  // the component stays static markup: no JS animation, no motion library
  assert(!/requestAnimationFrame|setInterval|framer-motion|motion\.div/.test(tsx));
  const css = read("src/styles/agentory-ambient.css");
  // slow: every loop is 50–90s (Spatial Emerald × Titanium Glass)
  const durations = [...css.matchAll(/animation:\s*[\w-]+\s+(\d+)s/g)].map((m) => Number(m[1]));
  assert(durations.length >= 1, "the light drifts");
  for (const d of durations) assert(d >= 50 && d <= 90, `loop ${d}s is 50–90s`);
  // cheap: keyframes move with transform only (no filter, background or size animation)
  for (const kf of css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)) {
    const props = [...kf[1].matchAll(/([a-z-]+):/g)].map((m) => m[1]);
    for (const p of props) assertEquals(p, "transform");
  }
  // the animation only runs when the user has not asked for reduced motion
  const anim = css.indexOf("animation:");
  assert(css.lastIndexOf("@media (prefers-reduced-motion: no-preference)", anim) !== -1);
  assert(!/filter:\s*blur/.test(css), "no live blur on the backdrop");
});
