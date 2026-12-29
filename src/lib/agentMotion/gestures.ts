// ONE SIGNATURE GESTURE PER AGENT: how it looks when it thinks in its own way. Pure keyframes, no clock.
//
// A gesture answers the person (they pointed at the agent, or chose it). It plays once and ends by looking back
// at them; it never stands for work being done, so it does not play over a live status (see `targetPose`).
import type { ProfiledAgentId } from '@/config/agentProfiles';

/** x, y: where it looks (-1 left/up … 1 right/down). `at` in ms from the start. */
export interface GestureFrame { at: number; x: number; y: number; brow: number; smile: number }
export interface GestureSample { x: number; y: number; brow: number; smile: number; weight: number }

export const GESTURES: Readonly<Partial<Record<ProfiledAgentId, readonly GestureFrame[]>>> = {
  // surveys the field at the card's top right: along one row, back, along the next, then a lift of the brow
  atlas: [
    { at: 0, x: 0.3, y: -0.5, brow: 0.1, smile: 0 },
    { at: 260, x: 0.35, y: -0.6, brow: 0.2, smile: 0 },
    { at: 900, x: 1, y: -0.6, brow: 0.25, smile: 0 },
    { at: 1120, x: 0.4, y: -0.4, brow: 0.2, smile: 0 },
    { at: 1700, x: 0.95, y: -0.4, brow: 0.3, smile: 0.1 },
    { at: 2050, x: 0.9, y: -0.4, brow: 0.8, smile: 0.35 },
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
