# Content Phase A on Brain TEST: deployment record, 29 December 2026

For Account 1 and the frontend design session. Followed `docs/plans/content/TEST_DEPLOY_RUNBOOK.md` at `7f385ffc`. **Deployed; P1 to P9 pass; no rollback needed.** Project `jekgwafobrzamoupehnn` only.

## Before

| Check | Result |
|---|---|
| Live `pilot-chat` | `c3a2bd99` (v49), as the runbook expects |
| Migration SHA-256 | `a10b14ab…214bb`, matches |
| `pre.sql` | approval table absent `true`; content tables present `true`; wrong-workspace versions 0; signals from another workspace 0; raw-code drafts 0; approved and changed more than once 0; roles: 5 `owner`; no content rows |
| Rollback | The live policies and functions did the same as the ones the down file restores |
| Canonical frontend | Local `d947153c` merges into `04105598` without conflicts. It has 12 commits that `04105598` lacks |
| Pending work | No uncommitted tracked changes in the related checkouts |

## Deployed

| What | Version | Time (UTC) |
|---|---|---|
| Migration `20261229120000` | One transaction, exit 0 | 16:53:22 |
| `content-review` | `04105598`, v1 | 16:53:30 |
| `pilot-chat` | `04105598`, v50 | 16:53:37 |

`post.sql`: all 8 rows true, before the functions were deployed. After acceptance "no review was invented" is false, as expected: the synthetic reviews exist. `daily-brief` and `lead-pipeline` stay on `c3a2bd99`. `content-review` was added to the deployer's list in a separate checkout for this deployment only, then reverted; it was never committed.

## Acceptance

Synthetic workspace `fab31e10-a926-59da-a2dd-0522346b89ff` (editor and viewer), outsider in `4990f6dd-c1ed-520a-aae6-c90c7527a970`. P1 to P8 were run through the API. P1's old chat and P2 to P7 were also run on the page from `04105598` (P6's write attempts through the API only).

| # | Result |
|---|---|
| P1 | Pass. 401 and 401; the old chat loads (a synthetic one, inserted for this) |
| P2 | Pass. Approved, with reviewer and time |
| P3 | Pass. Back to draft; the record shows approved, then withdrawn (`text_changed`) |
| P4 | Pass. Approve is off and names 73%. The API also refuses when every finding id is accepted |
| P5 | Pass. Approve waits for the tick; the stored review holds `unconfirmed_source:` |
| P6 | Pass. Copy works, the page is read-only; edit and delete change 0 rows; insert and approve 403 |
| P7 | Pass. Refused: "This draft changed after you opened it" |
| P8 | Pass. 404 from the function, 0 rows from the API |
| P9 | Pass. Spend identical; no model call; no 5xx |

Also refused: a browser setting `approved` itself, writing the review record, deleting reviewed content.

## Spend, before and after

Identical: model meter $0.2520 of $0.25, 19 credits with 0 reserved, LeadOcean 953 remaining. All workspaces: 196 model calls, 196 execution calls, 5 provider ledger rows, 37 credit rows. No Northwind record was changed.

## Findings

1. **Security, older than this release: any signed-in user can join any workspace as any role.** The `members_self_insert` policy on `workspace_members` checks only that the row names the user. In a transaction that was rolled back, the outsider became an owner of the synthetic workspace and read all 8 drafts. This defeats P6 and P8 for anyone who knows a workspace id. The rule is also in `20260816120000_baseline_schema.sql`, so production may have it; production was not checked. Not changed here: it needs its own migration and approval.
2. **Approve is refused in any frontend without Phase A**, including the canonical one on port 8105, because it still sets the status from the browser. Merging `04105598` into canonical fixes this.
3. After a P7 refusal the page keeps the old text on screen; the draft must be reopened to see the current one.
4. History shows versions, not that an approval was withdrawn. The database record has it.
5. The page calls `integration-readiness` and `tool-availability`, which are not on Brain TEST (404).

## Not proven

LYRA writing, broken replies, revisions, evidence in the prompt, outreach matching, and the new chat wording: each needs a model call or `run-agent`, which is not on Brain TEST.

## Left on Brain TEST

Three `@content-a-synthetic.example` accounts (their passwords were not kept) and the two synthetic workspaces, as evidence.

Rollback, if ever needed, is section 5 of the runbook, unchanged.
