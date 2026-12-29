# AI workforce experience: plan

Branch `feat/agent-workforce`, from canonical `7defe195`. Frontend only.

## What exists and is reused

| Need | Already there |
|---|---|
| Characters | Four transparent cut-outs (1080 × 1350 webp, 100–140 KB), posed live in WebGL: head, eyes, brows, blink, smile, breath (`lib/agentMotion`) |
| Status | One truthful status per agent from tasks, approvals and plans (`useAgentVisualStates`, `agentStatusOf`) |
| Who a request goes to | One shared unsent draft with a chosen agent (`lib/chat/composerDraft`) |
| Chat | One workspace, one composer, one `pilot-chat` path, Workbench, approvals |
| Company context | Company Brain and Lead Library hooks |

**Limit of the artwork.** The pictures are head and shoulders. Eyes, head, brows and smile can move; hands and
arms cannot. Hand gestures would need new artwork or rigged 3D models. No 3D dependency is added.

## Rules

1. Looking at, hovering, selecting or opening an agent reads records only. Work starts from Send and nowhere else.
2. A gesture answers the person, once. It never loops, and gives way to a live status (working, needs you, blocked, failed).
3. The small mark on a card draws the workspace's own records. No records, no mark.
4. One source per fact: identity `agentRegistry`; what an agent does `agentProfiles`; how it greets, what it suggests and
   what it shows `agentExperience`; status `agentStatus`; chosen agent `composerDraft`.

## Signature interactions

| Agent | Gesture | Mark (real data) |
|---|---|---|
| Atlas | Surveys a field, left to right, twice, then looks back at you | A dot per company found; the qualified ones light up |
| Orion | Weighs two sides, settles on one, small nod | The latest brief's priorities in order, as long as he is confident; lit while the brief is current |
| Lisa | Quick glance to the side, holds, brows lift | Signals per day over the last week, verified ones lit |
| Lyra | Looks up in thought, then down along a line | A line per unapproved draft, as long as its text |

## Steps

1. **Atlas prototype (this milestone):** card, composer, own conversation page, compact presence once talking.
2. Review and refine with the owner.
3. **Orion, Lisa, Lyra (done):** one entry each in `agentExperience` and `gestures`; records read in one place (`records.ts`).
4. Departments: contextual "Ask" on companies, signals, insights and drafts, using the open record.
5. Hand-offs, history by agent, full regression.
