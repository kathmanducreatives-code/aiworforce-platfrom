// DESIGN HARNESS ONLY. `?portraits=standin` shows every agent with the repo's existing transparent cut-outs
// (src/assets/agents/cutouts — Lisa's file is mira.png, as her registry portrait is), so the glass material can
// be judged on all four cards before the approved soft-3D set arrives. Without the flag this is the real module:
// a file in src/assets/agents/dashboard/ wins, otherwise the registry portrait.
import type { PublicAgentId } from '@/config/agentRegistry';
import { dashboardPortrait as real } from '/src/components/dashboard/v2/dashboardPortraits.ts';
import orion from '@/assets/agents/cutouts/orion.png';
import atlas from '@/assets/agents/cutouts/atlas.png';
import lisa from '@/assets/agents/cutouts/mira.png';
import lyra from '@/assets/agents/cutouts/lyra.png';

const standIn: Record<string, string> = { orion, atlas, lisa, lyra };
const useStandIns = new URLSearchParams(globalThis.location?.search ?? '').get('portraits') === 'standin';

export function dashboardPortrait(id: PublicAgentId): string | null {
  return real(id) ?? (useStandIns ? standIn[id] ?? null : null);
}
