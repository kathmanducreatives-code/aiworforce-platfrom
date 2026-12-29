# Dashboard agent portraits (soft 3D)

Drop the final character portraits here. The dashboard picks them up automatically (no code change):

| File | Agent | Role |
|---|---|---|
| `orion.webp` | Orion | Executive Intelligence |
| `atlas.webp` | Atlas | Sales & Lead Intelligence |
| `lisa.webp` | Lisa | Signals & Market Intelligence |
| `lyra.webp` | Lyra | Content & Marketing |

- Transparent background (WebP with alpha preferred; PNG accepted). `.webp` wins if both exist.
- Same framing for all four: head and shoulders, shoulders reaching the bottom edge, and the midpoint
  between the eyes at 50% across and 35% down, so the eye line matches on every card and avatar.
- Portrait orientation, about 4:5; at least 900 × 1125 px so the cards stay sharp on Retina screens.
  Keep each file under ~250 KB.
- An agent without a file here keeps its registry portrait. Names and roles always come from the registry.

Wired in `src/components/dashboard/v2/dashboardPortraits.ts`.
- The faces move (src/lib/agentMotion). Eye, brow and mouth positions are measured per file in `faces.ts`; after replacing a
  portrait, measure it again there or the motion will land in the wrong place.
