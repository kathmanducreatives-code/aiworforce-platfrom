import type { PublicAgentId } from '@/config/agentRegistry';

/**
 * The dashboard's soft-3D agent portraits — a drop-in slot for the final character set.
 *
 * Put transparent-background files named by public agent id into src/assets/agents/dashboard/
 * (orion, atlas, lisa, lyra — .webp preferred, .png accepted). Each one that is present replaces that
 * agent's registry portrait on the dashboard cards and is drawn as a cut-out, so the moving aurora
 * shows behind the character. An agent with no file keeps its registry portrait. Identity is never
 * chosen here: the key is the canonical public id, the name and role still come from the registry.
 */
const files = import.meta.glob('../../../assets/agents/dashboard/*.{webp,png}', { eager: true, import: 'default' }) as Record<string, string>;

const byId = new Map<string, string>();
for (const [path, url] of Object.entries(files)) {
  const m = /\/([a-z]+)\.(webp|png)$/.exec(path);
  if (!m) continue;
  // .webp wins over .png when both exist
  if (!byId.has(m[1]) || m[2] === 'webp') byId.set(m[1], url);
}

/** The transparent 3D portrait for this agent, if one has been supplied. */
export function dashboardPortrait(id: PublicAgentId): string | null {
  return byId.get(id) ?? null;
}
