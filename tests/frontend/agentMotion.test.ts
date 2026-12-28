// Agents move, but the movement never claims anything the live status does not.
import { assert, assertAlmostEquals, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { BLINK_MS, blinkAt, easePose, lookToward, NOD_MS, nodAt, type PoseInput, REST, targetPose } from "../../src/lib/agentMotion/pose.ts";
import { FACES, FACE_SIZE } from "../../src/lib/agentMotion/faces.ts";

const read = (p: string) => Deno.readTextFileSync(new URL(`../../${p}`, import.meta.url));
const at = (p: Partial<PoseInput> = {}): PoseInput => ({ t: 400, tone: "ready", look: null, glance: 0, hovered: false, nodAge: null, blinkAge: 1e6, ...p });

Deno.test("only a working agent looks busy, and only one that needs you asks for attention", () => {
  for (const tone of ["ready", "unknown", "offline", null] as const) {
    const p = targetPose(at({ tone }));
    assertEquals([p.eyeX, p.eyeY, p.brow, p.smile], [0, 0, 0, 0], String(tone));
  }
  assert(targetPose(at({ tone: "working" })).eyeY > 0.4, "reading its work");
  assert(targetPose(at({ tone: "attention" })).brow > 0.5);
  assertEquals(targetPose(at({ tone: "failed" })).smile, 0, "a failure is not smiled about");
});

Deno.test("agents look at the person, smile on hover, and stay within their limits", () => {
  const look = lookToward(5000, -5000, { x: 0, y: 0 });
  assert(look.x <= 1 && look.x > 0.99 && look.y >= -1 && look.y < -0.99);
  assertEquals(targetPose(at({ look: { x: 1, y: 0 } })).eyeX, 1);
  assertEquals(targetPose(at({ hovered: true })).smile, 1);
  assert(targetPose(at({ tone: "working", look: { x: 1, y: 0 }, hovered: true })).eyeX > 0.9, "a working agent still answers you");
});

Deno.test("blink and nod start and end at rest; easing does not depend on the frame rate", () => {
  assertEquals([blinkAt(-1), blinkAt(0), blinkAt(BLINK_MS + 1)], [0, 0, 0]);
  assertAlmostEquals(blinkAt(BLINK_MS * 0.4), 1);
  assertEquals([nodAt(null), nodAt(0), nodAt(NOD_MS + 1)], [0, 0, 0]);
  const to = targetPose(at({ look: { x: 1, y: 1 } }));
  const once = easePose(REST, to, 32, 0, 0);
  const twice = easePose(easePose(REST, to, 16, 0, 0), to, 16, 0, 0);
  assertAlmostEquals(once.headX, twice.headX, 1e-9);
});

Deno.test("every measured feature lies inside its picture, for all four agents", () => {
  assertEquals(Object.keys(FACES).sort(), ["atlas", "lisa", "lyra", "orion"]);
  for (const f of Object.values(FACES)) {
    for (const [x, y] of [...f.eyes.map((e) => [e.cx, e.cy]), ...f.brows, ...f.mouth]) assert(x > 300 && x < FACE_SIZE.width - 300 && y > 300 && y < 750);
  }
});

Deno.test("motion is off under reduced motion, sleeps off screen, and never touches work or network", () => {
  const stage = read("src/lib/agentMotion/stage.ts");
  assert(stage.includes("(prefers-reduced-motion: reduce)") && stage.includes("reduced.matches"));
  assert(stage.includes("IntersectionObserver"));
  assert(!/supabase|fetch\(|from 'react'|\.value\b/.test(stage), "no network, no React, and typed text is never read");
});
