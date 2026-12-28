import type { ProfiledAgentId } from '@/config/agentProfiles';

/**
 * Where the features are in each portrait file (src/assets/agents/dashboard), in that file's own pixels.
 * Measured on the 2026-12 set. Replacing a portrait means measuring it again; see the README next to the files.
 */
export const FACE_SIZE = { width: 1080, height: 1350 } as const;

export interface EyeShape {
  /** middle of the line joining the two corners */
  cx: number; cy: number;
  /** half the distance between the corners, and the slope of that line in radians */
  half: number; angle: number;
  /** how far the opening reaches above and below that line */
  up: number; down: number;
  irisX: number; irisY: number;
}
export interface FaceShape { eyes: readonly [EyeShape, EyeShape]; brows: readonly [[number, number], [number, number]]; mouth: readonly [[number, number], [number, number]] }

const eye = (cx: number, cy: number, half: number, angle: number, up: number, down: number, irisX: number, irisY: number): EyeShape => ({ cx, cy, half, angle, up, down, irisX, irisY });

export const FACES: Readonly<Record<ProfiledAgentId, FaceShape>> = {
  orion: { eyes: [eye(456, 486, 45, 0, 32, 14, 459, 476), eye(632, 462, 42, -0.12, 30, 21, 617, 457)], brows: [[455, 417], [627, 395]], mouth: [[487, 641], [640, 632]] },
  atlas: { eyes: [eye(453, 481, 47, -0.19, 31, 24, 457, 480), eye(633, 461, 43, -0.13, 32, 23, 616, 462)], brows: [[450, 422], [630, 396]], mouth: [[478, 633], [641, 624]] },
  lisa: { eyes: [eye(452, 487, 48, 0.05, 37, 22, 452, 478), eye(629, 462, 42, -0.12, 32, 28, 620, 462)], brows: [[465, 407], [625, 394]], mouth: [[487, 628], [630, 616]] },
  lyra: { eyes: [eye(451, 501, 49, -0.06, 43, 17, 453, 490), eye(635, 469, 48, -0.36, 38, 24, 625, 458)], brows: [[455, 407], [625, 375]], mouth: [[482, 628], [652, 604]] },
};
