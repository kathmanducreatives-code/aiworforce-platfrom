// Dashboard portrait-card depth: bounded tilt and parallax, DOM-only pointer tracking.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { cardTiltVars, TILT_MAX_DEG, TILT_PARALLAX_PX, TILT_VARS } from "../../src/lib/dashboard/cardTilt.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));

Deno.test("the centre of the card is the resting position", () => {
  assertEquals(cardTiltVars(0.5, 0.5), {
    "--tilt-rx": "0deg", "--tilt-ry": "0deg", "--tilt-px": "0px", "--tilt-py": "0px", "--tilt-gx": "50%", "--tilt-gy": "50%",
  });
});

Deno.test("tilt stays within about 4 degrees and parallax within 4–8px, even outside the card", () => {
  assertEquals(TILT_MAX_DEG, 4);
  assert(TILT_PARALLAX_PX >= 4 && TILT_PARALLAX_PX <= 8);
  for (const [x, y] of [[0, 0], [1, 1], [-3, 9], [NaN, Infinity]]) {
    const v = cardTiltVars(x, y);
    for (const k of ["--tilt-rx", "--tilt-ry"] as const) assert(Math.abs(parseFloat(v[k])) <= TILT_MAX_DEG, `${k} ${v[k]}`);
    for (const k of ["--tilt-px", "--tilt-py"] as const) assert(Math.abs(parseFloat(v[k])) <= TILT_PARALLAX_PX, `${k} ${v[k]}`);
  }
});

Deno.test("the card leans toward the cursor and the reflection sits under it", () => {
  const topRight = cardTiltVars(1, 0);
  assertEquals(topRight["--tilt-ry"], "4deg"); // right edge comes forward
  assertEquals(topRight["--tilt-rx"], "4deg"); // top edge comes forward
  assertEquals(topRight["--tilt-px"], "6px");
  assertEquals([topRight["--tilt-gx"], topRight["--tilt-gy"]], ["100%", "0%"]);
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
