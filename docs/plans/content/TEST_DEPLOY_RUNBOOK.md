# Phase A on Brain TEST: deployment runbook

Owner approval: given 29 December 2026. **Not executed.** The session that wrote this has no access to Brain TEST, so Account 2 runs it.

| | |
|---|---|
| Project | `jekgwafobrzamoupehnn` only. Never production (`ohsdatpvfdjdemstoiuj`) |
| Code | `041055981d0924885bb94e5c9f6f34f95a8d1d58` |
| Database | `20261229120000_content_approval_integrity.sql`, SHA-256 `a10b14abfc331507286b1e27f2c6b850f31248d210328c25c4267c13efb214bb` |
| Functions | `content-review` (new), `pilot-chat` |
| Rollback for `pilot-chat` | `c3a2bd9972b4f5f5d599a9bc3d72ffab35bf6390` |
| Not included | Flags, secrets, budgets, production, any model or provider call |

## Corrections to the Phase A report

1. **Two functions, not eleven.** `run-agent` and `orchestrate` are not hosted on Brain TEST, and its deployer deliberately leaves them out. The remaining seven only share code that changed; nothing in this release needs them. Hosting `run-agent` there is a separate decision.
2. **LYRA cannot write on Brain TEST.** So this deployment proves roles, checks, approval and the review record. It does not prove broken-reply handling, revisions, evidence in the prompt or outreach matching. Those stay proven offline only.
3. **No hosted frontend is deployed.** Brain TEST uses the local page. This commit's page also contains the recent workforce and analytics screens, about 100 files that are not part of Phase A.
4. The last recorded model spend was $0.2520 against the $0.25 ceiling, so model work is refused there. Do not raise it for this.

## 1. Before (read only)

```bash
git fetch origin claude/agentory-audit-roadmap-64uq8n && git checkout --detach 041055981d0924885bb94e5c9f6f34f95a8d1d58 && npm ci
```

```bash
scripts/test-env/brain-test deploy-status --ref c3a2bd9972b4f5f5d599a9bc3d72ffab35bf6390 pilot-chat
```

```bash
D1_CEILING_USD=0.25 scripts/test-env/d1-spend-snapshot.sh
```

Take `pre.sql` and `post.sql` from this folder at the runbook's own commit. Run `docs/plans/content/pre.sql` through the usual read-only wrapper and keep the output.

**Stop and report if** `pilot-chat` is not on `c3a2bd99`; the migration's SHA-256 differs; `approval table absent` is not `true`; or `versions in the wrong workspace` or `signals from another workspace` is above 0. Any role other than owner, admin, editor or viewer becomes read-only for content: report it before going on.

## 2. Database

The file has no `begin`/`commit`, so `-1` is required: all of it applies, or none.

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/20261229120000_content_approval_integrity.sql
```

Then run `docs/plans/content/post.sql`. Every row must be true. Otherwise roll back.

Do this and step 3 together. In between, the old Approve button is refused.

## 3. Functions

`brain-test deploy-fn` accepts only functions on its list, and `content-review` is new. That list is Account 2's safeguard, so I have not changed it. Add ` content-review` to `ALLOWED` in `scripts/test-env/brain-test` (nothing else), then:

```bash
scripts/test-env/brain-test deploy-fn --ref 041055981d0924885bb94e5c9f6f34f95a8d1d58 --confirm jekgwafobrzamoupehnn content-review pilot-chat
```

Both bundles were built locally with the same bundler and are within the size limit. The deployer keeps sign-in checks on.

## 4. Acceptance, no spending

Run the page from this commit with `scripts/test-env/brain-test ui`. Use a synthetic workspace with an editor and a viewer account, **not Northwind**. Write the drafts by hand. Do not press Generate, Regenerate or Generate image, and do not send a chat message.

The page creates a draft only together with a writing request, so insert each test draft through the API as the signed-in editor (`content_item`: `workspace_id`, `title`, `body`), then open it on the page. That also tests the new write rules.

| # | Do | Pass |
|---|---|---|
| P1 | Signed-out POST to `content-review` and `pilot-chat`; open an old chat | 401 and 401; the chat loads |
| P2 | Editor: write "Name one owner for each handoff.", save, accept any warning, approve | Approved, with reviewer and time |
| P3 | Editor: change one word of that post and save | Back to draft; the record shows approved, then withdrawn |
| P4 | Editor: write "73% of teams lose deals at the handoff." and save | Approve is off and names the 73% |
| P5 | Editor: a draft with a warning | Approve waits for the tick. The stored review holds that warning's id |
| P6 | Viewer: open a draft, copy it, then try to change it through the API | Copy works; the page is read-only; the API changes nothing |
| P7 | The same draft in two windows: save in one, approve in the other | Refused: the text changed |
| P8 | Another workspace's member opens the draft by id | Not found |
| P9 | Spend snapshot again; function logs | Identical; no model calls; no 5xx |

For P5, a draft made from an unconfirmed signal gives a warning. If the workspace has no such signal, record P5 as not run.

## 5. Rollback

`pilot-chat` first, then the database if needed:

```bash
scripts/test-env/brain-test deploy-fn --ref c3a2bd9972b4f5f5d599a9bc3d72ffab35bf6390 --confirm jekgwafobrzamoupehnn pilot-chat
```

```bash
psql "$BRAIN_TEST_DB_URL" -v ON_ERROR_STOP=1 -1 -f supabase/migrations-held/rollback/20261229120000_content_approval_integrity.down.sql
```

The review record is kept. `content-review` can stay: without the migration it answers "not ready" and changes nothing. After a database rollback, viewers can edit content again.

## Report back

Function versions, `pre.sql` and `post.sql` output, P1 to P9, both spend snapshots, and anything not run.
