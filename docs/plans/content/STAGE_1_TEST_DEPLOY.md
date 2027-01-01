# Content Stage 1 on Brain TEST: handoff to Account B

Owner approval: given 1 January 2027, for Brain TEST `jekgwafobrzamoupehnn` only, after Account B's merge, with the new switches off and no paid call. **Not executed.** The session that wrote this has no access to Brain TEST.

## What goes in

| Function | On Brain TEST now | Note |
|---|---|---|
| `content-review` | yes | Not on the deployer's list |
| `pilot-chat` | yes | |
| `generate-content-image` | no | Not on the list. Answers "no model chosen" until one is |
| `lyra-write` | no | Not on the list. Refuses everybody until a workspace is listed |

**Do not deploy `run-agent`.** It was in the approved list by mistake. It runs every agent, including sourcing and scraping; `HOSTED_EXECUTION.md` says to host only `lyra-write`, which already contains the changed writing code.

Migrations for this stage: none. The approval migration `20261229120000` is already there.

## Steps

1. Review and merge `cd7dab1a`. Trial merges with `agentory-canonical` and `execution-reliability` had no conflicts.
2. Add the three missing functions to the allowed list in `scripts/test-env/brain-test`.
3. Note the live versions first, for rollback. `pilot-chat` and `content-review` were last recorded at `04105598`.
4. Run the plan, then the same command with `--confirm`:

```bash
scripts/test-env/brain-test deploy-fn --ref <merge commit> content-review pilot-chat generate-content-image lyra-write
```

5. Leave these unset: `OPENAI_IMAGE_MODEL`, `LYRA_STRUCTURED_OUTPUT`, `LYRA_RETRY_UNREADABLE`, `CONTENT_POST_DISCOVERY`, `LYRA_WRITE_WORKSPACES`.
6. Run the page from the merge commit against Brain TEST.

## Checks, in a synthetic workspace, without a model call

| # | Do | Expect |
|---|---|---|
| S1 | Paste a clean post in Content, Comments | An assessment with reasons; nothing charged |
| S2 | Paste only a link | A request to paste the text |
| S3 | Paste a post about a layoff | Drafting needs a confirmation |
| S4 | Call `lyra-write` as an editor | Refused: workspace not listed; no task row |
| S5 | Ask for an image as an editor | `image_model_not_ready`; no `content_asset` row |
| S6 | Ask for an image as a viewer, and as an outsider | 403 and 403 |
| S7 | Approve a draft, then change its text | Back to draft, review record `text_changed` |
| S8 | Compare model calls, ledger rows and credits before and after | Identical |

Do not press "draft" with a listed workspace, and do not use free chat: both can call a model. That chat points to pasting a post, when asked to find posts, is covered by offline tests only.

## Rollback

Redeploy `content-review` and `pilot-chat` from the noted commit. Delete the two new functions.
