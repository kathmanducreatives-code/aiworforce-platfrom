// Dashboard portrait-card depth: bounded tilt and parallax, DOM-only pointer tracking.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cardTiltVars, TILT_MAX_DEG, TILT_PARALLAX_PX, TILT_VARS } from "../../src/lib/dashboard/cardTilt.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("the centre of the card is the resting position", () => {
  assertEquals(cardTiltVars(0.5, 0.5), {
    "--tilt-rx": "0deg", "--tilt-ry": "0deg", "--tilt-px": "0px", "--tilt-py": "0px",
  });
});

Deno.test("tilt stays within about 3 degrees and parallax within 4–6px, even outside the card", () => {
  assertEquals(TILT_MAX_DEG, 2);
  assert(TILT_PARALLAX_PX >= 4 && TILT_PARALLAX_PX <= 6);
  for (const [x, y] of [[0, 0], [1, 1], [-3, 9], [NaN, Infinity]]) {
    const v = cardTiltVars(x, y);
    for (const k of ["--tilt-rx", "--tilt-ry"] as const) assert(Math.abs(parseFloat(v[k])) <= TILT_MAX_DEG, `${k} ${v[k]}`);
    for (const k of ["--tilt-px", "--tilt-py"] as const) assert(Math.abs(parseFloat(v[k])) <= TILT_PARALLAX_PX, `${k} ${v[k]}`);
  }
});

Deno.test("the card leans toward the cursor and carries no reflection", () => {
  const topRight = cardTiltVars(1, 0);
  assertEquals(topRight["--tilt-ry"], "2deg"); // right edge comes forward
  assertEquals(topRight["--tilt-rx"], "2deg"); // top edge comes forward
  assertEquals(topRight["--tilt-px"], "5px");
  assertEquals(Object.keys(cardTiltVars(0.2, 0.7)).sort(), [...TILT_VARS].sort());
});

Deno.test("pointer tracking writes CSS variables, never React state, and stays off for touch and reduced motion", () => {
  const src = read("src/lib/dashboard/cardTilt.ts");
  assert(src.includes("requestAnimationFrame(apply)"), "one write per frame");
  assert(src.includes("e.pointerType === 'mouse'"), "touch and pen never tilt");
  assert(src.includes("(prefers-reduced-motion: reduce)"));
  assert(!/from 'react'/.test(src), "no React in the pointer path");
  const css = read("src/components/dashboard/v2/premium-dashboard.css");
  assert(css.includes("@media (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)"), "CSS guards the transforms too");
  assert(!/\.pd-agent[^{]*\{[^}]*box-shadow:[^}]*rgb\((16|31|66) (185|214) /.test(css), "no green halo on a card");
  const grid = read("src/components/dashboard/v2/WorkforceGrid.tsx");
  assert(grid.includes("attachCardTilt(gridRef.current, '.pd-agent')"));
  assert(!/useState/.test(grid), "the grid holds no pointer state");
});

Deno.test("hero cards carry only portrait, name, role, status and one action; detail lives below the fold", () => {
  const grid = read("src/components/dashboard/v2/WorkforceGrid.tsx");
  const hero = grid.slice(grid.indexOf("export default function WorkforceGrid"), grid.indexOf("export function WorkforceDetail"));
  assert(!/metricsFor|activity\.find|formatAgo/.test(hero), "no metrics or activity on the hero card");
  assert(/pd-agent__name/.test(hero) && /pd-agent__role/.test(hero) && /agentStatusOf/.test(hero) && /pd-agent__action/.test(hero));
  const detail = grid.slice(grid.indexOf("export function WorkforceDetail"));
  assert(/activity\.find/.test(detail) && /metricsFor\(agent\.id\)/.test(detail), "latest activity and live numbers are kept, below the fold");
  const page = read("src/pages/Dashboard.tsx");
  // Workforce detail repeated the agent cards; the dashboard no longer renders it (it lives on Agents).
  assert(!page.includes("<WorkforceDetail"), "the dashboard does not repeat the workforce below the fold");
  const css = read("src/components/dashboard/v2/premium-dashboard.css");
  const body = css.slice(css.indexOf(".pd-agent__body {"), css.indexOf("}", css.indexOf(".pd-agent__body {")));
  assert(!/backdrop-filter/.test(body), "no frosted pane over the portrait");
});

Deno.test("the glass material is layered, applies only to a transparent portrait, and the light is the app's", () => {
  const grid = read("src/components/dashboard/v2/WorkforceGrid.tsx");
  assert(/data-material=\{cutout \? 'glass' : undefined\}/.test(grid), "an opaque registry portrait never gets the glass material");
  for (const layer of ["pd-agent__glass", "pd-agent__portrait", "pd-agent__body"]) assert(grid.includes(layer), layer);
  assert(!/pd-agent__(sheen|glare|rim)/.test(grid), "a card has no reflection of its own");
  const css = read("src/components/dashboard/v2/premium-dashboard.css");
  assert(grid.includes('className="pd-agent__glass ag-smoked--card"'), "the pane is the shared card material");
  const shared = read("src/styles/agentory-foundation.css"), card = shared.slice(shared.indexOf(".ag-smoked--card {"));
  assert(/backdrop-filter: var\(--glass-blur\)/.test(card.slice(0, card.indexOf("}"))), "the glass layer blurs the room behind it");
  const img = css.slice(css.indexOf(".pd-agent[data-material='glass'] .pd-agent__portrait img {"));
  assert(!/backdrop-filter/.test(img.slice(0, img.indexOf("}"))), "the character is never under a blur");
  assert(!/aurora|pd__aura/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "the dashboard paints no light of its own: the app backdrop is the one light");
  assert(!/\.pd-agent[^{]*\{[^}]*box-shadow:[^}]*rgb\((8|16|31|95) (127|185|214|242) /.test(css), "no green halo on a card");
  // The composer is one surface: on the dashboard the shared material's embedded variant clears its inner box.
  const foundation = read("src/styles/agentory-foundation.css");
  const embedded = foundation.slice(foundation.indexOf(".ag-composer--embedded"));
  assert(/background: transparent/.test(embedded.slice(0, 200)), "the composer is one surface: its inner box is clear");
  assert(read("src/components/chat/workspace/ChatComposerPro.tsx").includes("embedded && 'ag-composer--embedded'"));
  const page = read("src/pages/Dashboard.tsx");
  assert(!page.includes("DashboardAurora") && !page.includes("AmbientBackdrop"), "pages never mount a backdrop");
});
