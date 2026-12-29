// WHAT A FACE IS DOING AT A MOMENT. Pure: no DOM, no clock of its own, no randomness it is not given.
//
// Every claim the motion makes rests on the agent's live status. An agent only looks busy while the live
// status says it is working, and only asks for attention while something waits on the person. Without that,
// it is simply present: it breathes, blinks and looks at what you are doing.
import type { AgentStatusTone } from '@/lib/agent3d/agentStatus';
import { dampToward } from '../agent3d/gaze.ts';
import type { GestureSample } from './gestures.ts';

/** Every value is a share of its maximum. look: -1 left/up … 1 right/down. blink: 0 open … 1 closed. */
export interface Pose { headX: number; headY: number; eyeX: number; eyeY: number; roll: number; blink: number; smile: number; brow: number; breath: number }
export const REST: Readonly<Pose> = Object.freeze({ headX: 0, headY: 0, eyeX: 0, eyeY: 0, roll: 0, blink: 0, smile: 0, brow: 0, breath: 0 });

export interface PoseInput {
  /** ms since this face went live */
  t: number;
  tone: AgentStatusTone | null;
  /** where the person is pointing or typing, seen from this face; null when nothing is going on */
  look: { x: number; y: number } | null;
  /** where it glances when nothing is going on */
  glance: number;
  hovered: boolean;
  /** ms since the last nod began; null when none */
  nodAge: number | null;
  /** ms since the last blink began */
  blinkAge: number;
  /** the agent's own gesture at this moment (gestures.ts); null when it is not playing */
  gesture?: GestureSample | null;
}

/** A live status always speaks first: a gesture plays only when nothing is running, waiting or wrong. */
export const mayGesture = (tone: AgentStatusTone | null) => tone !== 'working' && tone !== 'attention' && tone !== 'blocked' && tone !== 'failed';

export const NOD_MS = 720;
export const BLINK_MS = 190;

export function blinkAt(age: number): number {
  if (age < 0 || age > BLINK_MS) return 0;
  const down = BLINK_MS * 0.4; // closing is quicker than opening
  return age < down ? age / down : 1 - (age - down) / (BLINK_MS - down);
}

export function nodAt(age: number | null): number {
  if (age === null || age < 0 || age > NOD_MS) return 0;
  const k = age / NOD_MS;
  return Math.sin(k * Math.PI * 2.5) * (1 - k);
}

/** Pointer or focus position → where to look. Eases off with distance and never passes the limit. */
export function lookToward(x: number, y: number, face: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.tanh((x - face.x) / 420), y: Math.tanh((y - face.y) / 380) };
}

/** Where the pose is heading. The caller eases toward it with `easePose`. */
export function targetPose(i: PoseInput): Pose {
  const p: Pose = { ...REST, breath: Math.sin((i.t / 4200) * Math.PI * 2) };
  let x = i.look?.x ?? i.glance;
  let y = i.look?.y ?? 0;
  switch (i.tone) {
    case 'working': {
      // reading its work; it still notices you, but only partly
      const share = i.hovered ? 1 : i.look ? 0.35 : 0;
      x = x * share + Math.sin(i.t / 620) * 0.42 * (1 - share);
      y = y * share + 0.55 * (1 - share);
      break;
    }
    case 'attention': p.brow = 0.75; p.roll = 0.6; break;
    case 'blocked': case 'failed': p.brow = 0.45; y = Math.min(1, y + 0.3); break;
    case 'done': p.smile = 0.8; break;
    default: break;
  }
  if (i.hovered) { p.smile = Math.max(p.smile, 1); p.brow = Math.max(p.brow, 0.5); }
  if (i.nodAge !== null && i.nodAge < NOD_MS * 2) p.smile = Math.max(p.smile, 0.8);
  if (i.gesture && mayGesture(i.tone)) {
    const { weight: w, ...g } = i.gesture;
    const mix = (from: number, to: number) => from + (to - from) * w;
    x = mix(x, g.x); y = mix(y, g.y); p.brow = mix(p.brow, g.brow); p.smile = mix(p.smile, g.smile);
  }
  p.eyeX = x; p.eyeY = y;
  p.headX = x * 0.85; p.headY = y * 0.8;
  p.roll += x * 0.35 + Math.sin(i.t / 3100) * 0.08;
  return p;
}

/** Eyes lead, the head follows. Blink and nod are exact, never smoothed away. */
export function easePose(now: Pose, to: Pose, dt: number, blink: number, nod: number): Pose {
  return {
    eyeX: dampToward(now.eyeX, to.eyeX, dt, 55), eyeY: dampToward(now.eyeY, to.eyeY, dt, 55),
    headX: dampToward(now.headX, to.headX, dt, 170), headY: dampToward(now.headY, to.headY, dt, nod ? 45 : 170) + nod * 0.16,
    roll: dampToward(now.roll, to.roll, dt, 220),
    smile: dampToward(now.smile, to.smile, dt, 130), brow: dampToward(now.brow, to.brow, dt, 110),
    breath: to.breath, blink,
  };
}
