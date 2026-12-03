// DASHBOARD DESIGN HARNESS ONLY — real brief helpers; history comes from the scene, generation is offline.
import { SCENE } from '../scenes';
export * from '../../../../src/lib/orion/executiveBrief';
export async function fetchBriefHistory() { return SCENE.briefs ?? []; }
export async function requestExecutiveBrief(): Promise<never> { throw new Error('Design preview: briefs are not generated offline.'); }
