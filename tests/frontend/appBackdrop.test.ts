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

Deno.test("the backdrop does not animate", () => {
  const src = read("src/components/layout/AmbientBackdrop.tsx");
  assert(!/animate-|animation|@keyframes|motion\./.test(src));
});
