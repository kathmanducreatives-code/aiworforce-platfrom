# LYRA Phase B: findings, roadmap and handover

30 December 2026. Everything here is offline work on `claude/agentory-audit-roadmap-64uq8n`. Nothing is deployed, switched on or paid for.

| Deliverable | Where |
|---|---|
| Hosted-execution readiness, dependencies and safeguards | [HOSTED_EXECUTION.md](HOSTED_EXECUTION.md) |
| Writing benchmark, models, costs and caps | [WRITING_BENCHMARK.md](WRITING_BENCHMARK.md) |
| Intelligence architecture, data access, agent contracts, learning, offline benchmark | [CONTENT_INTELLIGENCE.md](CONTENT_INTELLIGENCE.md) |
| Roadmap, coordination and test results | this page |

## Roadmap

Each step starts only after its approval, and stops if its test fails.

| Step | What | Done when | Needs |
|---|---|---|---|
| **0** | Phase A on TEST (Account 2) | The checks in `TEST_DEPLOY_RUNBOOK.md` pass | Already approved |
| **1** | Smoke benchmark, 20 drafts | 19 of 20 replies readable, cost within 30% of the estimate | Up to $0.30 |
| **2** | Host `lyra-write` on TEST, one new test workspace | Unlisted, signed-out, viewer and second-tab requests are refused with no model call; then 12 drafts saved, priced and approvable | Deployment, settings, up to $0.25 |
| **3** | Compare four writers | One has no factual failure and at least 80% usable | Up to $2.00, two graders |
| **4** | Confirm the chosen writer | 85% usable, held-out cases included | Up to $1.50, two graders |
| **5** | Intelligence pilot: weekly report from LISA's stored events and pasted posts | Two real customers for three weeks; 70% of ideas judged worth using; no broken rule | Migration for `content_opportunity`, a screen from the design session |
| **6** | Learning: record reasons, show suggestions on the Company Brain page | No preference is ever applied without a person's approval | Migration for `content_feedback` |
| **7** | LinkedIn's official API for the customer's own results | LinkedIn approves the app | Your application to LinkedIn |
| Later | Content calendar, scheduling, publishing | Only after steps 4 and 5 pass | |

Steps 1 and 2 do not depend on each other. Step 5 needs no new provider: LISA's own research keeps its current limits and approvals.

## Who does what

**Account 2**
- Finishes the Phase A deployment. Its pin, `041055981d0924885bb94e5c9f6f34f95a8d1d58`, has not changed.
- If step 2 is approved: adds `lyra-write` to the deployment list, sets the test settings and deploys.
- Should know that `run-agent/index.ts` changed on its import and its last line only: the server does not start when another function imports the file. Its own hosting behaves as before.
- Has 16 commits on `claude/agentory-canonical` that this branch does not have. A trial merge with the last committed state, `7f385ffc`, had no conflicts. Nothing has been merged.

**Design session**
- No screen changed. One setting was added in `generateContentDraft.ts`; when it is unset the page behaves as before.
- Step 5 needs a weekly report view, a box for a link and pasted text, and a "not for us, because…" choice on ideas and drafts.

**Owner, when there is time**
- New workspaces copy agent texts from another workspace. See `HOSTED_EXECUTION.md`, "Two findings".
- The LinkedIn page scraper in the onboarding branch. See `CONTENT_INTELLIGENCE.md`.

## Tests

| Suite | Result |
|---|---|
| Backend | 11,646 passed, 0 failed |
| Frontend | 1,092 + 16 passed |
| Database contracts | 607 passed, 0 failed (64 files) |
| Deployment safety | 341 passed |
| New tests | 10 on a real database, 7 gate, 16 writing benchmark, 15 intelligence, 10 learning |
| Mutation check | 17 of 17 deliberately broken safeguards were caught |
| Type check | 23 errors, the same as before |
| `deno check` | Clean on the nine functions checked, including `lyra-write` and `run-agent` |
| Production build | Passes |

## What is still unproven

- **No model has written anything for this benchmark.** There is no quality score, and the 85% target is untested.
- The businesses, weeks and labels are synthetic and were made by one author.
- `lyra-write` has never run on Supabase. The offline test uses a real database and the real code, with a recorded model reply.
- I cannot see the hosted settings, keys or stored role texts.
