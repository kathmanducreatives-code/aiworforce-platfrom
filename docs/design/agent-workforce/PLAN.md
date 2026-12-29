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
4. **Departments (done):** contextual "Ask" on companies, signals, insights and figures; see below.
5. Hand-offs and live work states (below). Then the full regression.

## Departments: asking about what is on screen

`asks.ts` writes the question, `useAskAgent` opens that specialist's chat page with it, `AskAgent` is the one button.
Nothing is sent until the person presses Send.

| Page | Ask |
|---|---|
| Company Desk | Atlas: what is missing to qualify it, or how solid the qualification is. Orion: is it worth approaching |
| Lead Library | Orion compares 2 to 6 selected companies. Atlas finds companies when the library is empty |
| Signals | Lisa investigates, Orion weighs, Lyra drafts. The signal's id goes with the message, shown as "About" |
| Overview, Analytics | Orion explains a point of his brief, or exactly the headline figures shown |
| Company Brain | Orion on which gap matters most |
| Content | Lyra for ideas. Improving an open draft stays in her panel there, which edits it in place |

The question states the recorded facts, because the chat cannot look a company or figure up by id. Reported is said as
reported, open as open, unread as not known.

Left out, because the server cannot do it properly yet:
- Lyra rewriting an outreach opener: the chat has no link to the stored opener and would create a new content draft.
- Lyra on a sequence: a sequence is not a record the chat can read.

## Hand-offs and live work

Everything here is read from stored rows. Nothing is inferred from two things happening one after the other.

- `lib/agentExperience/work.ts`: what a task row says (working, queued, needs you, paused, no recent update,
  completed, failed, not started), one specialist's latest work, the hand-off between two steps, and the one
  line under a plan's conversation.
- `lib/agentExperience/trail.ts` and `components/agents/WorkTrail.tsx`: who has worked on one signal or company,
  shown in the signal report and in a company's history. A step with no recorded author carries no name (the
  first message to a buyer is one). A verdict uses the time it was made, not the lead's last change.
- The agent's chat page names the request it is waiting on, what it is working on, and its latest work.
- `/signals?signal=<id>` opens one signal, so a company's history can link back to where it came from.

Corrected on the way:

- A plan's conversation looked for `from_task_id` / `to_task_id`; `run-agent` writes `task_id` and
  `next_agent_slug`. No hand-off was ever shown. An event with `skipped_agent` has the same type and is not one.
- The line under a plan always said Lyra was waiting, whoever was.
- A queued step was shown as "thinking", and a running one named a model that was only a constant in the page.
- "Handoff from X to Y" between two chat answers now reads "Now with Y": nothing recorded a hand-off there.

Left out, because the system does not record or run it:

- The collaboration service (`agent-collaboration`, `agent_handoffs`) is off by default and its migration is held.
- `run-agent` inserts into `handoffs` with columns that differ from the generated types, so that table is not read.
