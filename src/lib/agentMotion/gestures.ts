// ONE SIGNATURE GESTURE PER AGENT: how it looks when it thinks in its own way. Pure keyframes, no clock.
//
// A gesture answers the person (they pointed at the agent, or chose it). It plays once and ends by looking back
// at them; it never stands for work being done, so it does not play over a live status (see `targetPose`).
import type { ProfiledAgentId } from '@/config/agentProfiles';

/** x, y: where it looks (-1 left/up … 1 right/down). `at` in ms from the start. */
export interface GestureFrame { at: number; x: number; y: number; brow: number; smile: number }
export interface GestureSample { x: number; y: number; brow: number; smile: number; weight: number }

export const GESTURES: Readonly<Record<ProfiledAgentId, readonly GestureFrame[]>> = {
  // surveys the field at the card's top right: along one row, back, along the next, then a lift of the brow
  atlas: [
    { at: 0, x: 0.3, y: -0.5, brow: 0.1, smile: 0 },
    { at: 260, x: 0.35, y: -0.6, brow: 0.2, smile: 0 },
    { at: 900, x: 1, y: -0.6, brow: 0.25, smile: 0 },
    { at: 1120, x: 0.4, y: -0.4, brow: 0.2, smile: 0 },
    { at: 1700, x: 0.95, y: -0.4, brow: 0.3, smile: 0.1 },
    { at: 2050, x: 0.9, y: -0.4, brow: 0.8, smile: 0.35 },
  ],
  // weighs one side, then the other, each for as long as it deserves; settles, and gives a small nod
  orion: [
    { at: 0, x: -0.2, y: 0.2, brow: 0, smile: 0 },
    { at: 340, x: -0.75, y: 0.4, brow: 0.05, smile: 0 },
    { at: 860, x: -0.75, y: 0.45, brow: 0.05, smile: 0 },
    { at: 1240, x: 0.75, y: 0.4, brow: 0.05, smile: 0 },
    { at: 1840, x: 0.75, y: 0.45, brow: 0.15, smile: 0 },
    { at: 2180, x: 0.15, y: 0.5, brow: 0.3, smile: 0.2 },
    { at: 2420, x: 0, y: -0.05, brow: 0.45, smile: 0.45 },
  ],
  // something moved: a quick look, held; a check over the other shoulder; back to it with raised brows
  lisa: [
    { at: 0, x: 0.2, y: -0.2, brow: 0.2, smile: 0 },
    { at: 170, x: 0.95, y: -0.5, brow: 0.55, smile: 0 },
    { at: 980, x: 0.95, y: -0.5, brow: 0.35, smile: 0 },
    { at: 1170, x: -0.7, y: -0.1, brow: 0.3, smile: 0 },
    { at: 1560, x: -0.7, y: -0.1, brow: 0.3, smile: 0 },
    { at: 1750, x: 0.85, y: -0.45, brow: 0.9, smile: 0.1 },
    { at: 2250, x: 0.85, y: -0.45, brow: 0.8, smile: 0.35 },
  ],
  // looks up for the thought, finds it, then follows it along the line
  lyra: [
    { at: 0, x: -0.1, y: -0.3, brow: 0.3, smile: 0.1 },
    { at: 480, x: -0.55, y: -0.9, brow: 0.6, smile: 0.15 },
    { at: 1150, x: -0.35, y: -0.95, brow: 0.7, smile: 0.25 },
    { at: 1400, x: -0.3, y: -0.8, brow: 0.9, smile: 0.7 },
    { at: 1750, x: -0.5, y: 0.45, brow: 0.2, smile: 0.4 },
    { at: 2500, x: 0.6, y: 0.5, brow: 0.2, smile: 0.5 },
  ],
};

const IN_MS = 180, OUT_MS = 420;
export const gestureMs = (g: readonly GestureFrame[]) => g[g.length - 1].at + OUT_MS;
const smooth = (k: number) => k * k * (3 - 2 * k);

/** The gesture at `age` ms, or null when it is not playing. `weight` hands over from, and back to, the person. */
export function gestureAt(g: readonly GestureFrame[], age: number): GestureSample | null {
  const end = g[g.length - 1].at;
  if (age < 0 || age >= end + OUT_MS) return null;
  const weight = Math.min(1, age / IN_MS, 1 - (age - end) / OUT_MS);
  const i = Math.max(1, g.findIndex((f) => f.at > age));
  const b = age >= end ? g[g.length - 1] : g[i];
  const a = age >= end ? b : g[i - 1];
  const k = a === b ? 0 : smooth((age - a.at) / (b.at - a.at));
  const mix = (p: number, q: number) => p + (q - p) * k;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), brow: mix(a.brow, b.brow), smile: mix(a.smile, b.smile), weight: smooth(weight) };
}
