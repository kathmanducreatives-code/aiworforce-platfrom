# Hosting LYRA for a live evaluation

Status: **proposal, tested offline.** Nothing is deployed, no setting has changed and no paid call has been made.

## Recommendation

Host one new function, `lyra-write`, on Brain TEST. Do not host `run-agent` or `orchestrate` there.

| Function | What it does | Needed for LYRA's evaluation? |
|---|---|---|
| `lyra-write` (new) | Accepts one draft or revision for one existing content item, then runs the unchanged writing code from `run-agent` | **Yes** |
| `content-review` | Checks and approval | Yes. Already in the Phase A deployment |
| `run-agent` | Runs every agent: sourcing, scraping, scoring, outreach and writing. Starts the next step of a plan by itself | **No.** Hosting it would open Apify, Firecrawl and lead workflows |
| `orchestrate` | Plans work for all agents, then starts `run-agent` | **No.** Only writing requested in chat needs it |
| `generate-content-image` | Paid images | No |

Consequence: on TEST, LYRA writes from the Content page. Asking for a post in chat will still fail there, because chat goes through `orchestrate`.

## How one draft runs

```mermaid
flowchart TD
  P[Content page] -->|one-step plan + request| G[lyra-write: the gate]
  G -->|any check fails| X[Refused. No task, no model call]
  G --> R[run-agent's handler, imported]
  R --> A[Membership, role and spending ceiling again]
  A --> B[Company Brain, evidence, recent posts]
  B --> M[One model call]
  M --> L[Cost ledger]
  M --> S[Saved only if the draft is still the version on screen]
  S --> C[content-review: checks, then a person approves]
```

## What the gate checks, in order

Every check runs before a task row or a model call exists. If a check cannot be made, the request is refused.

1. A signed-in person. A service key is refused.
2. The request is rebuilt from known fields. Anything else the caller sends is dropped.
3. The workspace is on the list in `LYRA_WRITE_WORKSPACES`. An empty list means nobody.
4. The person is an owner, admin or editor there.
5. The plan has exactly one step, that step is LYRA's, and it names this draft.
6. The plan has not been used before.
7. The spending ceiling is enforcing and has at least $0.05 left. That is more than one draft can cost.
8. The workspace is under its daily limit, 20 drafts unless set lower.
9. The draft is the version on screen, and nobody else is having it written right now.

## What was tested offline

Ten end-to-end tests run the real gate, handler, checks, save and approval on a real Postgres database. Only the model's answer is recorded. Every other outside address is refused and counted.

| Question | Result |
|---|---|
| A normal draft | One call to the model's address, none anywhere else. Saved, priced and approvable under Phase A |
| Two tabs at the same moment | One reply bought. Before, both were paid for and one was kept |
| The same request twice, or from an old screen | No call |
| Another agent, a second step, lead actions, resume fields, "scrape this with Firecrawl" in the brief | No lead or scraping work started |
| Viewer, other workspace, service key, unlisted workspace | Refused |
| Ceiling off or only watching, ceiling nearly used, daily limit reached or mistyped | Refused before any call |
| Model error | One attempt, text unchanged, draft free to try again |
| The person types while LYRA writes | Their text stays. LYRA's reply is handed back unsaved |

The built file is 3.45 MB (limit 4 MB). Running it starts one server, which refused both non-LYRA requests I sent it.

## What it needs

**Database:** the Phase A migration. No new migration.

**A `scribe` agent row** in the evaluation workspace, with role text. See "Two findings" below.

**Settings on TEST.** All of these need the owner's approval, and Account 2 would set them:

| Setting | Value | Why |
|---|---|---|
| `LYRA_WRITE_WORKSPACES` | one new test workspace | Nobody else can write |
| `LYRA_WRITE_MAX_RUNS_PER_DAY` | 12 | One evaluation session |
| `ANTHROPIC_API_KEY` | must be present | LYRA's model has no fallback. I cannot see whether TEST has it |
| `MODEL_SPEND_*` | unchanged: $0.25 per workspace per 30 days, enforcing | No ceiling is raised |
| `AGENTORY_ROUTE_LYRA_CONTENT` | not set | One model, one price. If it is ever set, `AGENTORY_ROUTE_FALLBACK` must be `none`, or a failure buys a second call |
| `VITE_LYRA_WRITER=lyra-write` | in the TEST page build only | Everywhere else the page keeps using `run-agent` |

**Deployment tool:** `lyra-write` is not on the allowed list in `scripts/test-env/brain-test`. Account 2 owns that file.

## Cost of the hosted evaluation

12 drafts at about $0.0055 each is **about $0.07**. The hard stop is the workspace's own $0.25. Northwind's allowance is already used up, so this needs a separate test workspace. That workspace gets its own $0.25. No ceiling is raised, but it is new spending, so it needs approval.

## Known limits

- The ceiling reads the ledger and then spends. It does not reserve money. One draft at a time per item and the $0.05 margin make an overrun unlikely, but simultaneous drafts on different items could pass it by a few cents.
- A call that times out is recorded with an unknown cost, which the ceiling counts as zero, although the vendor may bill it. The daily limit bounds this at 12 calls.
- If the function is stopped mid-run, the draft is released after seven minutes.
- `run-agent` itself still has the two-tab gap. The fix covers only the new function, because the shared file needs coordination first.

## Two findings to act on

**1. LYRA's stored role text contradicts her instructions.** The text shipped in May asks for a different reply shape, 150 to 300 words, and "one specific story". The current instructions ask for another shape and forbid invented stories. If the model follows the old text, an existing draft is not updated, and a new draft is saved as incomplete and cannot be approved. I cannot see which text the hosted database holds. The benchmark compares both versions. Changing the stored text is a data change and needs approval.

**2. New workspaces copy their agents from whichever workspace has the most agents** (`seed_agents_for_workspace`). If a customer edits their role text and has the most agents, new customers receive that customer's text. This is older than this work and affects production too. Recommended fix: seed from a fixed template. It needs a migration, so it is only reported here.

## Rollback

Remove the workspace from `LYRA_WRITE_WORKSPACES`; writing stops at the next request. Then remove the function. Drafts already saved stay.
